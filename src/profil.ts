/**
 * Profil sumber: memuat YAML profil, menemukan sheet dan baris header, memetakan kolom,
 * dan mencatat schema drift (sheet/kolom hilang, baru, pindah, berganti nama, perlu konfirmasi).
 */
import { readFileSync } from "node:fs";
import type ExcelJS from "exceljs";
import { parse } from "yaml";
import { kemiripan, type Nilai, nilaiSel, norm } from "./excel.ts";

export type TipeKolom = "teks" | "angka" | "tanggal";
export type KolomProfil = {
  nama: string;
  alias: string[];
  posisi: number | null;
  relatif: { kolom: string; geser: number } | null;
  tipe: TipeKolom;
  wajib: boolean;
};
export type Profil = {
  id: string;
  versi: number;
  sheet: { nama: string[]; pola: string | null };
  header: { baris: number; cari_sampai: number };
  data_offset: number;
  kolom: KolomProfil[];
  seri: { nama: string; pola: string }[];
  abaikan_pola: string[];
  toleransi: { otomatis: number; konfirmasi: number };
};

export type JenisDrift =
  | "sheet_hilang"
  | "sheet_berganti_nama"
  | "header_pindah"
  | "kolom_hilang"
  | "kolom_baru"
  | "kolom_pindah"
  | "kolom_berganti_nama"
  | "perlu_konfirmasi";

export type Drift = {
  profil: string;
  berkas: string;
  sheet: string;
  jenis: JenisDrift;
  kolom: string | null;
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
  baris: BarisStaging[];
  drift: Drift[];
  fatal: string | null;
};

// ---------- validasi profil (pengganti zod sampai dependensi disetujui) ----------
const gagal = (berkas: string, pesan: string): never => {
  throw new Error(`Profil ${berkas} tidak sah: ${pesan}`);
};
const obj = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown, f: string, b: string): string => (typeof x === "string" && x !== "" ? x : gagal(b, `${f} harus teks`));
const num = (x: unknown, f: string, b: string): number => (typeof x === "number" ? x : gagal(b, `${f} harus angka`));
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.map((s) => String(s)) : []);

export const muatProfil = (berkas: string): Profil => {
  const r = obj(parse(readFileSync(berkas, "utf8")));
  const sh = obj(r.sheet);
  const hd = obj(r.header);
  const tl = obj(r.toleransi);
  const kolom = (Array.isArray(r.kolom) ? r.kolom : []).map((k, i): KolomProfil => {
    const o = obj(k);
    const rel = o.relatif ? obj(o.relatif) : null;
    const tipe = str(o.tipe, `kolom[${i}].tipe`, berkas);
    if (tipe !== "teks" && tipe !== "angka" && tipe !== "tanggal") gagal(berkas, `kolom[${i}].tipe tidak dikenal`);
    return {
      nama: str(o.nama, `kolom[${i}].nama`, berkas),
      alias: strs(o.alias),
      posisi: typeof o.posisi === "number" ? o.posisi : null,
      relatif: rel ? { kolom: str(rel.kolom, "relatif.kolom", berkas), geser: num(rel.geser, "relatif.geser", berkas) } : null,
      tipe: tipe as TipeKolom,
      wajib: o.wajib === true,
    };
  });
  if (kolom.length === 0) gagal(berkas, "kolom kosong");
  const p: Profil = {
    id: str(r.id, "id", berkas),
    versi: num(r.versi, "versi", berkas),
    sheet: { nama: strs(sh.nama), pola: typeof sh.pola === "string" ? sh.pola : null },
    header: { baris: num(hd.baris, "header.baris", berkas), cari_sampai: num(hd.cari_sampai, "header.cari_sampai", berkas) },
    data_offset: num(r.data_offset, "data_offset", berkas),
    kolom,
    seri: (Array.isArray(r.seri) ? r.seri : []).map((s) => ({
      nama: str(obj(s).nama, "seri.nama", berkas),
      pola: str(obj(s).pola, "seri.pola", berkas),
    })),
    abaikan_pola: strs(r.abaikan_pola),
    toleransi: { otomatis: num(tl.otomatis, "toleransi.otomatis", berkas), konfirmasi: num(tl.konfirmasi, "toleransi.konfirmasi", berkas) },
  };
  if (p.sheet.nama.length === 0 && !p.sheet.pola) gagal(berkas, "sheet.nama atau sheet.pola wajib");
  return p;
};

const isiVar = (pola: string, vars: Record<string, string>): string =>
  pola.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);

// ---------- pembacaan ----------
export const bacaDenganProfil = (
  wb: ExcelJS.Workbook,
  p: Profil,
  berkas: string,
  vars: Record<string, string> = {},
): HasilBaca => {
  const drift: Drift[] = [];
  const catat = (sheet: string, jenis: JenisDrift, kolom: string | null, detail: string, skor: number | null = null): void => {
    drift.push({ profil: p.id, berkas, sheet, jenis, kolom, detail, skor });
  };
  const hasil = (fatal: string | null, extra: Partial<HasilBaca> = {}): HasilBaca => ({
    profil: p.id,
    sheet: null,
    barisHeader: null,
    baris: [],
    drift,
    fatal,
    ...extra,
  });

  // 1. Temukan sheet
  const namaSheet = wb.worksheets.map((w) => w.name);
  let ws: ExcelJS.Worksheet | undefined;
  if (p.sheet.pola) {
    const re = new RegExp(isiVar(p.sheet.pola, vars), "i");
    ws = wb.worksheets.find((w) => re.test(w.name.trim()));
  }
  if (!ws && p.sheet.nama.length > 0) {
    const target = p.sheet.nama.map(norm);
    ws = wb.worksheets.find((w) => target.includes(norm(w.name)));
    if (!ws) {
      let terbaik: { w: ExcelJS.Worksheet; s: number } | null = null;
      for (const w of wb.worksheets)
        for (const n of p.sheet.nama) {
          const s = kemiripan(n, w.name);
          if (!terbaik || s > terbaik.s) terbaik = { w, s };
        }
      if (terbaik && terbaik.s >= p.toleransi.konfirmasi) {
        const otomatis = terbaik.s >= p.toleransi.otomatis;
        catat(
          terbaik.w.name,
          otomatis ? "sheet_berganti_nama" : "perlu_konfirmasi",
          null,
          `Sheet "${p.sheet.nama[0]}" tidak ada; kandidat "${terbaik.w.name}"${otomatis ? " dipakai otomatis" : " perlu konfirmasi manusia"}`,
          terbaik.s,
        );
        if (otomatis) ws = terbaik.w;
      }
    }
  }
  if (!ws) {
    const dicari = p.sheet.pola ? isiVar(p.sheet.pola, vars) : p.sheet.nama.join(" / ");
    catat("-", "sheet_hilang", null, `Sheet "${dicari}" tidak ditemukan. Ada: ${namaSheet.join(", ")}`);
    return hasil(`Sheet untuk profil ${p.id} tidak ditemukan`);
  }
  const sheet = ws.name;
  const jumlahKolom = ws.columnCount;
  const teksHeader = (r: number): string[] =>
    Array.from({ length: jumlahKolom }, (_, i) => {
      const v = nilaiSel(ws.getRow(r).getCell(i + 1).value);
      return v === null ? "" : String(v);
    });
  const aliasNorm = p.kolom.map((k) => k.alias.map(norm));

  // 2. Temukan baris header: baris dengan alias cocok terbanyak
  let barisHeader = p.header.baris;
  let skorTerbaik = -1;
  for (let r = 1; r <= Math.min(p.header.cari_sampai, ws.rowCount); r++) {
    const h = teksHeader(r).map(norm);
    const s = aliasNorm.filter((as) => as.some((a) => h.includes(a))).length;
    if (s > skorTerbaik) {
      skorTerbaik = s;
      barisHeader = r;
    }
  }
  if (barisHeader !== p.header.baris)
    catat(sheet, "header_pindah", null, `Header ditemukan di baris ${barisHeader}, profil menyebut baris ${p.header.baris}`);

  const header = teksHeader(barisHeader);
  const hn = header.map(norm);
  const abaikan = p.abaikan_pola.map((x) => new RegExp(x));
  const seri = p.seri.map((s) => ({ ...s, re: new RegExp(s.pola) }));
  const terpakai = new Set<number>();
  const peta = new Map<string, number>(); // nama kolom -> indeks kolom (1-based)

  // 3. Pemetaan: alias persis, lalu kemiripan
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
  for (const k of p.kolom) {
    if (k.relatif || peta.has(k.nama)) continue;
    let terbaik: { i: number; s: number } | null = null;
    hn.forEach((h, i) => {
      if (h === "" || terpakai.has(i + 1)) return;
      for (const a of k.alias) {
        const s = kemiripan(a, h);
        if (!terbaik || s > terbaik.s) terbaik = { i, s };
      }
    });
    const t = terbaik as { i: number; s: number } | null;
    if (t && t.s >= p.toleransi.otomatis) {
      peta.set(k.nama, t.i + 1);
      terpakai.add(t.i + 1);
      catat(sheet, "kolom_berganti_nama", k.nama, `"${k.alias[0]}" kini bernama "${header[t.i]}" (dipetakan otomatis)`, t.s);
    } else if (t && t.s >= p.toleransi.konfirmasi) {
      terpakai.add(t.i + 1);
      catat(sheet, "perlu_konfirmasi", k.nama, `"${header[t.i]}" mungkin "${k.alias[0]}"; tidak dipetakan sebelum dikonfirmasi`, t.s);
    } else {
      catat(sheet, "kolom_hilang", k.nama, `Kolom "${k.alias[0]}" tidak ditemukan${k.wajib ? " (wajib)" : ""}`);
    }
  }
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
    return hasil(`Kolom wajib tidak terpetakan di ${sheet}: ${hilangWajib.join(", ")}`, { sheet, barisHeader });

  // 4. Seri dan kolom tak dikenal
  const petaSeri = new Map<number, string>();
  const kolomBaru = new Map<number, string>();
  hn.forEach((h, i) => {
    const c = i + 1;
    if (h === "" || terpakai.has(c)) return;
    for (const s of seri) {
      const m = s.re.exec(h);
      if (m) {
        petaSeri.set(c, `${s.nama}:${m[1] ?? h}`);
        return;
      }
    }
    if (abaikan.some((re) => re.test(h))) return;
    kolomBaru.set(c, header[i] ?? h);
    catat(sheet, "kolom_baru", header[i] ?? h, `Kolom tak dikenal "${header[i]}" di kolom ${c}; disimpan di atribut_tambahan`);
  });

  // 5. Baris data (staging, nilai apa adanya)
  const baris: BarisStaging[] = [];
  for (let r = barisHeader + p.data_offset; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const nilai: Record<string, Nilai> = {};
    let ada = false;
    for (const [n, c] of peta) {
      nilai[n] = nilaiSel(row.getCell(c).value);
      if (nilai[n] !== null) ada = true;
    }
    for (const [c, n] of petaSeri) nilai[n] = nilaiSel(row.getCell(c).value);
    if (!ada) continue;
    const tambahan: Record<string, Nilai> = {};
    for (const [c, n] of kolomBaru) {
      const v = nilaiSel(row.getCell(c).value);
      if (v !== null) tambahan[n] = v;
    }
    baris.push({ berkas, sheet, baris: r, nilai, tambahan });
  }
  return hasil(null, { sheet, barisHeader, baris });
};
