/**
 * Analisis pilihan dari katalog (config/katalog_analisis.yaml). Ukuran, pengelompokan, dan filter
 * hanya boleh dari daftar putih; kunci yang tidak dikenal ditolak. Versi demo menghitung di memori;
 * saat pindah ke SQL, daftar putih yang sama dipakai untuk menyusun query.
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Fakta, HasilRun } from "./pipeline.ts";
import { kelompokUsia, rataRata } from "./rules.ts";

export type Katalog = { ukuran: Record<string, string>; kelompok: Record<string, string>; filter: string[] };
export const muatKatalog = (): Katalog => parse(readFileSync("config/katalog_analisis.yaml", "utf8")) as Katalog;

type FnKelompok = (f: Fakta, h: HasilRun) => string | null;
const KELOMPOK: Record<string, FnKelompok> = {
  ritel: (f) => f.ritel,
  provinsi: (f) => f.provinsi,
  kab_kota: (f) => f.kab_kota,
  cabang: (f) => f.cabang,
  kuadran: (f) => f.q_kini,
  kelompok_usia: (f, h) => kelompokUsia(h.params.kelompok_usia, f.usia),
};
const UKURAN: Record<string, (fs: Fakta[]) => number | null> = {
  jumlah_unit: (fs) => fs.length,
  rata_per_hari: (fs) => rataRata(fs.map((f) => f.avg_kini)),
  total_txn: (fs) => fs.reduce((s, f) => s + f.total_txn, 0),
  rata_selisih: (fs) => rataRata(fs.map((f) => f.selisih)),
  rata_growth: (fs) => rataRata(fs.map((f) => f.growth)),
};

export type Permintaan = { ukuran: string[]; kelompok: string; filter: Record<string, string> };
export type HasilAnalisis = {
  label_kelompok: string;
  ukuran: { kunci: string; label: string }[];
  baris: { kelompok: string; nilai: Record<string, number | null> }[];
  kunci: (f: Fakta) => string | null;
};

export const analisis = (h: HasilRun, p: Permintaan): HasilAnalisis => {
  const kat = muatKatalog();
  const fnK = KELOMPOK[p.kelompok];
  if (!fnK || !(p.kelompok in kat.kelompok)) throw new Error(`Pengelompokan "${p.kelompok}" tidak ada di katalog`);
  for (const u of p.ukuran) if (!UKURAN[u] || !(u in kat.ukuran)) throw new Error(`Ukuran "${u}" tidak ada di katalog`);
  let fs = h.fakta;
  for (const [k, v] of Object.entries(p.filter)) {
    if (v === "") continue;
    const fnF = KELOMPOK[k];
    if (!fnF || !kat.filter.includes(k)) throw new Error(`Filter "${k}" tidak ada di katalog`);
    fs = fs.filter((f) => (fnF(f, h) ?? "(kosong)") === v);
  }
  const kunci = (f: Fakta): string | null => fnK(f, h);
  const grup = new Map<string, Fakta[]>();
  for (const f of fs) {
    const k = kunci(f) ?? "(kosong)";
    grup.set(k, [...(grup.get(k) ?? []), f]);
  }
  const urutQ = h.params.kuadran.map((k) => k.label);
  const urutU = h.params.kelompok_usia.map((k) => k.label);
  const urut = p.kelompok === "kuadran" ? urutQ : p.kelompok === "kelompok_usia" ? urutU : null;
  const keys = [...grup.keys()].sort((a, b) => (urut ? urut.indexOf(a) - urut.indexOf(b) : a.localeCompare(b)));
  return {
    label_kelompok: kat.kelompok[p.kelompok] ?? p.kelompok,
    ukuran: p.ukuran.map((u) => ({ kunci: u, label: kat.ukuran[u] ?? u })),
    baris: keys.map((k) => ({
      kelompok: k,
      nilai: Object.fromEntries(p.ukuran.map((u) => [u, (UKURAN[u] as (x: Fakta[]) => number | null)(grup.get(k) ?? [])])),
    })),
    kunci,
  };
};

/** Nilai unik untuk pilihan filter (dari data, bukan input bebas). */
export const nilaiFilter = (h: HasilRun, k: string): string[] => {
  const fn = KELOMPOK[k];
  if (!fn) return [];
  return [...new Set(h.fakta.map((f) => fn(f, h) ?? "(kosong)"))].sort();
};
