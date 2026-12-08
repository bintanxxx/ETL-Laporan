import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { parse } from "yaml";
import { kuadranBerlaku, muatKatalog, muatParams, muatProfil, SkemaParams, SkemaProfil } from "../src/konfigurasi.ts";

const params = muatParams();
const mentah = (): Record<string, unknown> => structuredClone(params) as unknown as Record<string, unknown>;

describe("params.yaml", () => {
  test("berkas di repo sah", () => {
    expect(params.kuadran.length).toBeGreaterThan(0);
    expect(params.laporan.mode).toBe("rumus");
  });
  test("kuadran yang tidak bersambung ditolak", () => {
    const p = mentah();
    p.kuadran = [
      { label: "A", min: null, max: 10 },
      { label: "B", min: 12, max: null },
    ];
    const r = SkemaParams.safeParse(p);
    expect(r.success).toBe(false);
  });
  test("kuadran dengan min >= max ditolak", () => {
    const p = mentah();
    p.kuadran = [
      { label: "A", min: null, max: 10 },
      { label: "B", min: 10, max: 5 },
      { label: "C", min: 5, max: null },
    ];
    expect(SkemaParams.safeParse(p).success).toBe(false);
  });
  test("metode hari kerja tak dikenal ditolak", () => {
    const p = mentah();
    p.hari_kerja = { metode: "tebak" };
    expect(SkemaParams.safeParse(p).success).toBe(false);
  });
  test("sheet khusus ritel harus kode ritel yang ada", () => {
    const p = mentah();
    p.laporan = { mode: "rumus", sheet_per_ritel: true, sheet_khusus_ritel: "ZZ" };
    expect(SkemaParams.safeParse(p).success).toBe(false);
  });
  test("versi ambang dipilih menurut tanggal acuan", () => {
    const p = SkemaParams.parse({
      ...mentah(),
      kuadran_versi_lain: [
        {
          berlaku_mulai: "2027-01-01",
          kuadran: [
            { label: "Bronze", min: null, max: 30 },
            { label: "Platinum", min: 30, max: null },
          ],
        },
      ],
    });
    expect(kuadranBerlaku(p, "2026-12-31")).toEqual(params.kuadran);
    expect(kuadranBerlaku(p, "2027-01-31").length).toBe(2);
    expect(() => kuadranBerlaku(p, "2000-01-31")).toThrow();
  });
});

describe("profil sumber", () => {
  test("semua profil di config/profiles sah", () => {
    for (const f of readdirSync("config/profiles")) expect(muatProfil(`config/profiles/${f}`).id).toBe(f.replace(".yaml", ""));
  });
  test("kolom relatif ke kolom yang tidak ada ditolak", () => {
    const p = parse(`
id: x
versi: 1
sheet: { nama: [A] }
header: { baris: 1, cari_sampai: 3 }
data_offset: 1
kolom:
  - { nama: a, relatif: { kolom: tidak_ada, geser: 1 }, tipe: angka }
toleransi: { otomatis: 0.9, konfirmasi: 0.6 }
`);
    expect(SkemaProfil.safeParse(p).success).toBe(false);
  });
  test("regex tidak sah dan toleransi terbalik ditolak", () => {
    const dasar = {
      id: "x",
      versi: 1,
      sheet: { nama: ["A"] },
      header: { baris: 1, cari_sampai: 3 },
      data_offset: 1,
      kolom: [{ nama: "a", alias: ["A"], tipe: "teks" }],
      toleransi: { otomatis: 0.9, konfirmasi: 0.6 },
    };
    expect(SkemaProfil.safeParse(dasar).success).toBe(true);
    expect(SkemaProfil.safeParse({ ...dasar, abaikan_pola: ["(("] }).success).toBe(false);
    expect(SkemaProfil.safeParse({ ...dasar, toleransi: { otomatis: 0.5, konfirmasi: 0.6 } }).success).toBe(false);
    expect(SkemaProfil.safeParse({ ...dasar, sheet: { nama: [] } }).success).toBe(false);
  });
});

describe("katalog analisis", () => {
  test("berkas di repo sah", () => {
    const k = muatKatalog();
    expect(Object.keys(k.ukuran).length).toBeGreaterThan(0);
  });
});
