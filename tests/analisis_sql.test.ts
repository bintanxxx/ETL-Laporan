import { describe, expect, test } from "bun:test";
import { susunQuery } from "../src/db/analisis_sql.ts";
import { muatKatalog } from "../src/konfigurasi.ts";

const kat = muatKatalog();

describe("pembangun query katalog", () => {
  test("hanya potongan daftar putih di teks; nilai filter jadi parameter", () => {
    const q = susunQuery(
      kat,
      { ukuran: ["jumlah_unit", "rata_growth"], kelompok: "provinsi", filter: { ritel: "Ritel A' OR 1=1 --" } },
      202608,
    );
    expect(q.teks).not.toContain("OR 1=1");
    expect(q.nilai).toEqual([202608, "Ritel A' OR 1=1 --"]);
    expect(q.teks).toContain("$2");
  });
  test("kunci di luar katalog ditolak", () => {
    expect(() => susunQuery(kat, { ukuran: ["jumlah_unit"], kelompok: "id_atm; DROP", filter: {} }, 1)).toThrow();
    expect(() => susunQuery(kat, { ukuran: ["sum(x)"], kelompok: "ritel", filter: {} }, 1)).toThrow();
    expect(() => susunQuery(kat, { ukuran: ["jumlah_unit"], kelompok: "ritel", filter: { cabang: "x" } }, 1)).toThrow();
    expect(() => susunQuery(kat, { ukuran: [], kelompok: "ritel", filter: {} }, 1)).toThrow();
  });
  test("kunci yang ada di kode tapi dihapus dari katalog juga ditolak", () => {
    const sempit = { ...kat, kelompok: { ritel: "Ritel" } };
    expect(() => susunQuery(sempit, { ukuran: ["jumlah_unit"], kelompok: "provinsi", filter: {} }, 1)).toThrow();
  });
});
