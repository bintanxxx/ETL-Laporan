/**
 * Validasi baris staging (S2-07).
 *   1. Konversi tipe menurut profil (teks, angka, tanggal). Isi yang tidak bisa dikonversi = anomali.
 *   2. Aturan domain dengan zod (ID bilangan bulat positif, total >= 0, hari kerja 0..31, ...).
 *   3. Kolom wajib kosong/tidak sah -> baris ditolak; kolom opsional tidak sah -> nilainya dikosongkan,
 *      baris tetap dipakai. Keduanya dicatat (tidak dibuang diam-diam, AGENTS.md aturan 6).
 *   4. Lintas baris: nilai kolom `kunci` profil harus unik; baris kedua dst. ditolak sebagai duplikat.
 */
import { z } from "zod";
import { angka, type Nilai, norm, tanggal, teks } from "./excel.ts";
import type { Profil } from "./konfigurasi.ts";
import type { BarisStaging } from "./profil.ts";

export type Anomali = {
  berkas: string;
  sheet: string;
  baris: number | null;
  jenis: string;
  kolom: string | null;
  nilai: string | null;
  keterangan: string;
};

export type NilaiBersih = string | number | Date | null;
export type BarisBersih = { asal: BarisStaging; v: Record<string, NilaiBersih> };
export type HasilValidasi = { valid: BarisBersih[]; anomali: Anomali[]; ditolak: number };

export const tampil = (v: Nilai): string | null => (v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

const KOLOM_IDENTITAS = new Set(["id_atm", "nama_atm"]);

/** Aturan domain per nama kolom profil (berlaku di semua profil yang memakai nama itu). */
const DOMAIN: Record<string, z.ZodType<NilaiBersih>> = {
  id_atm: z.number().int("ID ATM harus bilangan bulat").positive("ID ATM harus positif").nullable(),
  total_txn: z.number().int("total transaksi harus bilangan bulat").nonnegative("total transaksi negatif").nullable(),
  hari_kerja: z.number().int("hari kerja harus bilangan bulat").min(0, "hari kerja negatif").max(31, "hari kerja > 31").nullable(),
};
const DOMAIN_SERI: Record<string, z.ZodType<NilaiBersih>> = {
  avg: z.number().nonnegative("rata-rata negatif").nullable(),
};

const jenisBukanTipe = (kolom: string, tipe: string): string =>
  tipe === "tanggal"
    ? "tanggal_tidak_valid"
    : kolom === "total_txn"
      ? "total_bukan_angka"
      : kolom === "id_atm"
        ? "id_bukan_angka"
        : "bukan_angka";

export const validasi = (p: Profil, baris: BarisStaging[]): HasilValidasi => {
  const anomali: Anomali[] = [];
  const valid: BarisBersih[] = [];
  let ditolak = 0;
  const tipe = new Map(p.kolom.map((k) => [k.nama, k]));
  const kunciTerlihat = new Map<string, Map<string, number>>((p.kunci ?? []).map((k) => [k, new Map()]));

  for (const b of baris) {
    const catat = (jenis: string, kolom: string | null, nilai: Nilai, ket: string): void => {
      anomali.push({ berkas: b.berkas, sheet: b.sheet, baris: b.baris, jenis, kolom, nilai: tampil(nilai), keterangan: ket });
    };
    const v: Record<string, NilaiBersih> = {};
    let tolak = false;
    for (const [nama, mentah] of Object.entries(b.nilai)) {
      const seri = nama.includes(":") ? nama.slice(0, nama.indexOf(":")) : null;
      const k = tipe.get(nama);
      const t = k?.tipe ?? "angka"; // seri selalu angka
      const wajib = k?.wajib ?? false;
      // 1. konversi
      const x = t === "teks" ? teks(mentah) : t === "angka" ? angka(mentah) : tanggal(mentah);
      if (x === undefined) {
        catat(jenisBukanTipe(nama, t), nama, mentah, `Nilai bukan ${t}${wajib ? "; baris ditolak" : "; nilai dikosongkan"}`);
        if (wajib) tolak = true;
        v[nama] = null;
        continue;
      }
      // 2. domain
      const aturan = DOMAIN[nama] ?? (seri ? DOMAIN_SERI[seri] : undefined);
      if (aturan && x !== null) {
        const r = aturan.safeParse(x);
        if (!r.success) {
          catat(
            "nilai_tidak_wajar",
            nama,
            mentah,
            `${r.error.issues[0]?.message ?? "tidak sah"}${wajib ? "; baris ditolak" : "; nilai dikosongkan"}`,
          );
          if (wajib) tolak = true;
          v[nama] = null;
          continue;
        }
      }
      if (x === null && wajib) {
        catat(
          KOLOM_IDENTITAS.has(nama) ? "identitas_kosong" : "nilai_wajib_kosong",
          nama,
          null,
          `Kolom wajib ${nama} kosong; baris ditolak`,
        );
        tolak = true;
      }
      v[nama] = x;
    }
    // 3. lintas baris: kunci unik
    if (!tolak)
      for (const [kunci, terlihat] of kunciTerlihat) {
        const x = v[kunci];
        if (x === null || x === undefined) continue;
        const kk = typeof x === "string" ? norm(x) : String(x);
        const sebelum = terlihat.get(kk);
        if (sebelum !== undefined) {
          catat("duplikat", kunci, b.nilai[kunci] ?? null, `${kunci} sudah muncul di baris ${sebelum}; baris ini ditolak`);
          tolak = true;
          break;
        }
      }
    if (tolak) {
      ditolak++;
      continue;
    }
    for (const [kunci, terlihat] of kunciTerlihat) {
      const x = v[kunci];
      if (x !== null && x !== undefined) terlihat.set(typeof x === "string" ? norm(x) : String(x), b.baris);
    }
    valid.push({ asal: b, v });
  }
  return { valid, anomali, ditolak };
};
