/**
 * Membaca data laporan dari database (view SQL), pasangan dataDariHasil() di src/laporan.ts.
 * Nilai per unit dari dwh.v_laporan_bulanan dan dwh.v_kinerja_bulanan; rekap dari dwh.v_rekap_*;
 * audit dari proses sukses terakhir periode itu. Ekspresi SQL hanya dari konstanta di kode (daftar putih).
 */
import type { SQL } from "bun";
import { kuadranBerlaku, type Params } from "../konfigurasi.ts";
import type { BarisLaporan, BarisRekap, DataLaporan, JenisRekap } from "../laporan.ts";
import { KOSONG, urutBaris, urutRekap } from "../laporan.ts";
import type { MetrikKualitas } from "../pipeline.ts";
import type { Drift, JenisDrift } from "../profil.ts";
import type { StatusUnit } from "../rules.ts";
import { akhirBulan } from "../rules.ts";
import type { Anomali } from "../validasi.ts";
import { idWaktu } from "./muat.ts";

const angkaAtauNull = (x: unknown): number | null => (x === null || x === undefined ? null : Number(x));
const tanggalAtauNull = (x: unknown): Date | null => {
  if (x === null || x === undefined) return null;
  const d = x instanceof Date ? x : new Date(String(x));
  // Kolom date dibaca sebagai tengah malam waktu lokal; samakan dengan tanggal UTC pipeline.
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
};

/** Daftar periode yang punya fakta transaksi, terbaru dulu. */
export const daftarPeriode = async (sql: SQL): Promise<number[]> =>
  (
    (await sql`SELECT DISTINCT id_waktu FROM dwh.fact_kinerja_bulanan WHERE asal_data = 'transaksi' ORDER BY id_waktu DESC`) as {
      id_waktu: number;
    }[]
  ).map((r) => r.id_waktu);

/** run_id proses sukses terakhir untuk periode (null bila belum ada). */
export const runTerakhir = async (sql: SQL, periode: number): Promise<string | null> => {
  const [r] = (await sql`SELECT run_id FROM audit.run_log WHERE periode = ${periode} AND status = 'sukses'
                          ORDER BY selesai DESC, run_id DESC LIMIT 1`) as { run_id: string }[];
  return r?.run_id ?? null;
};

// Ekspresi pengelompokan rekap (konstanta; bukan dari input).
const REKAP: Record<JenisRekap, { view: string; kunci: string; induk: string; ekspresi: string; ekspresiInduk: string }> = {
  provinsi: {
    view: "dwh.v_rekap_provinsi",
    kunci: "provinsi",
    induk: "NULL::text",
    ekspresi: `COALESCE(provinsi_baku, provinsi, '${KOSONG}')`,
    ekspresiInduk: "NULL::text",
  },
  kab_kota: {
    view: "dwh.v_rekap_kab_kota",
    kunci: "kab_kota",
    induk: "provinsi",
    ekspresi: `COALESCE(kab_kota_baku, kab_kota, '${KOSONG}')`,
    ekspresiInduk: `COALESCE(provinsi_baku, provinsi, '${KOSONG}')`,
  },
  ritel: {
    view: "dwh.v_rekap_ritel",
    kunci: "ritel",
    induk: "NULL::text",
    ekspresi: `COALESCE(ritel, '${KOSONG}')`,
    ekspresiInduk: "NULL::text",
  },
};

export const rekapDb = async (sql: SQL, periode: number, jenis: JenisRekap, labelKuadran: string[]): Promise<BarisRekap[]> => {
  const r = REKAP[jenis];
  const utama = (await sql.unsafe(
    `SELECT ${r.kunci} AS k, ${r.induk} AS i, jumlah_unit::int AS n, total_txn::float8 AS t,
            rata_per_hari::float8 AS rata, rata_growth::float8 AS g
     FROM ${r.view} WHERE id_waktu = $1`,
    [periode],
  )) as { k: string; i: string | null; n: number; t: number; rata: number | null; g: number | null }[];
  const sebaran = (await sql.unsafe(
    `SELECT ${r.ekspresi} AS k, ${r.ekspresiInduk} AS i, kuadran AS q, count(*)::int AS n
     FROM dwh.v_kinerja_bulanan WHERE id_waktu = $1 AND asal_data = 'transaksi' AND kuadran IS NOT NULL
     GROUP BY 1, 2, 3`,
    [periode],
  )) as { k: string; i: string | null; q: string; n: number }[];
  return utama
    .map((x) => ({
      kelompok: x.k,
      induk: x.i,
      jumlah_unit: x.n,
      total_txn: x.t,
      rata_per_hari: x.rata,
      rata_growth: x.g,
      sebaran: Object.fromEntries(labelKuadran.map((q) => [q, sebaran.find((s) => s.k === x.k && s.i === x.i && s.q === q)?.n ?? 0])),
    }))
    .sort(urutRekap);
};

export const dataDariDb = async (sql: SQL, tahun: number, bulan: number, params: Params): Promise<DataLaporan> => {
  const periode = idWaktu(tahun, bulan);
  const acuan = akhirBulan(tahun, bulan);
  const kuadran = kuadranBerlaku(params, acuan.toISOString().slice(0, 10));
  const utama = (await sql`
    SELECT id_atm::float8 AS id_atm, ritel_kode, ritel, kode_toko, nama_lokasi, cabang, tgl_aktivasi, usia_bulan,
           provinsi, kab_kota, provinsi_baku, kab_kota_baku, hari_kerja, total_txn::float8 AS total_txn,
           rata_per_hari::float8 AS avg_kini, rata_per_hari_sebelum::float8 AS avg_lalu, kuadran,
           avg_ytd::float8 AS avg_ytd, kuadran_ytd, selisih::float8 AS selisih, growth::float8 AS growth,
           status_unit, status_master
    FROM dwh.v_laporan_bulanan WHERE id_waktu = ${periode}`) as Record<string, unknown>[];
  if (utama.length === 0) throw new Error(`Belum ada data periode ${periode} di database`);
  const bulanan = (await sql`
    SELECT id_atm::float8 AS id_atm, bulan, rata_per_hari::float8 AS r, kuadran
    FROM dwh.v_kinerja_bulanan WHERE tahun = ${tahun} AND bulan <= ${bulan}`) as {
    id_atm: number;
    bulan: number;
    r: number | null;
    kuadran: string | null;
  }[];
  const perUnit = new Map<number, Map<number, { r: number | null; q: string | null }>>();
  for (const x of bulanan) {
    const m = perUnit.get(x.id_atm) ?? new Map();
    m.set(x.bulan, { r: x.r, q: x.kuadran });
    perUnit.set(x.id_atm, m);
  }
  const baris: BarisLaporan[] = utama
    .map((x) => {
      const id = Number(x.id_atm);
      const m = perUnit.get(id);
      return {
        id_atm: id,
        ritel_kode: (x.ritel_kode as string | null) ?? null,
        ritel: (x.ritel as string | null) ?? null,
        kode_toko: (x.kode_toko as string | null) ?? null,
        nama_lokasi: (x.nama_lokasi as string | null) ?? null,
        cabang: (x.cabang as string | null) ?? null,
        tgl_aktivasi: tanggalAtauNull(x.tgl_aktivasi),
        usia: angkaAtauNull(x.usia_bulan),
        provinsi: (x.provinsi as string | null) ?? null,
        kab_kota: (x.kab_kota as string | null) ?? null,
        provinsi_baku: (x.provinsi_baku as string | null) ?? null,
        kab_kota_baku: (x.kab_kota_baku as string | null) ?? null,
        hari_kerja: Number(x.hari_kerja),
        total_txn: Number(x.total_txn),
        avg: Array.from({ length: bulan }, (_, i) => m?.get(i + 1)?.r ?? null),
        avg_ytd: angkaAtauNull(x.avg_ytd),
        q_ytd: (x.kuadran_ytd as string | null) ?? null,
        q: Array.from({ length: bulan }, (_, i) => m?.get(i + 1)?.q ?? null),
        avg_lalu: angkaAtauNull(x.avg_lalu),
        avg_kini: angkaAtauNull(x.avg_kini),
        q_kini: (x.kuadran as string | null) ?? null,
        selisih: angkaAtauNull(x.selisih),
        growth: angkaAtauNull(x.growth),
        status: x.status_unit as StatusUnit,
        status_master: (x.status_master as string | null) ?? null,
      };
    })
    .sort(urutBaris);

  const labelQ = kuadran.map((k) => k.label);
  const run = await runTerakhir(sql, periode);
  const anomali = run
    ? ((await sql`SELECT berkas, sheet, baris, jenis, kolom, nilai, keterangan FROM audit.log_anomali
                  WHERE run_id = ${run} ORDER BY id`) as Anomali[])
    : [];
  const drift = run
    ? (
        (await sql`SELECT profil, berkas, sheet, jenis, kolom, kandidat, detail, skor::float8 AS skor FROM audit.log_drift
                   WHERE run_id = ${run} ORDER BY id`) as (Omit<Drift, "jenis"> & { jenis: string })[]
      ).map((d) => ({ ...d, jenis: d.jenis as JenisDrift }))
    : [];
  const metrik = run
    ? (
        (await sql`SELECT profil, berkas, sheet, baris_dibaca, baris_valid, baris_ditolak, jumlah_anomali, jumlah_drift,
                          kelengkapan::float8 AS kelengkapan
                   FROM audit.metrik_kualitas WHERE run_id = ${run} ORDER BY id`) as MetrikKualitas[]
      ).map((m) => ({ ...m }))
    : [];
  return {
    tahun,
    bulan,
    tanggal_acuan: acuan,
    params,
    kuadran,
    baris,
    rekap: {
      provinsi: await rekapDb(sql, periode, "provinsi", labelQ),
      kab_kota: await rekapDb(sql, periode, "kab_kota", labelQ),
      ritel: await rekapDb(sql, periode, "ritel", labelQ),
    },
    anomali,
    drift,
    metrik,
  };
};
