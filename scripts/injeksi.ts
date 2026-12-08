/**
 * Injektor kesalahan: menyalin berkas dummy lalu mengubah titik tertentu menurut daftar mutasi eksplisit
 * (deterministik, tanpa acak). Tiap mutasi dicatat di manifest ground truth untuk menghitung recall.
 *
 * Pemakaian: bun run injeksi [--dari data/contoh] [--ke data/injeksi] [--periode 2026-08]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import ExcelJS from "exceljs";
import type { Mutasi } from "../src/evaluasi.ts";
import { berkasDefault } from "../src/sumber.ts";

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const dari = arg("dari", "data/contoh");
const ke = arg("ke", "data/injeksi");
const [tahun, bulan] = arg("periode", "2026-08").split("-").map(Number) as [number, number];
const BULAN_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const src = berkasDefault(dari, tahun, bulan);
const dst = berkasDefault(ke, tahun, bulan);
mkdirSync(ke, { recursive: true });

const buka = async (f: string): Promise<ExcelJS.Workbook> => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(f);
  return wb;
};
const sheet = (wb: ExcelJS.Workbook, pred: (n: string) => boolean): ExcelJS.Worksheet => {
  const ws = wb.worksheets.find((w) => pred(w.name));
  if (!ws) throw new Error("Sheet sasaran mutasi tidak ditemukan");
  return ws;
};

const manifest: Mutasi[] = [];
const catat = (m: Mutasi): void => {
  manifest.push(m);
};

// ---------- berkas transaksi ----------
const trx = await buka(src.transaksi);
const ao = sheet(trx, (n) => n.startsWith(`Data AO ${BULAN_EN[bulan - 1]}`));
const kolTotal = (ao.getRow(1).values as ExcelJS.CellValue[]).indexOf("Total");
const fT = basename(dst.transaksi);
ao.getCell(5, kolTotal).value = null;
catat({
  id: "M01",
  kategori: "anomali",
  berkas: fT,
  sheet: ao.name,
  baris: 5,
  jenis: "identitas_kosong",
  cocok_jenis: ["identitas_kosong"],
  kolom: null,
  keterangan: "Nama ATM dikosongkan",
});
ao.getCell(8, kolTotal + 1).value = "abc";
catat({
  id: "M02",
  kategori: "anomali",
  berkas: fT,
  sheet: ao.name,
  baris: 8,
  jenis: "total_bukan_angka",
  cocok_jenis: ["total_bukan_angka"],
  kolom: null,
  keterangan: "Total transaksi diisi teks",
});
ao.getCell(12, kolTotal).value = ao.getCell(11, kolTotal).value;
catat({
  id: "M03",
  kategori: "anomali",
  berkas: fT,
  sheet: ao.name,
  baris: 12,
  jenis: "duplikat",
  cocok_jenis: ["duplikat"],
  kolom: null,
  keterangan: "Nama ATM baris 11 disalin ke baris 12",
});
ao.getCell(1, kolTotal).value = "Totals";
catat({
  id: "M04",
  kategori: "drift",
  berkas: fT,
  sheet: ao.name,
  baris: null,
  jenis: "kolom_berganti_nama",
  cocok_jenis: ["kolom_berganti_nama", "perlu_konfirmasi"],
  kolom: "nama_atm",
  keterangan: 'Header "Total" menjadi "Totals"',
});
const ol = sheet(trx, (n) => n === "olahan ulang");
ol.getCell(20, 4).value = "31/02/2026";
catat({
  id: "M05",
  kategori: "anomali",
  berkas: fT,
  sheet: ol.name,
  baris: 20,
  jenis: "tanggal_tidak_valid",
  cocok_jenis: ["tanggal_tidak_valid"],
  kolom: null,
  keterangan: "Tanggal mulai operasi 31/02",
});
await trx.xlsx.writeFile(dst.transaksi);

// ---------- laporan bulan lalu ----------
const lp = await buka(src.laporanLalu);
const all = sheet(lp, (n) => n === "ALL");
const fL = basename(dst.laporanLalu);
all.getCell(10, 11).value = "Ritel B";
catat({
  id: "M06",
  kategori: "anomali",
  berkas: fL,
  sheet: "ALL",
  baris: 10,
  jenis: "ritel_di_provinsi",
  cocok_jenis: ["ritel_di_provinsi"],
  kolom: null,
  keterangan: "Nama ritel di kolom PROPINSI",
});
all.getCell(15, 3).value = all.getCell(14, 3).value;
catat({
  id: "M07",
  kategori: "anomali",
  berkas: fL,
  sheet: "ALL",
  baris: 15,
  jenis: "duplikat",
  cocok_jenis: ["duplikat"],
  kolom: null,
  keterangan: "ID baris 14 disalin ke baris 15",
});
all.getCell(1, 9).value = "TGL AKTIF";
catat({
  id: "M08",
  kategori: "drift",
  berkas: fL,
  sheet: "ALL",
  baris: null,
  jenis: "kolom_berganti_nama",
  cocok_jenis: ["kolom_berganti_nama", "perlu_konfirmasi"],
  kolom: "tgl_aktivasi",
  keterangan: 'Header "TGL AKTIVASI" menjadi "TGL AKTIF"',
});
const kolBaru = all.columnCount + 1;
all.getCell(1, kolBaru).value = "CATATAN";
all.getCell(3, kolBaru).value = "cek ulang lokasi";
catat({
  id: "M09",
  kategori: "drift",
  berkas: fL,
  sheet: "ALL",
  baris: null,
  jenis: "kolom_baru",
  cocok_jenis: ["kolom_baru"],
  kolom: "CATATAN",
  keterangan: "Kolom baru CATATAN di akhir",
});
await lp.xlsx.writeFile(dst.laporanLalu);

// ---------- master ATM ----------
const ms = await buka(src.master);
const dm = sheet(ms, (n) => n.startsWith("Daftar ATM"));
dm.name = "Daftar ATM Aktif dan Out";
catat({
  id: "M10",
  kategori: "drift",
  berkas: basename(dst.master),
  sheet: dm.name,
  baris: null,
  jenis: "sheet_berganti_nama",
  cocok_jenis: ["sheet_berganti_nama", "perlu_konfirmasi"],
  kolom: null,
  keterangan: "Sheet master berganti nama",
});
dm.spliceRows(2, 0, [], []);
catat({
  id: "M11",
  kategori: "drift",
  berkas: basename(dst.master),
  sheet: dm.name,
  baris: null,
  jenis: "header_pindah",
  cocok_jenis: ["header_pindah"],
  kolom: null,
  keterangan: "Dua baris disisipkan di atas header (baris 5 -> 7)",
});
await ms.xlsx.writeFile(dst.master);

writeFileSync(join(ke, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${manifest.length} mutasi ditulis ke ${ke}/ (manifest.json)`);
