/**
 * Profil sumber (S2-01 s.d. S2-05): menemukan sheet dan baris header, memetakan kolom menurut profil
 * (alias, posisi, kolom relatif, seri bulanan), dan mencatat schema drift:
 *   sheet hilang/berganti nama, header pindah, kolom hilang/baru/pindah/berganti nama, perlu konfirmasi.
 *
 * Pemetaan semiotomatis: nama kolom/sheet yang berubah dicocokkan dengan kemiripan Dice (src/excel.ts).
 *   skor >= toleransi.otomatis  -> dipetakan otomatis, dicatat sebagai drift
 *   toleransi.konfirmasi <= skor < otomatis -> TIDAK dipetakan; dicatat perlu_konfirmasi sampai manusia
 *                                               menerima/menolak (berkas konfirmasi, lihat muatKonfirmasi)
 *   skor < konfirmasi -> kolom hilang (+ kolom baru)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { kemiripan, type Nilai, norm } from "./excel.ts";
import type { Profil } from "./konfigurasi.ts";
import type { BukuKerja, Lembar } from "./workbook.ts";

export type { KolomProfil, Profil, TipeKolom } from "./konfigurasi.ts";
export { muatProfil } from "./konfigurasi.ts";

export const JENIS_DRIFT = [
  "sheet_hilang",
  "sheet_berganti_nama",
  "header_pindah",
  "kolom_hilang",
  "kolom_baru",
  "kolom_pindah",
  "kolom_berganti_nama",
  "perlu_konfirmasi",
] as const;
export type JenisDrift = (typeof JENIS_DRIFT)[number];

export type Drift = {
  profil: string;
  berkas: string;
  sheet: string;
  jenis: JenisDrift;
  kolom: string | null;
  /** Teks header/sheet kandidat di berkas (untuk konfirmasi manusia). */
  kandidat: string | null;
  detail: string;
  skor: number | null;
};

export type BarisStaging = {
  berkas: string;
  sheet: string;
  baris: number;
  nilai: Record<string, Nilai>;
  tambahan: Record<string, Nilai>;
};

export type HasilBaca = {
  profil: string;
  sheet: string | null;
  barisHeader: number | null;
  /** nama kolom profil -> nomor kolom di sheet (1-based). */
  peta: Record<string, number>;
  baris: BarisStaging[];
  drift: Drift[];
  fatal: string | null;
};

// ---------- konfirmasi manusia ----------
const SkemaKonfirmasi = z.object({
  kolom: z
    .array(z.object({ profil: z.string(), kolom: z.string(), header: z.string(), keputusan: z.enum(["terima", "tolak"]) }))
    .default([]),
  sheet: z.array(z.object({ profil: z.string(), sheet: z.string(), keputusan: z.enum(["terima", "tolak"]) })).default([]),
});
export type Konfirmasi = z.infer<typeof SkemaKonfirmasi>;
export const KONFIRMASI_KOSONG: Konfirmasi = { kolom: [], sheet: [] };

/** Berkas konfirmasi ada di data/profil/ (tidak masuk git; dapat memuat nama header/sheet asli). */
export const BERKAS_KONFIRMASI = "data/profil/konfirmasi.yaml";

export const muatKonfirmasi = (berkas = BERKAS_KONFIRMASI): Konfirmasi => {
  if (!existsSync(berkas)) return { kolom: [], sheet: [] };
  const r = SkemaKonfirmasi.safeParse(parse(readFileSync(berkas, "utf8")) ?? {});
  if (!r.success) throw new Error(`Berkas konfirmasi ${berkas} tidak sah`);
  return r.data;
};

/** Simpan satu keputusan (menimpa keputusan lama untuk pasangan yang sama). */
export const simpanKonfirmasi = (
  k: { jenis: "kolom"; profil: string; kolom: string; header: string } | { jenis: "sheet"; profil: string; sheet: string },
  keputusan: "terima" | "tolak",
  berkas = BERKAS_KONFIRMASI,
): void => {
  const isi = muatKonfirmasi(berkas);
  if (k.jenis === "kolom") {
    isi.kolom = isi.kolom.filter((x) => !(x.profil === k.profil && x.kolom === k.kolom && norm(x.header) === norm(k.header)));
    isi.kolom.push({ profil: k.profil, kolom: k.kolom, header: k.header, keputusan });
  } else {
    isi.sheet = isi.sheet.filter((x) => !(x.profil === k.profil && x.sheet === k.sheet));
    isi.sheet.push({ profil: k.profil, sheet: k.sheet, keputusan });
  }
  writeFileSync(berkas, `# Keputusan manusia atas pemetaan yang perlu konfirmasi (dibuat dashboard).\n${stringify(isi)}`);
};

// ---------- pembacaan ----------
const isiVar = (pola: string, vars: Record<string, string>): string => pola.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);

/** Apakah sheet ini mungkin dipakai profil (untuk memilih sheet yang disimpan pembaca streaming). */
export const sheetRelevan = (profil: Profil[], vars: Record<string, string>[] = [{}]): ((nama: string) => boolean) => {
  return (nama) =>
    profil.some(
      (p) =>
        (p.sheet.pola !== null && vars.some((v) => new RegExp(isiVar(p.sheet.pola as string, v), "i").test(nama.trim()))) ||
        p.sheet.nama.some((n) => kemiripan(n, nama) >= p.toleransi.konfirmasi),
    );
};

export const bacaDenganProfil = (
  wb: BukuKerja,
  p: Profil,
  vars: Record<string, string> = {},
  konfirmasi: Konfirmasi = KONFIRMASI_KOSONG,
): HasilBaca => {
  const berkas = wb.berkas;
  const drift: Drift[] = [];
  const catat = (
    sheet: string,
    jenis: JenisDrift,
    kolom: string | null,
    detail: string,
    skor: number | null = null,
    kandidat: string | null = null,
  ): void => {
    drift.push({
      profil: p.id,
      berkas,
      sheet,
      jenis,
      kolom,
      kandidat,
      detail,
      skor: skor === null ? null : Math.round(skor * 10000) / 10000,
    });
  };
  const hasil = (fatal: string | null, extra: Partial<HasilBaca> = {}): HasilBaca => ({
    profil: p.id,
    sheet: null,
    barisHeader: null,
    peta: {},
    baris: [],
    drift,
    fatal,
    ...extra,
  });

  // 1. Temukan sheet: pola -> nama persis -> kemiripan (otomatis / konfirmasi)
  const tersedia = (nama: string): Lembar | undefined => wb.lembar.get(nama);
  let ws: Lembar | undefined;
  if (p.sheet.pola) {
    const re = new RegExp(isiVar(p.sheet.pola, vars), "i");
    const n = wb.namaLembar.find((x) => re.test(x.trim()));
    if (n) ws = tersedia(n);
  }
  if (!ws && p.sheet.nama.length > 0) {
    const target = p.sheet.nama.map(norm);
    const n = wb.namaLembar.find((x) => target.includes(norm(x)));
    if (n) ws = tersedia(n);
    if (!ws) {
      let terbaik: { n: string; s: number } | null = null;
      for (const x of wb.namaLembar)
        for (const pn of p.sheet.nama) {
          const s = kemiripan(pn, x);
          if (!terbaik || s > terbaik.s) terbaik = { n: x, s };
        }
      if (terbaik && terbaik.s >= p.toleransi.konfirmasi) {
        const kp = konfirmasi.sheet.find((k) => k.profil === p.id && k.sheet === terbaik.n);
        const otomatis = terbaik.s >= p.toleransi.otomatis || kp?.keputusan === "terima";
        if (kp?.keputusan !== "tolak") {
          catat(
            terbaik.n,
            otomatis ? "sheet_berganti_nama" : "perlu_konfirmasi",
            null,
            `Sheet "${p.sheet.nama[0]}" tidak ada; kandidat "${terbaik.n}"${
              otomatis ? (kp ? " dipakai (dikonfirmasi manusia)" : " dipakai otomatis") : " perlu konfirmasi manusia"
            }`,
            terbaik.s,
            terbaik.n,
          );
          if (otomatis) ws = tersedia(terbaik.n);
        }
      }
    }
  }
  if (!ws) {
    const dicari = p.sheet.pola ? isiVar(p.sheet.pola, vars) : p.sheet.nama.join(" / ");
    catat("-", "sheet_hilang", null, `Sheet "${dicari}" tidak ditemukan. Ada: ${wb.namaLembar.join(", ")}`);
    return hasil(`Sheet untuk profil ${p.id} tidak ditemukan`);
  }
  const lembar = ws;
  const sheet = lembar.nama;
  const teksHeader = (r: number): string[] =>
    Array.from({ length: lembar.jumlahKolom }, (_, i) => {
      const v = lembar.sel(r, i + 1);
      return v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    });
  const aliasNorm = p.kolom.map((k) => k.alias.map(norm));

  // 2. Temukan baris header: baris dengan alias cocok terbanyak (seri: dihitung sebagai satu kecocokan)
  let barisHeader = p.header.baris;
  let skorTerbaik = -1;
  const seriRe = p.seri.map((s) => new RegExp(s.pola));
  for (let r = 1; r <= Math.min(p.header.cari_sampai, lembar.jumlahBaris); r++) {
    const h = teksHeader(r).map(norm);
    const s = aliasNorm.filter((as) => as.some((a) => h.includes(a))).length + (seriRe.some((re) => h.some((x) => re.test(x))) ? 1 : 0);
    if (s > skorTerbaik || (s === skorTerbaik && r === p.header.baris)) {
      skorTerbaik = s;
      barisHeader = r;
    }
  }
  // Tidak ada alias yang cocok persis (misalnya header berganti nama): pakai baris header profil,
  // lalu pemetaan kemiripan di bawah yang menentukan.
  if (skorTerbaik <= 0) barisHeader = p.header.baris;
  else if (barisHeader !== p.header.baris)
    catat(sheet, "header_pindah", null, `Header ditemukan di baris ${barisHeader}, profil menyebut baris ${p.header.baris}`);

  const header = teksHeader(barisHeader);
  const hn = header.map(norm);
  const abaikan = p.abaikan_pola.map((x) => new RegExp(x));
  const seri = p.seri.map((s) => ({ ...s, re: new RegExp(s.pola) }));
  const terpakai = new Set<number>();
  const peta = new Map<string, number>();

  // 3a. Pemetaan alias persis (posisi profil diutamakan bila alias muncul lebih dari sekali)
  for (const k of p.kolom) {
    if (k.relatif) continue;
    const as = k.alias.map(norm);
    const kandidat = hn.map((h, i) => ({ h, i })).filter((x) => as.includes(x.h) && !terpakai.has(x.i + 1));
    const pilih = kandidat.find((x) => x.i + 1 === k.posisi) ?? kandidat[0];
    if (pilih) {
      peta.set(k.nama, pilih.i + 1);
      terpakai.add(pilih.i + 1);
      if (k.posisi !== null && pilih.i + 1 !== k.posisi)
        catat(sheet, "kolom_pindah", k.nama, `"${header[pilih.i]}" di kolom ${pilih.i + 1}, profil menyebut ${k.posisi}`);
    }
  }
  // 3b. Konfirmasi manusia yang sudah ada
  for (const k of p.kolom) {
    if (k.relatif || peta.has(k.nama)) continue;
    for (const kf of konfirmasi.kolom.filter((x) => x.profil === p.id && x.kolom === k.nama && x.keputusan === "terima")) {
      const i = hn.findIndex((h, j) => h === norm(kf.header) && !terpakai.has(j + 1));
      if (i >= 0) {
        peta.set(k.nama, i + 1);
        terpakai.add(i + 1);
        catat(sheet, "kolom_berganti_nama", k.nama, `"${k.alias[0]}" kini bernama "${header[i]}" (dikonfirmasi manusia)`, null, header[i]);
        break;
      }
    }
  }
  // 3c. Kemiripan
  for (const k of p.kolom) {
    if (k.relatif || peta.has(k.nama)) continue;
    const ditolak = new Set(
      konfirmasi.kolom.filter((x) => x.profil === p.id && x.kolom === k.nama && x.keputusan === "tolak").map((x) => norm(x.header)),
    );
    let terbaik: { i: number; s: number } | null = null;
    hn.forEach((h, i) => {
      if (h === "" || terpakai.has(i + 1) || ditolak.has(h)) return;
      if (abaikan.some((re) => re.test(h)) || seri.some((s) => s.re.test(h))) return;
      for (const a of k.alias) {
        const s = kemiripan(a, h);
        if (!terbaik || s > terbaik.s) terbaik = { i, s };
      }
    });
    const t = terbaik as { i: number; s: number } | null;
    if (t && t.s >= p.toleransi.otomatis) {
      peta.set(k.nama, t.i + 1);
      terpakai.add(t.i + 1);
      catat(sheet, "kolom_berganti_nama", k.nama, `"${k.alias[0]}" kini bernama "${header[t.i]}" (dipetakan otomatis)`, t.s, header[t.i]);
    } else if (t && t.s >= p.toleransi.konfirmasi) {
      terpakai.add(t.i + 1);
      catat(
        sheet,
        "perlu_konfirmasi",
        k.nama,
        `"${header[t.i]}" mungkin "${k.alias[0]}"; tidak dipetakan sebelum dikonfirmasi${k.wajib ? " (kolom wajib)" : ""}`,
        t.s,
        header[t.i],
      );
    } else {
      catat(sheet, "kolom_hilang", k.nama, `Kolom "${k.alias[0]}" tidak ditemukan${k.wajib ? " (wajib)" : ""}`);
    }
  }
  // 3d. Kolom relatif (misalnya angka di kanan kolom nama)
  for (const k of p.kolom) {
    if (!k.relatif) continue;
    const dasar = peta.get(k.relatif.kolom);
    if (dasar !== undefined) {
      peta.set(k.nama, dasar + k.relatif.geser);
      terpakai.add(dasar + k.relatif.geser);
    }
  }
  const hilangWajib = p.kolom.filter((k) => k.wajib && !peta.has(k.nama)).map((k) => k.nama);
  if (hilangWajib.length > 0)
    return hasil(`Kolom wajib tidak terpetakan di ${sheet}: ${hilangWajib.join(", ")}`, {
      sheet,
      barisHeader,
      peta: Object.fromEntries(peta),
    });

  // 4. Seri (misalnya AVG per bulan) dan kolom tak dikenal
  const petaSeri = new Map<number, string>();
  const kolomBaru = new Map<number, string>();
  hn.forEach((h, i) => {
    const c = i + 1;
    if (h === "" || terpakai.has(c)) return;
    for (const s of seri) {
      const m = s.re.exec(h);
      if (m) {
        const label = s.label_offset > 0 ? lembar.sel(barisHeader + s.label_offset, c) : null;
        petaSeri.set(c, `${s.nama}:${m[1] ?? h}${label === null ? "" : ` ${String(label)}`}`);
        return;
      }
    }
    if (abaikan.some((re) => re.test(h))) return;
    const label = header[i] ?? h;
    kolomBaru.set(c, label);
    catat(sheet, "kolom_baru", label, `Kolom tak dikenal "${label}" di kolom ${c}; disimpan di atribut_tambahan`, null, label);
  });

  // 5. Baris data (staging, nilai apa adanya); baris yang seluruh kolom profilnya kosong dilewati
  const baris: BarisStaging[] = [];
  for (let r = barisHeader + p.data_offset; r <= lembar.jumlahBaris; r++) {
    const nilai: Record<string, Nilai> = {};
    let ada = false;
    for (const [n, c] of peta) {
      nilai[n] = lembar.sel(r, c);
      if (nilai[n] !== null) ada = true;
    }
    for (const [c, n] of petaSeri) nilai[n] = lembar.sel(r, c);
    if (!ada) continue;
    const tambahan: Record<string, Nilai> = {};
    for (const [c, n] of kolomBaru) {
      const v = lembar.sel(r, c);
      if (v !== null) tambahan[n] = v;
    }
    baris.push({ berkas, sheet, baris: r, nilai, tambahan });
  }
  return hasil(null, { sheet, barisHeader, peta: Object.fromEntries(peta), baris });
};
