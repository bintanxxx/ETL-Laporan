import { describe, expect, test } from "bun:test";
import type { Nilai } from "../src/excel.ts";
import { SkemaProfil } from "../src/konfigurasi.ts";
import type { BarisStaging } from "../src/profil.ts";
import { validasi } from "../src/validasi.ts";

const profil = SkemaProfil.parse({
  id: "uji",
  versi: 1,
  sheet: { nama: ["S"] },
  header: { baris: 1, cari_sampai: 1 },
  data_offset: 1,
  kolom: [
    { nama: "id_atm", alias: ["ID"], tipe: "angka", wajib: true },
    { nama: "nama_atm", alias: ["NAMA"], tipe: "teks", wajib: true },
    { nama: "tgl_aktivasi", alias: ["TGL"], tipe: "tanggal" },
    { nama: "hari_kerja", alias: ["HK"], tipe: "angka" },
    { nama: "total_txn", alias: ["TOTAL"], tipe: "angka", wajib: true },
  ],
  kunci: ["id_atm", "nama_atm"],
  toleransi: { otomatis: 0.85, konfirmasi: 0.6 },
});
const b = (baris: number, nilai: Record<string, Nilai>): BarisStaging => ({ berkas: "f", sheet: "S", baris, nilai, tambahan: {} });
const dasar = { id_atm: 1, nama_atm: "ATM A", tgl_aktivasi: "01/02/2025", hari_kerja: 31, total_txn: 100 };

describe("validasi", () => {
  test("baris sah lolos dengan tipe terkonversi", () => {
    const r = validasi(profil, [b(2, dasar)]);
    expect(r.anomali).toEqual([]);
    expect(r.valid[0]?.v.tgl_aktivasi).toEqual(new Date(Date.UTC(2025, 1, 1)));
  });
  const kasus: [string, Record<string, Nilai>, string, boolean][] = [
    ["ID kosong", { ...dasar, id_atm: null }, "identitas_kosong", true],
    ["ID teks", { ...dasar, id_atm: "x1" }, "id_bukan_angka", true],
    ["ID pecahan", { ...dasar, id_atm: 1.5 }, "nilai_tidak_wajar", true],
    ["nama kosong", { ...dasar, nama_atm: null }, "identitas_kosong", true],
    ["total teks", { ...dasar, total_txn: "abc" }, "total_bukan_angka", true],
    ["total negatif", { ...dasar, total_txn: -5 }, "nilai_tidak_wajar", true],
    ["tanggal 31/02", { ...dasar, tgl_aktivasi: "31/02/2026" }, "tanggal_tidak_valid", false],
    ["hari kerja 40", { ...dasar, hari_kerja: 40 }, "nilai_tidak_wajar", false],
  ];
  for (const [nama, nilai, j, tolak] of kasus)
    test(`${nama} -> ${j}${tolak ? ", baris ditolak" : ", nilai dikosongkan"}`, () => {
      const r = validasi(profil, [b(5, nilai)]);
      expect(r.anomali.map((a) => a.jenis)).toEqual([j]);
      expect(r.anomali[0]?.baris).toBe(5);
      expect(r.valid.length).toBe(tolak ? 0 : 1);
      expect(r.ditolak).toBe(tolak ? 1 : 0);
    });
  test("duplikat kunci (ID atau nama, beda huruf/spasi) ditolak; baris pertama dipakai", () => {
    const r = validasi(profil, [b(2, dasar), b(3, { ...dasar, nama_atm: "ATM B" }), b(4, { ...dasar, id_atm: 2, nama_atm: " atm  a" })]);
    expect(r.anomali.map((a) => [a.jenis, a.baris])).toEqual([
      ["duplikat", 3],
      ["duplikat", 4],
    ]);
    expect(r.valid.map((x) => x.asal.baris)).toEqual([2]);
  });
  test("baris yang ditolak tidak mengunci nilai kunci", () => {
    const r = validasi(profil, [b(2, { ...dasar, total_txn: "x" }), b(3, dasar)]);
    expect(r.valid.map((x) => x.asal.baris)).toEqual([3]);
  });
});
