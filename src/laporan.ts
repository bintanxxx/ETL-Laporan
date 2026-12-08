/**
 * Penulis laporan Excel bulanan. Sheet ALL mengikuti struktur laporan jadi (header baris 1, data baris 3,
 * rumus AVERAGE, IFS kuadran, SUM(total/hari kerja), selisih, % growth) beserta nilai cache-nya.
 * Metadata workbook tetap agar dua cetakan identik (reproduksibilitas).
 */
import ExcelJS from "exceljs";
import { analisis } from "./analisis.ts";
import { BULAN_ID, type HasilRun } from "./pipeline.ts";
import { rumusKuadran } from "./rules.ts";

const tebal = (ws: ExcelJS.Worksheet, baris = 1): void => {
  ws.getRow(baris).font = { bold: true };
};

export const tulisLaporan = async (h: HasilRun): Promise<Buffer> => {
  const { bulan } = h.masukan;
  const kq = h.params.kuadran;
  const wb = new ExcelJS.Workbook();
  wb.creator = "laporan-atm-etl";
  wb.lastModifiedBy = "laporan-atm-etl";
  wb.created = h.tanggal_acuan;
  wb.modified = h.tanggal_acuan;
  // exceljs tidak menyimpan nilai cache 0; minta Excel menghitung ulang semua rumus saat dibuka.
  wb.calcProperties.fullCalcOnLoad = true;

  // ---------- ALL ----------
  const ws = wb.addWorksheet("ALL", { views: [{ state: "frozen", ySplit: 2, xSplit: 3 }] });
  const bln = BULAN_ID.slice(0, bulan);
  const kini = BULAN_ID[bulan - 1] ?? "";
  const lalu = BULAN_ID[bulan - 2] ?? "";
  const header = [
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
  header.forEach((t, j) => {
    ws.getCell(1, j + 1).value = t;
  });
  tebal(ws);
  const col = (t: string): number => header.indexOf(t) + 1;
  const huruf = (c: number): string => ws.getColumn(c).letter;
  h.fakta.forEach((f, n) => {
    const r = n + 3;
    const set = (t: string, v: ExcelJS.CellValue): void => {
      ws.getCell(r, col(t)).value = v;
    };
    const sel = (t: string): string => `${huruf(col(t))}${r}`;
    set("No ", n + 1);
    set("STORE", f.ritel_kode);
    set("ID", f.id_atm);
    set("KODE", f.kode_toko);
    set("NAMA LOKASI", f.nama_lokasi);
    set("CABANG", f.cabang);
    set("TGL AKTIVASI", f.tgl_aktivasi);
    ws.getCell(r, col("TGL AKTIVASI")).numFmt = "dd/mm/yyyy";
    set("USIA", f.usia);
    set("PROPINSI", f.provinsi);
    set("KAB/KOTA", f.kab_kota);
    set("WORKING DAYS", f.hari_kerja);
    set("TOTAL TXN", f.total_txn);
    bln.forEach((b, i) => {
      const v = f.avg[i] ?? null;
      if (i === bulan - 1)
        set(`AVG ${b}`, f.hari_kerja > 0 ? { formula: `SUM(${sel("TOTAL TXN")}/${sel("WORKING DAYS")})`, result: v ?? 0 } : null);
      else set(`AVG ${b}`, v);
      const q = f.q[i] ?? null;
      if (q) set(`Q ${b}`, i === bulan - 1 ? { formula: rumusKuadran(kq, sel(`AVG ${b}`)), result: q } : q);
      ws.getCell(r, col(`AVG ${b}`)).numFmt = "0.00";
    });
    if (f.avg_ytd !== null) {
      set(`AVG JAN-${kini}`, { formula: `AVERAGE(${sel("AVG JAN")}:${sel(`AVG ${kini}`)})`, result: f.avg_ytd });
      set("Q AVG", { formula: rumusKuadran(kq, sel(`AVG JAN-${kini}`)), result: f.q_ytd ?? "" });
    }
    ws.getCell(r, col(`AVG JAN-${kini}`)).numFmt = "0.00";
    if (bulan >= 2 && f.selisih !== null) {
      set(`${kini} VS ${lalu}`, { formula: `${sel(`AVG ${kini}`)}-${sel(`AVG ${lalu}`)}`, result: f.selisih });
      ws.getCell(r, col(`${kini} VS ${lalu}`)).numFmt = "0.00";
    }
    if (f.growth !== null) {
      set("% GROWTH", { formula: `(${sel(`AVG ${kini}`)}-${sel(`AVG ${lalu}`)})/${sel(`AVG ${lalu}`)}`, result: f.growth });
      ws.getCell(r, col("% GROWTH")).numFmt = "0.00%";
    } else if (h.params.unit_baru.growth === "div0" && bulan >= 2) {
      set("% GROWTH", { error: "#DIV/0!" } as ExcelJS.CellErrorValue);
    }
  });
  ws.columns.forEach((c, i) => {
    c.width = i === col("NAMA LOKASI") - 1 ? 32 : 13;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };

  // ---------- Rekap dari katalog ----------
  const rekap = (nama: string, kelompok: string): void => {
    const s = wb.addWorksheet(nama);
    const a = analisis(h, { ukuran: ["jumlah_unit", "rata_per_hari", "total_txn", "rata_growth"], kelompok, filter: {} });
    const labelQ = kq.map((k) => k.label);
    const kolom = [a.label_kelompok, "Jumlah unit", "Rata-rata/hari", "Total TXN", "Rata-rata % growth", ...labelQ];
    s.addRow(kolom);
    tebal(s);
    for (const b of a.baris) {
      const unitKel = h.fakta.filter((f) => (a.kunci(f) ?? "(kosong)") === b.kelompok);
      s.addRow([
        b.kelompok,
        b.nilai.jumlah_unit,
        b.nilai.rata_per_hari,
        b.nilai.total_txn,
        b.nilai.rata_growth,
        ...labelQ.map((q) => unitKel.filter((f) => f.q_kini === q).length),
      ]);
    }
    s.getColumn(1).width = 28;
    s.getColumn(3).numFmt = "0.00";
    s.getColumn(5).numFmt = "0.00%";
  };
  rekap("REKAP PROVINSI", "provinsi");
  rekap("REKAP KAB-KOTA", "kab_kota");
  rekap("REKAP RITEL", "ritel");

  // ---------- Audit ----------
  const an = wb.addWorksheet("AUDIT ANOMALI");
  an.addRow(["Berkas", "Sheet", "Baris", "Jenis", "Kolom", "Nilai", "Keterangan"]);
  tebal(an);
  for (const a of h.anomali) an.addRow([a.berkas, a.sheet, a.baris, a.jenis, a.kolom, a.nilai, a.keterangan]);
  const dr = wb.addWorksheet("AUDIT DRIFT");
  dr.addRow(["Profil", "Berkas", "Sheet", "Jenis", "Kolom", "Skor", "Detail"]);
  tebal(dr);
  for (const d of h.drift) dr.addRow([d.profil, d.berkas, d.sheet, d.jenis, d.kolom, d.skor, d.detail]);
  for (const s of [an, dr]) for (const c of s.columns) c.width = 22;

  return Buffer.from(await wb.xlsx.writeBuffer());
};
