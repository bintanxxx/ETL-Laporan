import { describe, expect, test } from "bun:test";
import { muatReferensi, normalisasiWilayah } from "../src/wilayah.ts";

const ref = muatReferensi("config/referensi/wilayah.csv");
const n = (p: string | null, k: string | null) => normalisasiWilayah(ref, p, k, 0.85);

describe("referensi wilayah", () => {
  test("38 provinsi dan 514 kab/kota, setiap kab/kota punya induk", () => {
    expect(ref.provinsi.length).toBe(38);
    expect(ref.kabKota.length).toBe(514);
    for (const k of ref.kabKota) expect(ref.perKode.get(k.kode_induk ?? "")?.tingkat).toBe("provinsi");
  });
});

describe("normalisasi", () => {
  test("nama persis: cocok", () => {
    const r = n("Sumatera Utara", "Kota Medan");
    expect([r.status_provinsi, r.status_kab_kota]).toEqual(["cocok", "cocok"]);
    expect(r.kode_kab_kota).toBe("12.71");
  });
  test("huruf besar dan singkatan dinormalisasi tanpa mengubah teks sumber", () => {
    const r = n("PROPINSI SUMATERA UTARA", "KAB DELI SERDANG");
    expect(r.kode_provinsi).toBe("12");
    expect(r.kab_kota_baku).toBe("Kabupaten Deli Serdang");
    expect(r.status_kab_kota).toBe("dinormalisasi");
    expect(n("DKI Jakarta", "Kota Jakarta Selatan").kode_kab_kota).toBe("31.74");
    expect(n("DI Yogyakarta", "Kab Sleman").kode_kab_kota).toBe("34.04");
  });
  test("tanpa awalan: tunggal dikenali, ganda dianggap ambigu (tidak ditebak)", () => {
    expect(n("Sumatera Utara", "MEDAN").kode_kab_kota).toBe("12.71");
    const r = n("Jawa Barat", "BANDUNG");
    expect(r.status_kab_kota).toBe("ambigu");
    expect(r.kode_kab_kota).toBeNull();
  });
  test("salah ketik kecil dinormalisasi, teks asing tidak dikenal", () => {
    expect(n("Sumatra Utara", null).kode_provinsi).toBe("12");
    const r = n("Ritel B", "xyz");
    expect(r.status_provinsi).toBe("tidak_dikenal");
    expect(r.status_kab_kota).toBe("tidak_dikenal");
  });
  test("kab/kota di provinsi lain ditandai tidak konsisten", () => {
    const r = n("Jawa Timur", "Kota Medan");
    expect(r.tidak_konsisten).toBe(true);
  });
  test("kosong tetap kosong", () => {
    const r = n(null, null);
    expect([r.status_provinsi, r.status_kab_kota]).toEqual(["kosong", "kosong"]);
  });
});
