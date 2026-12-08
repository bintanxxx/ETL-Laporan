/**
 * Rekonsiliasi laporan sistem terhadap laporan jadi (BACKLOG S4-05).
 * Sistem menyusun laporan periode P dari sumber (transaksi, master, laporan P-1), lalu sheet ALL-nya
 * dibandingkan sel per sel dengan laporan jadi periode P.
 *
 * Pemakaian (dummy, bawaan): bun run rekonsiliasi
 *   [--periode 2026-07] [--transaksi data/contoh/dummy_transaksi_2026-08.xlsx] [--master data/contoh/dummy_master_atm.xlsx]
 *   [--lalu data/contoh/dummy_laporan_2026-06.xlsx] [--acuan data/contoh/dummy_laporan_2026-07.xlsx] [--out data/keluaran]
 * Hasil: ringkasan di terminal, <out>/rekonsiliasi_<periode>.json dan laporan sistem <out>/laporan_sistem_<periode>.xlsx.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDariHasil, tulisLaporan } from "../src/laporan.ts";
import { jalankan } from "../src/pipeline.ts";
import { rekonsiliasi } from "../src/rekonsiliasi.ts";
import { bukaBukuKerja } from "../src/workbook.ts";

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const periode = arg("periode", "2026-07");
const [tahun, bulan] = periode.split("-").map(Number) as [number, number];
const out = arg("out", "data/keluaran");
const masukan = {
  transaksi: arg("transaksi", "data/contoh/dummy_transaksi_2026-08.xlsx"),
  master: arg("master", "data/contoh/dummy_master_atm.xlsx"),
  laporanLalu: arg("lalu", "data/contoh/dummy_laporan_2026-06.xlsx"),
  tahun,
  bulan,
};
const acuanBerkas = arg("acuan", "data/contoh/dummy_laporan_2026-07.xlsx");

const h = await jalankan(masukan, { runId: `rekon-${periode}` });
if (h.status !== "sukses") {
  console.error(h.pesan.join("\n"));
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const fSistem = join(out, `laporan_sistem_${periode}.xlsx`);
writeFileSync(fSistem, new Uint8Array(await tulisLaporan(dataDariHasil(h))));

const ambil = async (f: string) => {
  const wb = await bukaBukuKerja(f, { pilihLembar: (n) => n === "ALL" });
  const l = wb.lembar.get("ALL");
  if (!l) throw new Error(`Sheet ALL tidak ada di ${f}`);
  return l;
};
const r = rekonsiliasi(await ambil(acuanBerkas), await ambil(fSistem));
writeFileSync(join(out, `rekonsiliasi_${periode}.json`), `${JSON.stringify(r, null, 2)}\n`);

const pct = (x: number): string => `${(x * 100).toFixed(2)}%`;
console.log(`Rekonsiliasi ${periode}: sheet ALL sistem vs laporan jadi`);
console.log(`  baris acuan ${r.baris_acuan}, sistem ${r.baris_sistem}, berpasangan ${r.baris_berpasangan}`);
if (r.hanya_acuan.length) console.log(`  hanya di acuan: ${r.hanya_acuan.join(", ")}`);
if (r.hanya_sistem.length) console.log(`  hanya di sistem: ${r.hanya_sistem.join(", ")}`);
console.log(
  `  kolom dibandingkan ${r.kolom.length}; hanya acuan: ${r.kolom_hanya_acuan.join(", ") || "-"}; hanya sistem: ${r.kolom_hanya_sistem.join(", ") || "-"}`,
);
console.log(`  AKURASI SEL: ${r.sel_cocok}/${r.sel_dibandingkan} = ${pct(r.akurasi)}`);
for (const k of r.kolom)
  console.log(
    `  ${k.kolom.padEnd(14)} ${String(k.cocok).padStart(4)}/${k.dibandingkan} ${pct(k.cocok / (k.dibandingkan || 1)).padStart(8)}  selisih maks ${k.selisih_maks === null ? "-" : k.selisih_maks.toPrecision(3)}`,
  );
for (const k of r.kolom.filter((x) => x.beda.length))
  console.log(
    `  contoh beda ${k.kolom}: ${k.beda
      .slice(0, 3)
      .map((b) => `ID ${b.kunci} ${b.acuan} vs ${b.sistem}`)
      .join("; ")}`,
  );
