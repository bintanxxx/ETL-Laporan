/**
 * Petakan blok kolom sheet lebar: judul kelompok (baris 1) + label bulan (baris 2).
 * Cetak tiap blok sebagai rentang kolom, lalu detail kolom yang diminta.
 * Pemakaian: bun scripts/peta_blok.ts <berkas.xlsx> <sheet> [kolom detail...]
 * Hanya untuk terminal; jangan salin nama asli ke kode atau dokumen.
 */
import ExcelJS from "exceljs";

const [berkas, sheet, ...detailArg] = process.argv.slice(2);
if (!berkas || !sheet) {
  console.error("Pemakaian: bun scripts/peta_blok.ts <berkas.xlsx> <sheet> [kolom...]");
  process.exit(1);
}
const detail = detailArg.map(Number);

const teks = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("formula" in o || "sharedFormula" in o)
      return `=${String(o.formula ?? `(shared ${String(o.sharedFormula)})`)} -> ${JSON.stringify(o.result)}`;
    if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    return JSON.stringify(v);
  }
  return String(v);
};

const hurufKolom = (n: number): string => {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
};

const baris: Map<number, string>[] = [new Map(), new Map(), new Map(), new Map()];
const reader = new ExcelJS.stream.xlsx.WorkbookReader(berkas, {
  sharedStrings: "cache",
  worksheets: "emit",
  styles: "ignore",
  hyperlinks: "ignore",
});
const namaSheet: string[] = [];
for await (const ws of reader) {
  const w = ws as unknown as { name: string; [Symbol.asyncIterator](): AsyncIterator<ExcelJS.Row> };
  namaSheet.push(w.name);
  if (w.name !== sheet) continue;
  for await (const row of w) {
    if (row.number > 4) break;
    const m = baris[row.number - 1];
    if (!m) continue;
    row.eachCell({ includeEmpty: false }, (c) => {
      m.set(Number(c.col), teks(c.value));
    });
  }
  break;
}
const [r1, r2, r3, r4] = baris as [Map<number, string>, Map<number, string>, Map<number, string>, Map<number, string>];
if (r1.size === 0 && r2.size === 0) {
  console.error(`Sheet "${sheet}" tidak ditemukan/kosong. Sheet terbaca: ${namaSheet.join(" | ")}`);
  process.exit(1);
}
const kolMaks = Math.max(...r1.keys(), ...r2.keys(), ...r3.keys());

// Blok = rentang kolom yang berbagi judul baris 1 (judul berlaku sampai judul berikutnya).
console.log(`Sheet "${sheet}", kolom maks ${kolMaks}`);
let judul = "";
let mulai = 1;
const tutup = (akhir: number) => {
  if (akhir < mulai) return;
  const awalBln = r2.get(mulai) ?? "";
  const akhirBln = r2.get(akhir) ?? "";
  console.log(
    `${hurufKolom(mulai)}(${mulai})-${hurufKolom(akhir)}(${akhir}) [${akhir - mulai + 1} kol] "${judul.slice(0, 60)}" | baris2: "${awalBln.slice(0, 30)}" .. "${akhirBln.slice(0, 30)}"`,
  );
};
for (let c = 1; c <= kolMaks; c++) {
  const j = r1.get(c);
  if (j !== undefined && j !== "") {
    tutup(c - 1);
    judul = j;
    mulai = c;
  }
}
tutup(kolMaks);

for (const c of detail) {
  console.log(`\nDetail kolom ${hurufKolom(c)} (${c}):`);
  for (const d of [c - 2, c - 1, c, c + 1, c + 2]) {
    console.log(
      `  ${hurufKolom(d)}(${d}) r1="${(r1.get(d) ?? "").slice(0, 50)}" r2="${(r2.get(d) ?? "").slice(0, 50)}" r3="${(r3.get(d) ?? "").slice(0, 80)}" r4="${(r4.get(d) ?? "").slice(0, 40)}"`,
    );
  }
}
