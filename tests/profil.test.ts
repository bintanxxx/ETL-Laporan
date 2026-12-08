import { describe, expect, test } from "bun:test";
import type { Nilai } from "../src/excel.ts";
import { SkemaProfil } from "../src/konfigurasi.ts";
import { bacaDenganProfil, type Konfirmasi, sheetRelevan } from "../src/profil.ts";
import { type BukuKerja, lembarDariLarik } from "../src/workbook.ts";

const profil = SkemaProfil.parse({
  id: "uji",
  versi: 1,
  sheet: { nama: ["Daftar Unit"] },
  header: { baris: 2, cari_sampai: 6 },
  data_offset: 1,
  kolom: [
    { nama: "id_atm", alias: ["ID ATM"], posisi: 1, tipe: "angka", wajib: true },
    { nama: "nama_lokasi", alias: ["NAMA LOKASI"], posisi: 2, tipe: "teks" },
    { nama: "tgl_aktivasi", alias: ["TGL AKTIVASI"], posisi: 3, tipe: "tanggal" },
    { nama: "total_txn", alias: ["TOTAL TXN"], posisi: 4, tipe: "angka", wajib: true },
  ],
  seri: [{ nama: "avg", pola: "^AVG (JAN|FEB)$" }],
  abaikan_pola: ["^NO$"],
  kunci: ["id_atm"],
  toleransi: { otomatis: 0.85, konfirmasi: 0.6 },
});

const HEADER = ["ID ATM", "NAMA LOKASI", "TGL AKTIVASI", "TOTAL TXN", "AVG JAN", "AVG FEB"];
const DATA: Nilai[][] = [
  [101, "Lokasi A", "2025-01-01", 300, 10, 11],
  [102, "Lokasi B", null, 310, 9, 12],
];
const buku = (lembar: Record<string, Nilai[][]>): BukuKerja => ({
  berkas: "uji.xlsx",
  namaLembar: Object.keys(lembar),
  lembar: new Map(Object.entries(lembar).map(([n, b]) => [n, lembarDariLarik(n, b)])),
  mode: "biasa",
});
const standar = (): Nilai[][] => [["judul"], HEADER, ...DATA];
const jenis = (r: ReturnType<typeof bacaDenganProfil>): string[] => r.drift.map((d) => d.jenis).sort();

describe("pembacaan lewat profil", () => {
  test("format sesuai profil: tanpa drift, seri terbaca", () => {
    const r = bacaDenganProfil(buku({ "Daftar Unit": standar() }), profil);
    expect(r.fatal).toBeNull();
    expect(r.drift).toEqual([]);
    expect(r.baris.length).toBe(2);
    expect(r.baris[0]?.nilai).toMatchObject({ id_atm: 101, total_txn: 300, "avg:JAN": 10, "avg:FEB": 11 });
    expect(r.baris[0]?.baris).toBe(3);
  });
  test("header pindah dua baris ke bawah", () => {
    const r = bacaDenganProfil(buku({ "Daftar Unit": [["judul"], [], [], HEADER, ...DATA] }), profil);
    expect(jenis(r)).toEqual(["header_pindah"]);
    expect(r.barisHeader).toBe(4);
    expect(r.baris.length).toBe(2);
  });
  test("kolom pindah posisi tetap terpetakan lewat alias", () => {
    const h = ["NAMA LOKASI", "ID ATM", "TGL AKTIVASI", "TOTAL TXN", "AVG JAN", "AVG FEB"];
    const d = DATA.map((r) => [r[1], r[0], ...r.slice(2)]) as Nilai[][];
    const r = bacaDenganProfil(buku({ "Daftar Unit": [["judul"], h, ...d] }), profil);
    expect(jenis(r)).toEqual(["kolom_pindah", "kolom_pindah"]);
    expect(r.baris[0]?.nilai.id_atm).toBe(101);
  });
  test("kolom berganti nama mirip: dipetakan otomatis dan dicatat", () => {
    const h = [...HEADER];
    h[3] = "TOTAL TXN.";
    h[1] = "NAMA_LOKASI";
    const r = bacaDenganProfil(buku({ "Daftar Unit": [["judul"], h, ...DATA] }), profil);
    expect(r.drift.every((d) => d.jenis === "kolom_berganti_nama")).toBe(true);
    expect(r.baris[0]?.nilai.total_txn).toBe(300);
  });
  test("kolom berganti nama kurang mirip: perlu konfirmasi, tidak dipetakan", () => {
    const h = [...HEADER];
    h[2] = "TGL AKTIF";
    const r = bacaDenganProfil(buku({ "Daftar Unit": [["judul"], h, ...DATA] }), profil);
    const d = r.drift.find((x) => x.jenis === "perlu_konfirmasi");
    expect(d?.kolom).toBe("tgl_aktivasi");
    expect(d?.kandidat).toBe("TGL AKTIF");
    expect(r.baris[0]?.nilai.tgl_aktivasi).toBeUndefined();
  });
  test("konfirmasi manusia: terima -> dipetakan; tolak -> dianggap kolom hilang + baru", () => {
    const h = [...HEADER];
    h[2] = "TGL AKTIF";
    const wb = buku({ "Daftar Unit": [["judul"], h, ...DATA] });
    const terima: Konfirmasi = { kolom: [{ profil: "uji", kolom: "tgl_aktivasi", header: "TGL AKTIF", keputusan: "terima" }], sheet: [] };
    const r1 = bacaDenganProfil(wb, profil, {}, terima);
    expect(jenis(r1)).toEqual(["kolom_berganti_nama"]);
    expect(r1.baris[0]?.nilai.tgl_aktivasi).toBe("2025-01-01");
    const tolak: Konfirmasi = { kolom: [{ ...(terima.kolom[0] as Konfirmasi["kolom"][number]), keputusan: "tolak" }], sheet: [] };
    expect(jenis(bacaDenganProfil(wb, profil, {}, tolak))).toEqual(["kolom_baru", "kolom_hilang"]);
  });
  test("kolom baru disimpan di atribut tambahan", () => {
    const r = bacaDenganProfil(
      buku({ "Daftar Unit": [["judul"], [...HEADER, "CATATAN"], [...(DATA[0] as Nilai[]), "cek"], DATA[1] as Nilai[]] }),
      profil,
    );
    expect(jenis(r)).toEqual(["kolom_baru"]);
    expect(r.baris[0]?.tambahan).toEqual({ CATATAN: "cek" });
  });
  test("kolom wajib hilang: fatal, tidak ada baris yang dimuat", () => {
    const h = HEADER.map((x) => (x === "TOTAL TXN" ? "JUMLAH" : x));
    const r = bacaDenganProfil(buku({ "Daftar Unit": [["judul"], h, ...DATA] }), profil);
    expect(r.fatal).toContain("total_txn");
    expect(r.baris).toEqual([]);
    expect(jenis(r)).toContain("kolom_hilang");
  });
  test("sheet berganti nama mirip: dipakai otomatis; berbeda jauh: sheet hilang", () => {
    const r = bacaDenganProfil(buku({ "Daftar  Unit ": standar() }), profil);
    expect(r.sheet).toBe("Daftar  Unit ");
    const r2 = bacaDenganProfil(buku({ "Daftar Unit-2": standar() }), profil);
    expect(jenis(r2)).toEqual(["sheet_berganti_nama"]);
    const r3 = bacaDenganProfil(buku({ Lain: standar() }), profil);
    expect(r3.fatal).not.toBeNull();
    expect(jenis(r3)).toEqual(["sheet_hilang"]);
  });
  test("pola sheet dengan variabel bulan", () => {
    const p = SkemaProfil.parse({ ...profil, sheet: { pola: "^Data {bulan_en}\\w* \\d+$" } });
    const wb = buku({ "Data July 31": standar(), "Data Aug 31": standar() });
    expect(bacaDenganProfil(wb, p, { bulan_en: "Aug" }).sheet).toBe("Data Aug 31");
    expect(sheetRelevan([p], [{ bulan_en: "Jul" }])("Data July 31")).toBe(true);
    expect(sheetRelevan([p], [{ bulan_en: "Jul" }])("Data Aug 31")).toBe(false);
  });
});
