/**
 * Uji database (dilewati otomatis bila PostgreSQL belum menyala):
 *   - idempoten: dua kali muat periode yang sama -> isi fakta identik, tidak berganda
 *   - rollback: kegagalan di tengah muat -> isi fakta lama utuh, kegagalan tercatat di audit
 *   - dua implementasi: view SQL == rules.ts (rata-rata per hari, kuadran, selisih, growth)
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SQL } from "bun";
import { dbTersedia, koneksi } from "../src/db/koneksi.ts";
import { migrasi } from "../src/db/migrate.ts";
import { muatKeDb } from "../src/db/muat.ts";
import { type HasilRun, jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";

const ada = await dbTersedia();
const PERIODE = 202608;

describe.skipIf(!ada)("PostgreSQL", () => {
  let sql: SQL;
  let h: HasilRun;

  const isiFakta = async (): Promise<string> => {
    const r = (await sql`
      SELECT id_atm, id_waktu, id_ritel, id_wilayah, asal_data, hari_kerja, total_txn::text AS total_txn,
             rata_per_hari_sumber::text AS r, sumber_baris
      FROM dwh.fact_kinerja_bulanan ORDER BY id_atm, id_waktu`) as Record<string, unknown>[];
    return JSON.stringify(r);
  };

  beforeAll(async () => {
    sql = koneksi();
    await migrasi(sql);
    h = await jalankan({ ...berkasDefault("data/contoh", 2026, 8), tahun: 2026, bulan: 8 });
    expect(h.status).toBe("sukses");
  }, 120_000);
  afterAll(async () => {
    await sql?.close();
  });

  test("idempoten: dua kali muat menghasilkan isi fakta identik", async () => {
    await muatKeDb(sql, h);
    const a = await isiFakta();
    const h2 = await jalankan({ ...berkasDefault("data/contoh", 2026, 8), tahun: 2026, bulan: 8 });
    await muatKeDb(sql, h2);
    const b = await isiFakta();
    expect(b).toBe(a);
    const [n] = (await sql`SELECT count(*)::int AS n FROM dwh.fact_kinerja_bulanan WHERE id_waktu = ${PERIODE}`) as { n: number }[];
    expect(n?.n).toBe(h.fakta.length);
  }, 120_000);

  test("rollback: kegagalan di tengah tidak mengubah isi lama", async () => {
    const sebelum = await isiFakta();
    const h3 = await jalankan({ ...berkasDefault("data/contoh", 2026, 8), tahun: 2026, bulan: 8 });
    await expect(muatKeDb(sql, h3, { ujiGagalSebelumCommit: true })).rejects.toThrow("Kegagalan buatan");
    expect(await isiFakta()).toBe(sebelum);
    const [g] = (await sql`SELECT status FROM audit.run_log WHERE run_id = ${`${h3.run_id}-gagal`}`) as { status: string }[];
    expect(g?.status).toBe("gagal");
    const [s] = (await sql`SELECT count(*)::int AS n FROM audit.run_log WHERE run_id = ${h3.run_id}`) as { n: number }[];
    expect(s?.n).toBe(0);
  }, 120_000);

  test("view SQL sama dengan rules.ts", async () => {
    const rows = (await sql`
      SELECT id_atm, rata_per_hari::float8 AS r, kuadran, selisih::float8 AS s, growth::float8 AS g
      FROM dwh.v_kinerja_bulanan WHERE id_waktu = ${PERIODE}`) as {
      id_atm: string | number;
      r: number | null;
      kuadran: string | null;
      s: number | null;
      g: number | null;
    }[];
    expect(rows.length).toBe(h.fakta.length);
    const peta = new Map(rows.map((x) => [Number(x.id_atm), x]));
    let beda = 0;
    for (const f of h.fakta) {
      const x = peta.get(f.id_atm);
      const dekat = (a: number | null | undefined, b: number | null): boolean =>
        (a ?? null) === null || b === null ? (a ?? null) === b : Math.abs((a as number) - b) < 1e-9;
      if (!x || !dekat(x.r, f.avg_kini) || x.kuadran !== f.q_kini || !dekat(x.s, f.selisih) || !dekat(x.g, f.growth)) beda++;
    }
    expect(beda).toBe(0);
  }, 120_000);
});
