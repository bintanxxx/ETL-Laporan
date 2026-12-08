import { describe, expect, test } from "bun:test";
import {
  growth,
  hariKerja,
  kelompokUsia,
  labelKuadran,
  muatParams,
  rataPerHari,
  rataRata,
  rumusKuadran,
  selisih,
  statusUnit,
  tanggalAcuan,
  usiaBulan,
} from "../src/rules.ts";

const p = muatParams();
const d = (t: number, b: number, h: number): Date => new Date(Date.UTC(t, b - 1, h));

describe("kuadran (batas dari params.yaml)", () => {
  test("batas bawah inklusif, atas eksklusif", () => {
    for (const k of p.kuadran) {
      if (k.min !== null) expect(labelKuadran(p.kuadran, k.min)).toBe(k.label);
      if (k.max !== null) expect(labelKuadran(p.kuadran, k.max)).not.toBe(k.label);
      if (k.max !== null) expect(labelKuadran(p.kuadran, k.max - 1e-9)).toBe(k.label);
    }
  });
  test("nol masuk kuadran terendah, null dan NaN tetap null", () => {
    expect(labelKuadran(p.kuadran, 0)).toBe(p.kuadran[0]?.label ?? "");
    expect(labelKuadran(p.kuadran, null)).toBeNull();
    expect(labelKuadran(p.kuadran, Number.NaN)).toBeNull();
  });
  test("nilai sangat besar masuk kuadran tertinggi", () => {
    expect(labelKuadran(p.kuadran, 1e9)).toBe(p.kuadran[p.kuadran.length - 1]?.label ?? "");
  });
  test("rumus IFS disusun dari params, bukan angka di kode", () => {
    const r = rumusKuadran(p.kuadran, "X3");
    expect(r.startsWith("_xlfn.IFS(")).toBe(true);
    for (const k of p.kuadran) expect(r).toContain(`"${k.label}"`);
    for (const k of p.kuadran) if (k.max !== null) expect(r).toContain(`X3<${k.max}`);
  });
});

describe("hari kerja dan rata-rata", () => {
  test("aktif sebelum bulan: penuh; aktif di bulan: sejak tanggal aktivasi; setelahnya: 0", () => {
    expect(hariKerja(2026, 8, d(2020, 1, 5))).toBe(31);
    expect(hariKerja(2026, 8, d(2026, 8, 10))).toBe(22);
    expect(hariKerja(2026, 8, d(2026, 8, 1))).toBe(31);
    expect(hariKerja(2026, 8, d(2026, 8, 31))).toBe(1);
    expect(hariKerja(2026, 8, d(2026, 9, 1))).toBe(0);
    expect(hariKerja(2026, 2, null)).toBe(28);
    expect(hariKerja(2024, 2, null)).toBe(29);
  });
  test("hari kerja nol menghasilkan null, bukan pembagian nol", () => {
    expect(rataPerHari(100, 0)).toBeNull();
    expect(rataPerHari(null, 31)).toBeNull();
    expect(rataPerHari(310, 31)).toBe(10);
    expect(rataPerHari(0, 31)).toBe(0);
  });
  test("rata-rata mengabaikan null seperti AVERAGE Excel", () => {
    expect(rataRata([1, null, 3])).toBe(2);
    expect(rataRata([null, null])).toBeNull();
    expect(rataRata([])).toBeNull();
  });
});

describe("selisih, growth, status", () => {
  test("growth unit baru null; selisih menganggap kosong = 0 seperti Excel", () => {
    expect(growth(10, null)).toBeNull();
    expect(growth(10, 0)).toBeNull();
    expect(growth(null, 10)).toBeNull();
    expect(growth(12, 10)).toBeCloseTo(0.2);
    expect(growth(0, 10)).toBe(-1);
    expect(selisih(12, null)).toBe(12);
    expect(selisih(null, 3)).toBeNull();
    expect(selisih(5, 8)).toBe(-3);
  });
  test("status unit: MATI bila total 0, BARU bila tanpa bulan lalu, selain itu AKTIF", () => {
    expect(statusUnit(0, 10)).toBe("MATI");
    expect(statusUnit(0, null)).toBe("MATI");
    expect(statusUnit(50, null)).toBe("BARU");
    expect(statusUnit(50, 0)).toBe("AKTIF");
    expect(statusUnit(50, 3.2)).toBe("AKTIF");
  });
});

describe("usia dan tanggal acuan", () => {
  test("tanggal acuan = akhir bulan laporan (params.usia.acuan)", () => {
    expect(tanggalAcuan(p, 2026, 8).toISOString().slice(0, 10)).toBe("2026-08-31");
    expect(tanggalAcuan(p, 2024, 2).toISOString().slice(0, 10)).toBe("2024-02-29");
  });
  test("usia seperti DATEDIF M", () => {
    expect(usiaBulan(d(2025, 8, 31), d(2026, 8, 31))).toBe(12);
    expect(usiaBulan(d(2025, 9, 1), d(2026, 8, 31))).toBe(11);
    expect(usiaBulan(d(2026, 1, 31), d(2026, 2, 28))).toBe(0);
    expect(usiaBulan(d(2026, 8, 31), d(2026, 8, 31))).toBe(0);
    expect(usiaBulan(d(2026, 9, 1), d(2026, 8, 31))).toBeNull();
    expect(usiaBulan(null, d(2026, 8, 31))).toBeNull();
  });
  test("kelompok usia: batas atas eksklusif", () => {
    const k = p.kelompok_usia;
    expect(kelompokUsia(k, 0)).toBe(k[0]?.label ?? "");
    for (let i = 0; i < k.length - 1; i++) {
      const max = k[i]?.max as number;
      expect(kelompokUsia(k, max - 1)).toBe(k[i]?.label ?? "");
      expect(kelompokUsia(k, max)).toBe(k[i + 1]?.label ?? "");
    }
    expect(kelompokUsia(k, null)).toBeNull();
  });
});
