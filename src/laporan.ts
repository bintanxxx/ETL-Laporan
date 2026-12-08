/**
 * Penulis laporan Excel bulanan (S4-01 s.d. S4-04).
 *
 * Masukan netral (DataLaporan) yang bisa berasal dari dua jalur:
 *   - dataDariHasil(): hasil pipeline di memori (aturan di src/rules.ts)
 *   - dataDariDb():    view SQL di database (src/db/baca.ts)
 * Kedua jalur diuji menghasilkan isi workbook yang sama (tests/laporan.test.ts).
 *
 * Sheet:
 *   ALL               struktur mengikuti laporan jadi (header baris 1, data baris 3)
 *   <kode ritel>      sama dengan ALL, per ritel (params.laporan.sheet_per_ritel)
 *   KHUSUS <kode>     unit ritel yang punya master ATM + status master (params.laporan.sheet_khusus_ritel)
 *   REKAP PROVINSI / REKAP KAB-KOTA / REKAP RITEL   jumlah unit, rata-rata, total, growth, sebaran kuadran
 *   AUDIT ANOMALI / AUDIT DRIFT / AUDIT KUALITAS
 * Mode (K8, params.laporan.mode): "rumus" = rumus hidup + nilai cache; "nilai" = angka saja.
 * Metadata workbook tetap (tanggal acuan), tanpa run_id, agar dua cetakan identik (reproduksibilitas).
 */
import ExcelJS from "exceljs";
import type { Kuadran, Params } from "./konfigurasi.ts";
import { BULAN_ID, type Fakta, type HasilRun, type MetrikKualitas } from "./pipeline.ts";
import type { Drift } from "./profil.ts";
import { rataRata, rumusKuadran } from "./rules.ts";
import { urutBaris } from "./urutan.ts";
import type { Anomali } from "./validasi.ts";

export type BarisLaporan = Pick<
  Fakta,
  | "id_atm"
  | "ritel_kode"
  | "ritel"
  | "kode_toko"
  | "nama_lokasi"
  | "cabang"
  | "tgl_aktivasi"
  | "usia"
  | "provinsi"
  | "kab_kota"
  | "provinsi_baku"
  | "kab_kota_baku"
  | "hari_kerja"
  | "total_txn"
  | "avg"
  | "avg_ytd"
  | "q_ytd"
  | "q"
  | "avg_lalu"
  | "avg_kini"
  | "q_kini"
  | "selisih"
  | "growth"
  | "status"
  | "status_master"
>;

export type BarisRekap = {
  kelompok: string;
  /** Provinsi (untuk rekap kab/kota). */
  induk: string | null;
  jumlah_unit: number;
  total_txn: number;
  rata_per_hari: number | null;
  rata_growth: number | null;
  sebaran: Record<string, number>;
};
export type JenisRekap = "provinsi" | "kab_kota" | "ritel";

export type DataLaporan = {
  tahun: number;
  bulan: number;
  tanggal_acuan: Date;
  params: Params;
  kuadran: Kuadran[];
  baris: BarisLaporan[];
  rekap: Record<JenisRekap, BarisRekap[]>;
  anomali: Anomali[];
  drift: Drift[];
  metrik: MetrikKualitas[];
};

/** Urutan baris laporan: kode ritel (kosong di akhir), lalu ID. Dipakai kedua jalur. */
export { urutBaris } from "./urutan.ts";
export const urutRekap = (a: BarisRekap, b: BarisRekap): number =>
  a.kelompok.localeCompare(b.kelompok) || (a.induk ?? "").localeCompare(b.induk ?? "");

export const KOSONG = "(kosong)";
const kunciRekap: Record<JenisRekap, (f: BarisLaporan) => [string, string | null]> = {
  provinsi: (f) => [f.provinsi_baku ?? f.provinsi ?? KOSONG, null],
  kab_kota: (f) => [f.kab_kota_baku ?? f.kab_kota ?? KOSONG, f.provinsi_baku ?? f.provinsi ?? KOSONG],
  ritel: (f) => [f.ritel ?? KOSONG, null],
};

/** Rekap di memori (pasangan view SQL dwh.v_rekap_*). */
export const rekapMemori = (baris: BarisLaporan[], jenis: JenisRekap, kuadran: Kuadran[]): BarisRekap[] => {
  const grup = new Map<string, { k: [string, string | null]; xs: BarisLaporan[] }>();
  for (const f of baris) {
    const k = kunciRekap[jenis](f);
    const kk = JSON.stringify(k);
    const g = grup.get(kk) ?? { k, xs: [] };
    g.xs.push(f);
    grup.set(kk, g);
  }
  return [...grup.values()]
    .map(({ k, xs }) => ({
      kelompok: k[0],
      induk: k[1],
      jumlah_unit: xs.length,
      total_txn: xs.reduce((s, f) => s + f.total_txn, 0),
      rata_per_hari: rataRata(xs.map((f) => f.avg_kini)),
      rata_growth: rataRata(xs.map((f) => f.growth)),
      sebaran: Object.fromEntries(kuadran.map((q) => [q.label, xs.filter((f) => f.q_kini === q.label).length])),
    }))
    .sort(urutRekap);
};

export const dataDariHasil = (h: HasilRun): DataLaporan => {
  const baris = [...h.fakta].sort(urutBaris);
  return {
    tahun: h.masukan.tahun,
    bulan: h.masukan.bulan,
    tanggal_acuan: h.tanggal_acuan,
    params: h.params,
    kuadran: h.kuadran,
    baris,
    rekap: {
      provinsi: rekapMemori(baris, "provinsi", h.kuadran),
      kab_kota: rekapMemori(baris, "kab_kota", h.kuadran),
      ritel: rekapMemori(baris, "ritel", h.kuadran),
    },
    anomali: h.anomali,
    drift: h.drift,
    metrik: h.metrik,
  };
};

const tebal = (ws: ExcelJS.Worksheet, baris = 1): void => {
  ws.getRow(baris).font = { bold: true };
};

/** Header sheet ALL untuk bulan laporan (dipakai juga rekonsiliasi). */
export const headerAll = (bulan: number): string[] => {
  const bln = BULAN_ID.slice(0, bulan);
  const kini = BULAN_ID[bulan - 1] ?? "";
  const lalu = BULAN_ID[(bulan + 10) % 12] ?? "";
  return [
    "No ",
    "STORE",
    "ID",
    `AVG JAN-${kini}`,
    "Q AVG",
    "KODE",
    "NAMA LOKASI",
    "CABANG",
    "TGL AKTIVASI",
    "USIA",
    "PROPINSI",
    "KAB/KOTA",
    "WORKING DAYS",
    "TOTAL TXN",
    ...bln.map((b) => `AVG ${b}`),
    `${kini} VS ${lalu}`,
    "% GROWTH",
    ...bln.map((b) => `Q ${b}`),
  ];
};

/** Sheet unit (ALL atau per ritel). */
const tulisSheetUnit = (wb: ExcelJS.Workbook, nama: string, d: DataLaporan, baris: BarisLaporan[]): void => {
  const { bulan, kuadran: kq } = d;
  const rumus = d.params.laporan.mode === "rumus";
  const ws = wb.addWorksheet(nama, { views: [{ state: "frozen", ySplit: 2, xSplit: 3 }] });
  const bln = BULAN_ID.slice(0, bulan);
  const kini = BULAN_ID[bulan - 1] ?? "";
  const lalu = BULAN_ID[(bulan + 10) % 12] ?? "";
  const header = headerAll(bulan);
  header.forEach((t, j) => {
    ws.getCell(1, j + 1).value = t;
  });
  tebal(ws);
  const col = (t: string): number => header.indexOf(t) + 1;
  const huruf = (c: number): string => ws.getColumn(c).letter;
  // Nilai atau rumus + nilai cache. Hasil kosong ditulis kosong (bukan rumus) agar tidak menampilkan 0.
  const isi = (f: string, v: number | string | null): ExcelJS.CellValue => (v === null ? null : rumus ? { formula: f, result: v } : v);
  baris.forEach((f, n) => {
    const r = n + 3;
    const set = (t: string, v: ExcelJS.CellValue): void => {
      ws.getCell(r, col(t)).value = v;
    };
    const fmt = (t: string, numFmt: string): void => {
      ws.getCell(r, col(t)).numFmt = numFmt;
    };
    const sel = (t: string): string => `${huruf(col(t))}${r}`;
    set("No ", n + 1);
    set("STORE", f.ritel_kode);
    set("ID", f.id_atm);
    set("KODE", f.kode_toko);
    set("NAMA LOKASI", f.nama_lokasi);
    set("CABANG", f.cabang);
    set("TGL AKTIVASI", f.tgl_aktivasi);
    fmt("TGL AKTIVASI", "dd/mm/yyyy");
    set("USIA", f.usia);
    set("PROPINSI", f.provinsi);
    set("KAB/KOTA", f.kab_kota);
    set("WORKING DAYS", f.hari_kerja);
    set("TOTAL TXN", f.total_txn);
    bln.forEach((b, i) => {
      const v = f.avg[i] ?? null;
      if (i === bulan - 1) set(`AVG ${b}`, isi(`SUM(${sel("TOTAL TXN")}/${sel("WORKING DAYS")})`, v));
      else set(`AVG ${b}`, v);
      fmt(`AVG ${b}`, "0.00");
      const q = f.q[i] ?? null;
      set(`Q ${b}`, i === bulan - 1 ? isi(rumusKuadran(kq, sel(`AVG ${b}`)), q) : q);
    });
    set(`AVG JAN-${kini}`, isi(`AVERAGE(${sel("AVG JAN")}:${sel(`AVG ${kini}`)})`, f.avg_ytd));
    fmt(`AVG JAN-${kini}`, "0.00");
    set("Q AVG", isi(rumusKuadran(kq, sel(`AVG JAN-${kini}`)), f.q_ytd));
    // Selisih dan growth: rumus hanya bila kolom bulan lalu ada di sheet (bulan >= 2)
    const adaLalu = bulan >= 2;
    set(`${kini} VS ${lalu}`, adaLalu ? isi(`${sel(`AVG ${kini}`)}-${sel(`AVG ${lalu}`)}`, f.selisih) : f.selisih);
    fmt(`${kini} VS ${lalu}`, "0.00");
    if (f.growth !== null)
      set("% GROWTH", adaLalu ? isi(`(${sel(`AVG ${kini}`)}-${sel(`AVG ${lalu}`)})/${sel(`AVG ${lalu}`)}`, f.growth) : f.growth);
    else if (d.params.unit_baru.growth === "div0" && f.avg_kini !== null) set("% GROWTH", { error: "#DIV/0!" } as ExcelJS.CellErrorValue);
    fmt("% GROWTH", "0.00%");
  });
  ws.columns.forEach((c, i) => {
    c.width = i === col("NAMA LOKASI") - 1 ? 32 : 13;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
};

export const tulisLaporan = async (d: DataLaporan): Promise<Buffer> => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "laporan-atm-etl";
  wb.lastModifiedBy = "laporan-atm-etl";
  wb.created = d.tanggal_acuan;
  wb.modified = d.tanggal_acuan;
  if (d.params.laporan.mode === "rumus") wb.calcProperties.fullCalcOnLoad = true;

  tulisSheetUnit(wb, "ALL", d, d.baris);
  if (d.params.laporan.sheet_per_ritel)
    for (const r of d.params.ritel) {
      const xs = d.baris.filter((f) => f.ritel_kode === r.kode);
      if (xs.length) tulisSheetUnit(wb, r.kode, d, xs);
    }
  const khusus = d.params.laporan.sheet_khusus_ritel;
  if (khusus) {
    const s = wb.addWorksheet(`KHUSUS ${khusus}`);
    const kini = BULAN_ID[d.bulan - 1] ?? "";
    s.addRow(["ID", "KODE", "NAMA LOKASI", "CABANG", "STATUS MASTER", "STATUS UNIT", "TOTAL TXN", `AVG ${kini}`, `Q ${kini}`, "% GROWTH"]);
    tebal(s);
    for (const f of d.baris.filter((x) => x.ritel_kode === khusus))
      s.addRow([f.id_atm, f.kode_toko, f.nama_lokasi, f.cabang, f.status_master, f.status, f.total_txn, f.avg_kini, f.q_kini, f.growth]);
    s.getColumn(3).width = 32;
    s.getColumn(8).numFmt = "0.00";
    s.getColumn(10).numFmt = "0.00%";
  }

  // Rekap
  const labelQ = d.kuadran.map((k) => k.label);
  const rekap = (nama: string, jenis: JenisRekap, label: string): void => {
    const s = wb.addWorksheet(nama);
    const induk = jenis === "kab_kota";
    s.addRow([label, ...(induk ? ["Provinsi"] : []), "Jumlah unit", "Rata-rata/hari", "Total TXN", "Rata-rata % growth", ...labelQ]);
    tebal(s);
    for (const b of d.rekap[jenis])
      s.addRow([
        b.kelompok,
        ...(induk ? [b.induk] : []),
        b.jumlah_unit,
        b.rata_per_hari,
        b.total_txn,
        b.rata_growth,
        ...labelQ.map((q) => b.sebaran[q] ?? 0),
      ]);
    s.getColumn(1).width = 32;
    if (induk) s.getColumn(2).width = 28;
    const o = induk ? 1 : 0;
    s.getColumn(3 + o).numFmt = "0.00";
    s.getColumn(5 + o).numFmt = "0.00%";
  };
  rekap("REKAP PROVINSI", "provinsi", "Provinsi");
  rekap("REKAP KAB-KOTA", "kab_kota", "Kab/Kota");
  rekap("REKAP RITEL", "ritel", "Ritel");

  // Audit
  const an = wb.addWorksheet("AUDIT ANOMALI");
  an.addRow(["Berkas", "Sheet", "Baris", "Jenis", "Kolom", "Nilai", "Keterangan"]);
  tebal(an);
  for (const a of d.anomali) an.addRow([a.berkas, a.sheet, a.baris, a.jenis, a.kolom, a.nilai, a.keterangan]);
  const dr = wb.addWorksheet("AUDIT DRIFT");
  dr.addRow(["Profil", "Berkas", "Sheet", "Jenis", "Kolom", "Kandidat", "Skor", "Detail"]);
  tebal(dr);
  for (const x of d.drift) dr.addRow([x.profil, x.berkas, x.sheet, x.jenis, x.kolom, x.kandidat, x.skor, x.detail]);
  const kq = wb.addWorksheet("AUDIT KUALITAS");
  kq.addRow(["Profil", "Berkas", "Sheet", "Baris dibaca", "Baris valid", "Baris ditolak", "Anomali", "Drift", "Kelengkapan"]);
  tebal(kq);
  for (const m of d.metrik)
    kq.addRow([
      m.profil,
      m.berkas,
      m.sheet,
      m.baris_dibaca,
      m.baris_valid,
      m.baris_ditolak,
      m.jumlah_anomali,
      m.jumlah_drift,
      m.kelengkapan,
    ]);
  kq.getColumn(9).numFmt = "0.00%";
  for (const s of [an, dr, kq]) for (const c of s.columns) c.width = 22;

  return Buffer.from(await wb.xlsx.writeBuffer());
};
