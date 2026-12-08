import { describe, expect, test } from "bun:test";
import { growth, hariKerja, labelKuadran, muatParams, rataPerHari, selisih, usiaBulan } from "../src/rules.ts";

const p = muatParams();
const d = (t: number, b: number, h: number): Date => new Date(Date.UTC(t, b - 1, h));

describe("kuadran (batas dari params.yaml)", () => {
  test("batas bawah inklusif, atas eksklusif", () => {
    for (const k of p.kuadran) {
      if (k.min !== null) expect(labelKuadran(p.kuadran, k.min)).toBe(k.label);
      if (k.max !== null) expect(labelKuadran(p.kuadran, k.max)).not.toBe(k.label);
    }
  });
  test("nol masuk kuadran terendah, null tetap null", () => {
    expect(labelKuadran(p.kuadran, 0)).toBe(p.kuadran[0]?.label ?? "");
    expect(labelKuadran(p.kuadran, null)).toBeNull();
  });
});

describe("hari kerja dan rata-rata", () => {
  test("aktif sebelum bulan: penuh; aktif di bulan: sejak tanggal aktivasi; setelahnya: 0", () => {
    expect(hariKerja(2026, 8, d(2020, 1, 5))).toBe(31);
    expect(hariKerja(2026, 8, d(2026, 8, 10))).toBe(22);
    expect(hariKerja(2026, 8, d(2026, 9, 1))).toBe(0);
    expect(hariKerja(2026, 2, null)).toBe(28);
  });
  test("hari kerja nol menghasilkan null, bukan pembagian nol", () => {
    expect(rataPerHari(100, 0)).toBeNull();
    expect(rataPerHari(310, 31)).toBe(10);
  });
});

describe("selisih, growth, usia", () => {
  test("growth unit baru null", () => {
    expect(growth(10, null)).toBeNull();
    expect(growth(10, 0)).toBeNull();
    expect(growth(12, 10)).toBeCloseTo(0.2);
    expect(selisih(12, null)).toBe(12);
  });
  test("usia seperti DATEDIF M", () => {
    expect(usiaBulan(d(2025, 8, 31), d(2026, 8, 31))).toBe(12);
    expect(usiaBulan(d(2025, 9, 1), d(2026, 8, 31))).toBe(11);
    expect(usiaBulan(null, d(2026, 8, 31))).toBeNull();
  });
});
