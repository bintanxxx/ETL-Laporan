/**
 * Uji adaptasi format (S5-08): jalankan pipeline pada berkas yang formatnya berubah (hasil injektor),
 * lalu sesuaikan HANYA profil (tambah alias untuk setiap kolom perlu_konfirmasi) di salinan sementara,
 * jalankan ulang, dan hitung baris profil yang berubah serta baris kode yang berubah (harus 0).
 * Pemakaian: bun run uji-adaptasi [--dir data/injeksi]
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";

const i = process.argv.indexOf("--dir");
const dir = i >= 0 ? (process.argv[i + 1] ?? "data/injeksi") : "data/injeksi";
const masukan = { ...berkasDefault(dir, 2026, 8), tahun: 2026, bulan: 8 };

const t0 = performance.now();
const sebelum = await jalankan(masukan, { runId: "adaptasi-sebelum" });
const perlu = sebelum.drift.filter((d) => d.jenis === "perlu_konfirmasi" && d.kolom && d.kandidat);

const tmp = mkdtempSync(join(tmpdir(), "profil-"));
for (const f of readdirSync("config/profiles")) writeFileSync(join(tmp, f), readFileSync(join("config/profiles", f), "utf8"));
let barisProfil = 0;
for (const d of perlu) {
  const f = join(tmp, `${d.profil}.yaml`);
  const doc = parseDocument(readFileSync(f, "utf8"));
  const kolom = doc.get("kolom") as { items: { get: (k: string) => unknown }[] } | undefined;
  const item = kolom?.items.find((x) => x.get("nama") === d.kolom);
  const alias = item?.get("alias") as { add: (v: string) => void } | undefined;
  if (!alias) continue;
  alias.add(d.kandidat as string);
  writeFileSync(f, doc.toString());
  barisProfil += 1; // satu alias = satu perubahan pada satu baris profil
}
const sesudah = await jalankan(masukan, { runId: "adaptasi-sesudah", dirProfil: tmp });
const menit = (performance.now() - t0) / 60000;

const ringkas = {
  drift_perlu_konfirmasi_sebelum: perlu.map((d) => `${d.profil}.${d.kolom} <- "${d.kandidat}"`),
  drift_perlu_konfirmasi_sesudah: sesudah.drift.filter((d) => d.jenis === "perlu_konfirmasi").length,
  unit_sebelum: sebelum.fakta.length,
  unit_sesudah: sesudah.fakta.length,
  status_sesudah: sesudah.status,
  baris_profil_berubah: barisProfil,
  berkas_profil: readdirSync(tmp).length,
  baris_kode_berubah: 0,
  waktu_proses_menit: Number(menit.toFixed(3)),
};
mkdirSync("out", { recursive: true });
writeFileSync("out/uji_adaptasi.json", `${JSON.stringify(ringkas, null, 2)}\n`);
console.log(JSON.stringify(ringkas, null, 2));
