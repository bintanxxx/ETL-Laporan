/**
 * Pindai struktur workbook dengan pembaca streaming (aman untuk berkas besar).
 * Per sheet: beberapa baris awal, jumlah baris terbaca, kolom maks, dan rumus pertama per kolom.
 * Pemakaian: bun scripts/pindai_struktur.ts <berkas.xlsx> [baris dibaca=300] [baris dicetak=6] [sheet...]
 * Hasil hanya untuk terminal; jangan salin nama asli ke kode atau dokumen.
 */
import ExcelJS from "exceljs";

const [berkas, bacaArg, cetakArg, ...hanyaSheet] = process.argv.slice(2);
if (!berkas) {
  console.error("Pemakaian: bun scripts/pindai_struktur.ts <berkas.xlsx> [baca] [cetak] [sheet...]");
  process.exit(1);
}
const baca = Number(bacaArg ?? 300);
const cetak = Number(cetakArg ?? 6);

const teks = (v: unknown): string => {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if ("formula" in o || "sharedFormula" in o)
      return `=${(o.formula as string | undefined) ?? `(shared ${String(o.sharedFormula)})`} -> ${JSON.stringify(o.result)}`;
    if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    return JSON.stringify(v);
  }
  return String(v);
};

console.log("=== BERKAS:", berkas.split("/").pop());
const reader = new ExcelJS.stream.xlsx.WorkbookReader(berkas, {
  sharedStrings: "cache",
  worksheets: "emit",
  styles: "ignore",
  hyperlinks: "ignore",
});
for await (const ws of reader) {
  const w = ws as unknown as { name: string; [Symbol.asyncIterator](): AsyncIterator<ExcelJS.Row> };
  if (hanyaSheet.length && !hanyaSheet.includes(w.name)) continue;
  console.log(`\n--- SHEET "${w.name}"`);
  let n = 0;
  let kolMaks = 0;
  let barisTerakhir = 0;
  const rumus = new Map<string, string>();
  for await (const row of w) {
    n++;
    barisTerakhir = row.number;
    const isi: string[] = [];
    row.eachCell({ includeEmpty: false }, (c) => {
      kolMaks = Math.max(kolMaks, Number(c.col));
      const s = teks(c.value);
      if (s.startsWith("=")) {
        const kol = c.address.replace(/\d+/g, "");
        if (!rumus.has(kol)) rumus.set(kol, `${c.address} ${s.slice(0, 200)}`);
      }
      isi.push(`${c.address}=${s.slice(0, 80)}`);
    });
    if (n <= cetak && isi.length) console.log(`R${row.number}: ${isi.join(" | ")}`);
    if (n >= baca) break;
  }
  console.log(`(baris terbaca: ${n}${n >= baca ? "+ (dipotong)" : ""}, baris terakhir: ${barisTerakhir}, kolom maks: ${kolMaks})`);
  if (rumus.size) {
    console.log("rumus pertama per kolom:");
    for (const v of [...rumus.values()].slice(0, 40)) console.log(`  ${v}`);
  }
}
