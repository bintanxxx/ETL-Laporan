/**
 * Rekonsiliasi (S4-05): membandingkan sheet laporan hasil sistem dengan sheet laporan jadi (contoh)
 * sel per sel. Baris dipasangkan menurut kolom kunci (ID), kolom menurut teks header (baris 1).
 * Hasil: persen sel cocok, selisih maksimum per kolom, cakupan (kolom/baris yang dibandingkan),
 * dan contoh perbedaan untuk diselidiki (S4-06).
 */
import type { Nilai } from "./excel.ts";
import { norm } from "./excel.ts";
import type { Lembar } from "./workbook.ts";

export type BedaSel = { kunci: string; acuan: string; sistem: string };
export type HasilKolom = {
  kolom: string;
  dibandingkan: number;
  cocok: number;
  /** Selisih absolut terbesar untuk pasangan angka (null bila tidak ada pasangan angka). */
  selisih_maks: number | null;
  beda: BedaSel[];
};
export type HasilRekonsiliasi = {
  baris_acuan: number;
  baris_sistem: number;
  baris_berpasangan: number;
  hanya_acuan: string[];
  hanya_sistem: string[];
  kolom: HasilKolom[];
  kolom_hanya_acuan: string[];
  kolom_hanya_sistem: string[];
  sel_dibandingkan: number;
  sel_cocok: number;
  akurasi: number;
};

export type OpsiRekonsiliasi = {
  kunci?: string;
  barisHeader?: number;
  /** Toleransi relatif untuk angka (perbedaan pembulatan floating point). */
  toleransi?: number;
  /** Batas contoh perbedaan per kolom. */
  contoh?: number;
};

const tampil = (v: Nilai): string =>
  v === null ? "(kosong)" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(v) : `"${String(v)}"`;

/** Kesamaan dua nilai sel: angka dengan toleransi relatif, tanggal per hari, teks setelah trim. */
export const samaNilai = (a: Nilai, b: Nilai, tol = 1e-9): boolean => {
  if (a === null || b === null) return a === b;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  if (a instanceof Date && b instanceof Date) return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
  if (typeof a === "string" && typeof b === "string") return a.trim() === b.trim();
  return false;
};

const peta = (l: Lembar, barisHeader: number, kunci: string): { header: Map<string, number>; baris: Map<string, number> } => {
  const header = new Map<string, number>();
  for (let c = 1; c <= l.jumlahKolom; c++) {
    const h = l.sel(barisHeader, c);
    if (h !== null && !header.has(norm(String(h)))) header.set(norm(String(h)), c);
  }
  const ck = header.get(norm(kunci));
  const baris = new Map<string, number>();
  if (ck === undefined) throw new Error(`Kolom kunci "${kunci}" tidak ada di sheet ${l.nama}`);
  for (let r = barisHeader + 1; r <= l.jumlahBaris; r++) {
    const k = l.sel(r, ck);
    if (k !== null && !baris.has(String(k))) baris.set(String(k), r);
  }
  return { header, baris };
};

export const rekonsiliasi = (acuan: Lembar, sistem: Lembar, opsi: OpsiRekonsiliasi = {}): HasilRekonsiliasi => {
  const kunci = opsi.kunci ?? "ID";
  const bh = opsi.barisHeader ?? 1;
  const tol = opsi.toleransi ?? 1e-9;
  const nContoh = opsi.contoh ?? 10;
  const a = peta(acuan, bh, kunci);
  const s = peta(sistem, bh, kunci);
  const namaKolom = (l: Lembar, c: number): string => String(l.sel(bh, c));
  const kolomBersama = [...a.header.keys()].filter((h) => s.header.has(h));
  const pasangan = [...a.baris.keys()].filter((k) => s.baris.has(k));
  const kolom: HasilKolom[] = kolomBersama.map((h) => {
    const ca = a.header.get(h) as number;
    const cs = s.header.get(h) as number;
    const hk: HasilKolom = { kolom: namaKolom(acuan, ca), dibandingkan: 0, cocok: 0, selisih_maks: null, beda: [] };
    for (const k of pasangan) {
      const va = acuan.sel(a.baris.get(k) as number, ca);
      const vs = sistem.sel(s.baris.get(k) as number, cs);
      hk.dibandingkan++;
      if (typeof va === "number" && typeof vs === "number") hk.selisih_maks = Math.max(hk.selisih_maks ?? 0, Math.abs(va - vs));
      if (samaNilai(va, vs, tol)) hk.cocok++;
      else if (hk.beda.length < nContoh) hk.beda.push({ kunci: k, acuan: tampil(va), sistem: tampil(vs) });
    }
    return hk;
  });
  const sel_dibandingkan = kolom.reduce((t, k) => t + k.dibandingkan, 0);
  const sel_cocok = kolom.reduce((t, k) => t + k.cocok, 0);
  return {
    baris_acuan: a.baris.size,
    baris_sistem: s.baris.size,
    baris_berpasangan: pasangan.length,
    hanya_acuan: [...a.baris.keys()].filter((k) => !s.baris.has(k)),
    hanya_sistem: [...s.baris.keys()].filter((k) => !a.baris.has(k)),
    kolom,
    kolom_hanya_acuan: [...a.header.keys()].filter((h) => !s.header.has(h)),
    kolom_hanya_sistem: [...s.header.keys()].filter((h) => !a.header.has(h)),
    sel_dibandingkan,
    sel_cocok,
    akurasi: sel_dibandingkan ? sel_cocok / sel_dibandingkan : 0,
  };
};

/** Perbandingan posisi sel demi sel (untuk uji: dua jalur laporan atau dua cetakan). */
export const bedaPosisi = (a: Lembar, b: Lembar, tol = 1e-9, batas = 20): string[] => {
  const beda: string[] = [];
  const nb = Math.max(a.jumlahBaris, b.jumlahBaris);
  const nk = Math.max(a.jumlahKolom, b.jumlahKolom);
  for (let r = 1; r <= nb && beda.length < batas; r++)
    for (let c = 1; c <= nk && beda.length < batas; c++) {
      const x = a.sel(r, c);
      const y = b.sel(r, c);
      if (!samaNilai(x, y, tol)) beda.push(`${a.nama}!R${r}C${c}: ${tampil(x)} vs ${tampil(y)}`);
      else if (a.rumus(r, c) !== b.rumus(r, c)) beda.push(`${a.nama}!R${r}C${c}: rumus ${a.rumus(r, c)} vs ${b.rumus(r, c)}`);
    }
  return beda;
};
