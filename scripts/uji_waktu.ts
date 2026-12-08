/**
 * Uji waktu pipeline (S5-07): buat data dummy berukuran N unit (ID baru, generator deterministik),
 * lalu ukur waktu tiap tahap. Hasil ditulis ke out/uji_waktu.json.
 * Pemakaian: bun run uji-waktu [--n 1000,10000,100000] [--db]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dataDariHasil, tulisLaporan } from "../src/laporan.ts";
import { jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const daftarN = arg("n", "1000,10000,100000").split(",").map(Number);
const pakaiDb = process.argv.includes("--db");
const ms = (t0: number): number => Math.round(performance.now() - t0);

type Ukur = {
  unit: number;
  baris_transaksi: number;
  buat_dummy_ms: number;
  pipeline_ms: number;
  tulis_excel_ms: number;
  muat_db_ms: number | null;
  status: string;
  mode_baca: string;
};
const hasil: Ukur[] = existsSync("out/uji_waktu.json") ? (JSON.parse(readFileSync("out/uji_waktu.json", "utf8")) as Ukur[]) : [];

for (const n of daftarN) {
  const dir = `data/bench/${n}`;
  let t0 = performance.now();
  const p = Bun.spawnSync([process.execPath, "scripts/buat_dummy.ts", "--unit", String(n), "--out", dir], { stdout: "ignore" });
  if (p.exitCode !== 0) throw new Error(`Generator gagal untuk ${n}: ${p.stderr.toString()}`);
  const buat = ms(t0);
  const modeBaca = n >= 10000 ? "streaming" : "biasa";
  t0 = performance.now();
  const h = await jalankan({ ...berkasDefault(dir, 2026, 8), tahun: 2026, bulan: 8 }, { modeBaca });
  const pipa = ms(t0);
  t0 = performance.now();
  if (h.status === "sukses") await tulisLaporan(dataDariHasil(h));
  const tulis = ms(t0);
  let muat: number | null = null;
  if (pakaiDb && h.status === "sukses") {
    const { koneksi } = await import("../src/db/koneksi.ts");
    const { muatKeDb } = await import("../src/db/muat.ts");
    const sql = koneksi();
    t0 = performance.now();
    await muatKeDb(sql, h);
    muat = ms(t0);
    await sql.close();
  }
  const u: Ukur = {
    unit: n,
    baris_transaksi: h.fakta.length,
    buat_dummy_ms: buat,
    pipeline_ms: pipa,
    tulis_excel_ms: tulis,
    muat_db_ms: muat,
    status: h.status,
    mode_baca: modeBaca,
  };
  const i = hasil.findIndex((x) => x.unit === n);
  if (i >= 0) hasil[i] = u;
  else hasil.push(u);
  console.log(JSON.stringify(u));
  mkdirSync("out", { recursive: true });
  writeFileSync("out/uji_waktu.json", `${JSON.stringify(hasil, null, 2)}\n`);
}
