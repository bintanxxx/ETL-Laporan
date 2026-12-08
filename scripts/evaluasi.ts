/**
 * Recall deteksi: jalankan pipeline pada berkas hasil injektor lalu cocokkan dengan manifest.
 * Pemakaian: bun run evaluasi [--dir data/injeksi] [--periode 2026-08]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluasi, muatManifest } from "../src/evaluasi.ts";
import { jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const dir = arg("dir", "data/injeksi");
const [tahun, bulan] = arg("periode", "2026-08").split("-").map(Number) as [number, number];
const manifest = muatManifest(join(dir, "manifest.json"));
if (!manifest) throw new Error(`Manifest tidak ada di ${dir}; jalankan bun run injeksi dulu`);

const h = await jalankan({ ...berkasDefault(dir, tahun, bulan), tahun, bulan }, { runId: "evaluasi" });
const e = evaluasi(h, manifest);
mkdirSync("out", { recursive: true });
writeFileSync("out/evaluasi_recall.json", `${JSON.stringify(e, null, 2)}\n`);
for (const m of e.mutasi)
  console.log(`${m.id} ${m.kategori.padEnd(7)} ${m.jenis.padEnd(22)} ${m.terdeteksi ? "TERDETEKSI" : "LOLOS"}  ${m.bukti ?? ""}`);
const pct = (x: number | undefined): string => `${((x ?? 0) * 100).toFixed(1)}%`;
console.log(
  `Recall anomali ${pct(e.recall.anomali)}, drift ${pct(e.recall.drift)}, total ${pct(e.recall.total)} (status run: ${h.status})`,
);
