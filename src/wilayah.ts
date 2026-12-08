/**
 * Normalisasi wilayah (S2-08) terhadap referensi publik (config/referensi/wilayah.csv, S1-10).
 *
 * Prinsip: teks wilayah di laporan TIDAK diubah (format laporan tetap sama dengan sumber); sistem
 * menambahkan kode dan nama baku agar pengelompokan (rekap provinsi, kab/kota) tidak pecah karena
 * beda penulisan ("KAB DELI SERDANG" vs "Kabupaten Deli Serdang"). Nama yang tidak dikenali tidak
 * ditebak: kode dibiarkan kosong dan dicatat sebagai anomali.
 */
import { readFileSync } from "node:fs";
import { kemiripan, norm } from "./excel.ts";

export type Wilayah = { kode: string; tingkat: "provinsi" | "kab_kota"; nama: string; kode_induk: string | null };
export type Referensi = { provinsi: Wilayah[]; kabKota: Wilayah[]; perKode: Map<string, Wilayah> };

export const muatReferensi = (berkas: string): Referensi => {
  const baris = readFileSync(berkas, "utf8").trim().split(/\r?\n/).slice(1);
  const semua: Wilayah[] = baris.map((b, i) => {
    const m = /^([\d.]+),(provinsi|kab_kota),"([^"]*)",([\d]*)$/.exec(b);
    if (!m) throw new Error(`Referensi wilayah ${berkas} baris ${i + 2} tidak sah`);
    return { kode: m[1] as string, tingkat: m[2] as Wilayah["tingkat"], nama: m[3] as string, kode_induk: m[4] || null };
  });
  return {
    provinsi: semua.filter((w) => w.tingkat === "provinsi"),
    kabKota: semua.filter((w) => w.tingkat === "kab_kota"),
    perKode: new Map(semua.map((w) => [w.kode, w])),
  };
};

/** Bentuk baku untuk dibandingkan: singkatan umum diseragamkan, awalan "PROVINSI" dibuang. */
export const bakuProvinsi = (s: string): string =>
  ` ${norm(s)} `
    .replace(/ PRO[PV]INSI | PROV /g, " ")
    .replace(/ DKI /g, " DAERAH KHUSUS IBUKOTA ")
    .replace(/ D ?I /g, " DAERAH ISTIMEWA ")
    .replace(/\s+/g, " ")
    .trim();

export const bakuKabKota = (s: string): string =>
  ` ${norm(s)} `
    .replace(/ KAB /g, " KABUPATEN ")
    .replace(/ (KABUPATEN|KOTA) ADM(INISTRASI)? /g, " $1 ")
    .replace(/ KOTAMADYA /g, " KOTA ")
    .replace(/\s+/g, " ")
    .trim();
const tanpaAwalan = (s: string): string => s.replace(/^(KABUPATEN|KOTA) /, "");

export type StatusWilayah = "cocok" | "dinormalisasi" | "tidak_dikenal" | "ambigu" | "kosong";
export type HasilWilayah = {
  kode_provinsi: string | null;
  provinsi_baku: string | null;
  status_provinsi: StatusWilayah;
  kode_kab_kota: string | null;
  kab_kota_baku: string | null;
  status_kab_kota: StatusWilayah;
  /** true bila kab/kota dikenali tetapi berada di provinsi lain dari kolom provinsi. */
  tidak_konsisten: boolean;
};

const cari = (
  teks: string,
  calon: Wilayah[],
  baku: (s: string) => string,
  skorMin: number,
): { w: Wilayah | null; status: StatusWilayah } => {
  const b = baku(teks);
  const persis = calon.filter((w) => baku(w.nama) === b);
  if (persis.length === 1)
    return { w: persis[0] as Wilayah, status: norm(teks) === norm(persis[0]?.nama ?? "") ? "cocok" : "dinormalisasi" };
  // Tanpa awalan KABUPATEN/KOTA: cocok bila tunggal (misalnya "MEDAN"); "BANDUNG" ambigu.
  const inti = calon.filter((w) => tanpaAwalan(baku(w.nama)) === tanpaAwalan(b));
  if (inti.length === 1) return { w: inti[0] as Wilayah, status: "dinormalisasi" };
  if (inti.length > 1) return { w: null, status: "ambigu" };
  let terbaik: { w: Wilayah; s: number } | null = null;
  let kedua = 0;
  for (const w of calon) {
    const s = kemiripan(baku(w.nama), b);
    if (!terbaik || s > terbaik.s) {
      kedua = terbaik?.s ?? 0;
      terbaik = { w, s };
    } else if (s > kedua) kedua = s;
  }
  if (terbaik && terbaik.s >= skorMin)
    return terbaik.s === kedua ? { w: null, status: "ambigu" } : { w: terbaik.w, status: "dinormalisasi" };
  return { w: null, status: "tidak_dikenal" };
};

export const normalisasiWilayah = (ref: Referensi, provinsi: string | null, kabKota: string | null, skorMin: number): HasilWilayah => {
  const p = provinsi ? cari(provinsi, ref.provinsi, bakuProvinsi, skorMin) : { w: null, status: "kosong" as const };
  // kab/kota dicari di provinsinya dulu; bila tidak ketemu, di seluruh Indonesia (untuk deteksi tidak konsisten)
  let k: { w: Wilayah | null; status: StatusWilayah } = { w: null, status: "kosong" };
  if (kabKota) {
    if (p.w)
      k = cari(
        kabKota,
        ref.kabKota.filter((w) => w.kode_induk === p.w?.kode),
        bakuKabKota,
        skorMin,
      );
    if (!k.w) {
      const semua = cari(kabKota, ref.kabKota, bakuKabKota, skorMin);
      if (semua.w || k.status === "kosong") k = semua;
    }
  }
  const tidakKonsisten = p.w !== null && k.w !== null && k.w.kode_induk !== p.w.kode;
  return {
    kode_provinsi: p.w?.kode ?? null,
    provinsi_baku: p.w?.nama ?? null,
    status_provinsi: p.status,
    kode_kab_kota: k.w?.kode ?? null,
    kab_kota_baku: k.w?.nama ?? null,
    status_kab_kota: k.status,
    tidak_konsisten: tidakKonsisten,
  };
};
