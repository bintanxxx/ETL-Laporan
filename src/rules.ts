/**
 * Aturan bisnis murni. Ambang dan aturan kasus tepi dibaca dari config/params.yaml (tidak ditulis di kode).
 * Tanggal acuan selalu argumen; tidak ada tanggal sistem.
 */
import type { Kuadran, Params } from "./konfigurasi.ts";

export type { Kuadran, Params } from "./konfigurasi.ts";
export { muatParams } from "./konfigurasi.ts";

/** Label kuadran untuk rata-rata per hari; batas bawah inklusif, batas atas eksklusif. */
export const labelKuadran = (kuadran: Kuadran[], x: number | null): string | null => {
  if (x === null || !Number.isFinite(x)) return null;
  for (const k of kuadran) if ((k.min === null || x >= k.min) && (k.max === null || x < k.max)) return k.label;
  return null;
};

/** Rumus IFS seperti contoh jadi, disusun dari params. */
export const rumusKuadran = (kuadran: Kuadran[], sel: string): string => {
  const bagian = kuadran.map((k) => {
    const s: string[] = [];
    if (k.min !== null) s.push(`${sel}>=${k.min}`);
    if (k.max !== null) s.push(`${sel}<${k.max}`);
    return `${s.length === 2 ? `AND(${s.join(",")})` : (s[0] ?? "TRUE")},"${k.label}"`;
  });
  return `_xlfn.IFS(${bagian.join(",")})`;
};

export const hariDalamBulan = (tahun: number, bulan: number): number => new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
export const akhirBulan = (tahun: number, bulan: number): Date => new Date(Date.UTC(tahun, bulan - 1, hariDalamBulan(tahun, bulan)));

/** Hari kerja metode kalender_sejak_aktivasi; 0 bila aktivasi setelah akhir bulan. */
export const hariKerja = (tahun: number, bulan: number, aktivasi: Date | null): number => {
  const n = hariDalamBulan(tahun, bulan);
  if (!aktivasi) return n;
  const ia = aktivasi.getUTCFullYear() * 12 + aktivasi.getUTCMonth();
  const ib = tahun * 12 + (bulan - 1);
  if (ia < ib) return n;
  if (ia > ib) return 0;
  return n - aktivasi.getUTCDate() + 1;
};

/** Rata-rata per hari = total / hari kerja; null bila hari kerja 0 atau data kosong. */
export const rataPerHari = (total: number | null, hk: number | null): number | null =>
  total === null || hk === null || hk <= 0 ? null : total / hk;

export const rataRata = (xs: (number | null)[]): number | null => {
  const a = xs.filter((x): x is number => x !== null);
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
};

/** Tanggal acuan usia dan versi parameter (params.usia.acuan; K9). */
export const tanggalAcuan = (p: Params, tahun: number, bulan: number): Date => {
  switch (p.usia.acuan) {
    case "akhir_bulan":
      return akhirBulan(tahun, bulan);
  }
};

export type StatusUnit = "AKTIF" | "BARU" | "MATI";
/** MATI bila total transaksi bulan ini 0; BARU bila tidak punya nilai bulan lalu; selain itu AKTIF. */
export const statusUnit = (total: number, avgLalu: number | null): StatusUnit =>
  total === 0 ? "MATI" : avgLalu === null ? "BARU" : "AKTIF";

/** Selisih bulan ini - bulan lalu (Excel menganggap kosong = 0). */
export const selisih = (kini: number | null, lalu: number | null): number | null => (kini === null ? null : kini - (lalu ?? 0));

/** % growth; null bila bulan lalu kosong atau 0 (unit baru, K6). */
export const growth = (kini: number | null, lalu: number | null): number | null =>
  kini === null || lalu === null || lalu === 0 ? null : (kini - lalu) / lalu;

/** Usia dalam bulan penuh seperti DATEDIF(awal, acuan, "M"). */
export const usiaBulan = (awal: Date | null, acuan: Date): number | null => {
  if (!awal) return null;
  let m = (acuan.getUTCFullYear() - awal.getUTCFullYear()) * 12 + (acuan.getUTCMonth() - awal.getUTCMonth());
  if (acuan.getUTCDate() < awal.getUTCDate()) m--;
  return m < 0 ? null : m;
};

export const kelompokUsia = (kel: Params["kelompok_usia"], usia: number | null): string | null => {
  if (usia === null) return null;
  for (const k of kel) if (k.max === null || usia < k.max) return k.label;
  return null;
};
