/**
 * Alat bantu analisis: cetak nilai/rumus sel tertentu dari satu sheet (pembaca streaming).
 * Pemakaian: bun scripts/intip_sel.ts <berkas.xlsx> <nama sheet> <baris maks> <sel...>
 * Hanya untuk dibaca di terminal; hasilnya jangan disalin ke kode atau dokumen bila memuat nama asli.
 */
import ExcelJS from "exceljs";

const [berkas, sheet, barisMaks, ...sel] = process.argv.slice(2);
if (!berkas || !sheet || !barisMaks) {
  console.error("Pemakaian: bun scripts/intip_sel.ts <berkas.xlsx> <sheet> <barisMaks> <sel...>");
  process.exit(1);
}
const reader = new ExcelJS.stream.xlsx.WorkbookReader(berkas, {
  sharedStrings: "cache",
  worksheets: "emit",
  styles: "ignore",
  hyperlinks: "ignore",
});
for await (const ws of reader) {
  const w = ws as unknown as { name: string; [Symbol.asyncIterator](): AsyncIterator<ExcelJS.Row> };
  if (w.name !== sheet) continue;
  for await (const row of w) {
    row.eachCell((c) => {
      if (sel.length === 0 || sel.includes(c.address)) console.log(c.address, JSON.stringify(c.value));
    });
    if (row.number >= Number(barisMaks)) break;
  }
  break;
}
