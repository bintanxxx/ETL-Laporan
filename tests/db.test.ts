/**
 * Uji database (dilewati otomatis bila PostgreSQL tidak tersedia). Memakai database sementara.
 *   - idempoten: dua kali muat periode yang sama -> isi fakta identik, tidak berganda
 *   - rollback: kegagalan di tengah muat -> isi fakta lama utuh, kegagalan tercatat di audit
 *   - dua implementasi: view SQL == rules.ts (rata-rata, kuadran, selisih, growth, usia, status, YTD)
 *   - rekap SQL == analisis di memori; ambang kuadran berversi per tanggal berlaku
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SQL } from "bun";
import { analisis } from "../src/analisis.ts";
import { analisisDb } from "../src/db/analisis_sql.ts";
import { idWaktu, muatKeDb } from "../src/db/muat.ts";
import { muatKatalog, SkemaParams } from "../src/konfigurasi.ts";
import { type HasilRun, jalankan } from "../src/pipeline.ts";
import { muatParams } from "../src/rules.ts";
import { berkasDefault } from "../src/sumber.ts";
import { type DbUji, siapkanDbUji } from "./bantu_db.ts";

const db: DbUji | null = await siapkanDbUji();
const PERIODE = 202608;
const masukan = { ...berkasDefault("data/contoh", 2026, 8), tahun: 2026, bulan: 8 };
const dekat = (a: number | null | undefined, b: number | null): boolean =>
  (a ?? null) === null || b === null ? (a ?? null) === b : Math.abs((a as number) - b) < 1e-9;

describe.skipIf(!db)("PostgreSQL", () => {
  const sql = db?.sql as SQL;
  let h: HasilRun;

  const isiFakta = async (): Promise<string> => {
    const r = await sql`
      SELECT id_atm, id_waktu, id_ritel, id_wilayah, asal_data, hari_kerja, total_txn::text AS total_txn,
             rata_per_hari_sumber::text AS r, sumber_baris, status_master
      FROM dwh.fact_kinerja_bulanan ORDER BY id_atm, id_waktu`;
    return JSON.stringify(r);
  };

  beforeAll(async () => {
    h = await jalankan(masukan, { runId: "uji-1" });
    expect(h.status).toBe("sukses");
    await muatKeDb(sql, h);
  }, 120_000);
  afterAll(async () => {
    await db?.tutup();
  });

  test("idempoten: dua kali muat menghasilkan isi fakta identik", async () => {
    const a = await isiFakta();
    await muatKeDb(sql, await jalankan(masukan, { runId: "uji-2" }));
    expect(await isiFakta()).toBe(a);
    const [n] = (await sql`SELECT count(*)::int AS n FROM dwh.fact_kinerja_bulanan WHERE id_waktu = ${PERIODE}`) as { n: number }[];
    expect(n?.n).toBe(h.fakta.length);
    const [s] = (await sql`SELECT count(*)::int AS n FROM staging.baris_sumber WHERE periode = ${PERIODE}`) as { n: number }[];
    expect(s?.n).toBe(h.staging.length);
  }, 120_000);

  test("rollback: kegagalan di tengah tidak mengubah isi lama", async () => {
    const sebelum = await isiFakta();
    const h3 = await jalankan(masukan, { runId: "uji-3" });
    await expect(muatKeDb(sql, h3, { ujiGagalSebelumCommit: true })).rejects.toThrow("Kegagalan buatan");
    expect(await isiFakta()).toBe(sebelum);
    const [g] = (await sql`SELECT status FROM audit.run_log WHERE run_id = 'uji-3-gagal'`) as { status: string }[];
    expect(g?.status).toBe("gagal");
    const [s] = (await sql`SELECT count(*)::int AS n FROM audit.run_log WHERE run_id = 'uji-3'`) as { n: number }[];
    expect(s?.n).toBe(0);
  }, 120_000);

  test("audit: drift, anomali, dan metrik kualitas tercatat per proses", async () => {
    const [m] = (await sql`SELECT count(*)::int AS n FROM audit.metrik_kualitas WHERE run_id = 'uji-1'`) as { n: number }[];
    expect(m?.n).toBe(h.metrik.length);
    const [a] = (await sql`SELECT count(*)::int AS n FROM audit.log_anomali WHERE run_id = 'uji-1'`) as { n: number }[];
    expect(a?.n).toBe(h.anomali.length);
  });

  test("view SQL sama dengan rules.ts (per unit)", async () => {
    const rows = (await sql`
      SELECT id_atm, rata_per_hari::float8 AS r, kuadran, selisih::float8 AS s, growth::float8 AS g, usia_bulan,
             kelompok_usia, status_unit, avg_ytd::float8 AS ytd, kuadran_ytd, kode_kab_kota
      FROM dwh.v_laporan_bulanan WHERE id_waktu = ${PERIODE}`) as {
      id_atm: string | number;
      r: number | null;
      kuadran: string | null;
      s: number | null;
      g: number | null;
      usia_bulan: number | null;
      kelompok_usia: string | null;
      status_unit: string;
      ytd: number | null;
      kuadran_ytd: string | null;
      kode_kab_kota: string | null;
    }[];
    expect(rows.length).toBe(h.fakta.length);
    const peta = new Map(rows.map((x) => [Number(x.id_atm), x]));
    const beda: string[] = [];
    for (const f of h.fakta) {
      const x = peta.get(f.id_atm);
      if (!x) beda.push(`${f.id_atm}: tidak ada`);
      else {
        const cek: [string, boolean][] = [
          ["rata", dekat(x.r, f.avg_kini)],
          ["kuadran", x.kuadran === f.q_kini],
          ["selisih", dekat(x.s, f.selisih)],
          ["growth", dekat(x.g, f.growth)],
          ["usia", x.usia_bulan === f.usia],
          ["kel_usia", x.kelompok_usia === f.kelompok_usia],
          ["status", x.status_unit === f.status],
          ["ytd", dekat(x.ytd, f.avg_ytd)],
          ["q_ytd", x.kuadran_ytd === f.q_ytd],
          ["wilayah", x.kode_kab_kota === f.kode_kab_kota],
        ];
        for (const [k, ok] of cek) if (!ok) beda.push(`${f.id_atm}: ${k}`);
      }
    }
    expect(beda).toEqual([]);
  }, 120_000);

  test("rekap SQL sama dengan analisis di memori", async () => {
    type R = { k: string; n: number; t: string; r: number | null; g: number | null };
    const pasangan: [string, string, Promise<R[]>][] = [
      [
        "provinsi",
        "provinsi",
        sql`SELECT provinsi AS k, jumlah_unit::int AS n, total_txn::text AS t, rata_per_hari::float8 AS r, rata_growth::float8 AS g FROM dwh.v_rekap_provinsi WHERE id_waktu = ${PERIODE}` as Promise<
          R[]
        >,
      ],
      [
        "ritel",
        "ritel",
        sql`SELECT ritel AS k, jumlah_unit::int AS n, total_txn::text AS t, rata_per_hari::float8 AS r, rata_growth::float8 AS g FROM dwh.v_rekap_ritel WHERE id_waktu = ${PERIODE}` as Promise<
          R[]
        >,
      ],
      [
        "cabang",
        "cabang",
        sql`SELECT cabang AS k, jumlah_unit::int AS n, total_txn::text AS t, rata_per_hari::float8 AS r, rata_growth::float8 AS g FROM dwh.v_rekap_cabang WHERE id_waktu = ${PERIODE}` as Promise<
          R[]
        >,
      ],
    ];
    for (const [kel, , q] of pasangan) {
      const rows = await q;
      const mem = analisis(h, { ukuran: ["jumlah_unit", "total_txn", "rata_per_hari", "rata_growth"], kelompok: kel, filter: {} });
      expect(rows.length).toBe(mem.baris.length);
      const peta = new Map(rows.map((r) => [r.k, r]));
      for (const b of mem.baris) {
        const r = peta.get(b.kelompok);
        expect(r?.n).toBe(b.nilai.jumlah_unit as number);
        expect(Number(r?.t)).toBe(b.nilai.total_txn as number);
        expect(dekat(r?.r, b.nilai.rata_per_hari ?? null)).toBe(true);
        expect(dekat(r?.g, b.nilai.rata_growth ?? null)).toBe(true);
      }
    }
  }, 120_000);

  test("analisis katalog via SQL sama dengan memori; nilai filter jahat hanya parameter", async () => {
    const kat = muatKatalog();
    const ukuran = Object.keys(kat.ukuran);
    for (const kel of Object.keys(kat.kelompok)) {
      for (const filter of [{} as Record<string, string>, { kuadran: h.params.kuadran[0]?.label ?? "" }]) {
        const db2 = await analisisDb(sql, kat, { ukuran, kelompok: kel, filter }, PERIODE);
        const mem = analisis(h, { ukuran, kelompok: kel, filter });
        expect(db2.map((b) => b.kelompok).sort()).toEqual(mem.baris.map((b) => b.kelompok).sort());
        for (const b of mem.baris) {
          const d = db2.find((x) => x.kelompok === b.kelompok);
          for (const u of ukuran) expect(dekat(d?.nilai[u], b.nilai[u] ?? null)).toBe(true);
        }
      }
    }
    const jahat = await analisisDb(
      sql,
      kat,
      { ukuran: ["jumlah_unit"], kelompok: "ritel", filter: { ritel: "x'; DROP TABLE dwh.fact_kinerja_bulanan; --" } },
      PERIODE,
    );
    expect(jahat).toEqual([]);
    const n = (await sql`SELECT count(*)::int AS n FROM dwh.fact_kinerja_bulanan`) as { n: number }[];
    expect(n[0]?.n).toBeGreaterThan(0);
  }, 120_000);

  test("ambang kuadran berversi: bulan laporan memakai versi baru, bulan lampau versi lama", async () => {
    const p = muatParams();
    const p2 = SkemaParams.parse({
      ...p,
      kuadran_versi_lain: [
        {
          berlaku_mulai: "2026-08-01",
          kuadran: [
            { label: "Bronze", min: null, max: 30 },
            { label: "Silver", min: 30, max: 45 },
            { label: "Gold", min: 45, max: 90 },
            { label: "Platinum", min: 90, max: null },
          ],
        },
      ],
    });
    const h2 = await jalankan(masukan, { runId: "uji-versi", params: p2 });
    await muatKeDb(sql, h2);
    const rows = (await sql`
      SELECT id_atm, id_waktu, kuadran FROM dwh.v_kinerja_bulanan WHERE id_waktu IN (${idWaktu(2026, 7)}, ${PERIODE})`) as {
      id_atm: string | number;
      id_waktu: number;
      kuadran: string | null;
    }[];
    const peta = new Map(rows.map((r) => [`${Number(r.id_atm)}:${r.id_waktu}`, r.kuadran]));
    let berubah = 0;
    for (const f of h2.fakta) {
      expect(peta.get(`${f.id_atm}:${PERIODE}`) ?? null).toBe(f.q_kini);
      expect(peta.get(`${f.id_atm}:${idWaktu(2026, 7)}`) ?? null).toBe(f.q[6] ?? null);
      const lama = h.fakta.find((x) => x.id_atm === f.id_atm);
      if (lama && lama.q_kini !== f.q_kini) berubah++;
      expect(f.q[6] ?? null).toBe(lama?.q[6] ?? null);
    }
    expect(berubah).toBeGreaterThan(0);
  }, 120_000);
});
