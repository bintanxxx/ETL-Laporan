/**
 * Runner migrasi: menerapkan sql/NNN_*.sql yang belum diterapkan, urut nomor, masing-masing dalam satu
 * transaksi. Checksum SHA-256 tiap berkas dicatat; bila berkas yang sudah diterapkan diedit, runner
 * menolak jalan (perubahan skema wajib lewat berkas bernomor baru).
 *
 * Pemakaian: bun run migrate
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SQL } from "bun";
import { koneksi } from "./koneksi.ts";

type Tercatat = { nama: string; checksum: string };

export const migrasi = async (sql: SQL, dir = "sql"): Promise<string[]> => {
  await sql`CREATE TABLE IF NOT EXISTS public.skema_migrasi (
    nama text PRIMARY KEY,
    checksum text NOT NULL,
    diterapkan timestamptz NOT NULL DEFAULT now()
  )`;
  const sudah = new Map(((await sql`SELECT nama, checksum FROM public.skema_migrasi`) as Tercatat[]).map((r) => [r.nama, r.checksum]));
  const berkas = readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  const diterapkan: string[] = [];
  for (const f of berkas) {
    const isi = readFileSync(join(dir, f), "utf8");
    const cs = createHash("sha256").update(isi).digest("hex");
    const lama = sudah.get(f);
    if (lama !== undefined) {
      if (lama !== cs)
        throw new Error(`Berkas ${f} sudah diterapkan tetapi isinya berubah. Jangan mengedit migrasi lama; buat berkas bernomor baru.`);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(isi);
      await tx`INSERT INTO public.skema_migrasi (nama, checksum) VALUES (${f}, ${cs})`;
    });
    diterapkan.push(f);
  }
  return diterapkan;
};

if (import.meta.main) {
  const sql = koneksi();
  try {
    const d = await migrasi(sql);
    console.log(d.length ? `Diterapkan: ${d.join(", ")}` : "Skema sudah terbaru.");
  } catch (e) {
    console.error(`Migrasi gagal: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  } finally {
    await sql.close();
  }
}
