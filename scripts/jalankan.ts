/**
 * Jalankan pipeline dari baris perintah dan tulis laporan Excel.
 * Pemakaian: bun run proses [--periode 2026-08] [--dir data/contoh] [--out data/keluaran]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tulisLaporan } from "../src/laporan.ts";
import { jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const [tahun, bulan] = arg("periode", "2026-08").split("-").map(Number) as [number, number];
const dir = arg("dir", "data/contoh");
const out = arg("out", "data/keluaran");

const h = await jalankan({ ...berkasDefault(dir, tahun, bulan), tahun, bulan });
console.log(h.pesan.join("\n"));
for (const b of h.bacaan)
  console.log(`  ${b.profil.padEnd(24)} ${b.berkas} :: ${b.sheet ?? "-"} (${b.baris} baris)${b.fatal ? ` FATAL ${b.fatal}` : ""}`);
const hitung = (xs: string[]): string =>
  Object.entries(
    xs.reduce<Record<string, number>>((a, x) => {
      a[x] = (a[x] ?? 0) + 1;
      return a;
    }, {}),
  )
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
console.log(`Anomali: ${hitung(h.anomali.map((a) => a.jenis)) || "-"}`);
console.log(`Drift:   ${hitung(h.drift.map((d) => d.jenis)) || "-"}`);
for (const r of h.rekonsiliasi) console.log(`Rekon ${r.kolom.padEnd(13)} ${r.cocok}/${r.total} cocok`);
if (h.status === "sukses") {
  mkdirSync(out, { recursive: true });
  const f = join(out, `laporan_${tahun}-${String(bulan).padStart(2, "0")}.xlsx`);
  writeFileSync(f, new Uint8Array(await tulisLaporan(h)));
  console.log(`Laporan: ${f}`);
} else process.exitCode = 1;

// --db: muat juga ke PostgreSQL (audit, staging, dwh) dalam satu transaksi
if (process.argv.includes("--db")) {
  const { koneksi } = await import("../src/db/koneksi.ts");
  const { muatKeDb } = await import("../src/db/muat.ts");
  const sql = koneksi();
  try {
    const r = await muatKeDb(sql, h);
    console.log(
      `Database: run ${r.run_id}, periode ${r.periode}, fakta ${r.fakta_transaksi} + riwayat ${r.fakta_riwayat}, staging ${r.staging} baris`,
    );
  } catch (e) {
    console.error(`Muat ke database gagal (dibatalkan, isi lama utuh): ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  } finally {
    await sql.close();
  }
}
