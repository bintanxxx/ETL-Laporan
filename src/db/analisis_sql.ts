/**
 * Pembangun query analisis dari katalog (S5-02). Kunci ukuran, kelompok, dan filter dicocokkan ke
 * daftar putih di bawah DAN ke config/katalog_analisis.yaml; hanya potongan SQL dari daftar putih ini
 * yang masuk teks query. Nilai filter dan periode selalu parameter terikat ($n). Tidak ada teks dari
 * pengguna yang disisipkan ke SQL.
 */
import type { SQL } from "bun";
import type { Permintaan } from "../analisis.ts";
import type { Katalog } from "../konfigurasi.ts";

/** Ekspresi pengelompokan/filter atas dwh.v_kinerja_bulanan. */
export const SQL_KELOMPOK: Readonly<Record<string, string>> = {
  ritel: "ritel",
  provinsi: "COALESCE(provinsi_baku, provinsi)",
  kab_kota: "COALESCE(kab_kota_baku, kab_kota)",
  cabang: "cabang",
  kuadran: "kuadran",
  kelompok_usia: "kelompok_usia",
};
export const SQL_UKURAN: Readonly<Record<string, string>> = {
  jumlah_unit: "count(*)::float8",
  rata_per_hari: "avg(rata_per_hari)::float8",
  total_txn: "sum(total_txn)::float8",
  rata_selisih: "avg(selisih)::float8",
  rata_growth: "avg(growth)::float8",
};

export type QueryTersusun = { teks: string; nilai: (string | number)[] };

export const susunQuery = (kat: Katalog, p: Permintaan, periode: number): QueryTersusun => {
  const ek = SQL_KELOMPOK[p.kelompok];
  if (!ek || !(p.kelompok in kat.kelompok)) throw new Error(`Pengelompokan "${p.kelompok}" tidak ada di katalog`);
  if (p.ukuran.length === 0) throw new Error("Pilih minimal satu ukuran");
  const kolom = p.ukuran.map((u, i) => {
    const eu = SQL_UKURAN[u];
    if (!eu || !(u in kat.ukuran)) throw new Error(`Ukuran "${u}" tidak ada di katalog`);
    return `${eu} AS u${i}`;
  });
  const nilai: (string | number)[] = [periode];
  const syarat = ["id_waktu = $1", "asal_data = 'transaksi'"];
  for (const [k, v] of Object.entries(p.filter)) {
    if (v === "") continue;
    const ef = SQL_KELOMPOK[k];
    if (!ef || !kat.filter.includes(k)) throw new Error(`Filter "${k}" tidak ada di katalog`);
    nilai.push(v);
    syarat.push(`COALESCE(${ef}, '(kosong)') = $${nilai.length}`);
  }
  const teks = `SELECT COALESCE(${ek}, '(kosong)') AS kelompok, ${kolom.join(", ")}
FROM dwh.v_kinerja_bulanan
WHERE ${syarat.join(" AND ")}
GROUP BY 1
ORDER BY 1`;
  return { teks, nilai };
};

export type BarisAnalisis = { kelompok: string; nilai: Record<string, number | null> };

export const analisisDb = async (sql: SQL, kat: Katalog, p: Permintaan, periode: number): Promise<BarisAnalisis[]> => {
  const q = susunQuery(kat, p, periode);
  const rows = (await sql.unsafe(q.teks, q.nilai)) as Record<string, string | number | null>[];
  return rows.map((r) => ({
    kelompok: String(r.kelompok),
    nilai: Object.fromEntries(
      p.ukuran.map((u, i) => {
        const v = r[`u${i}`];
        return [u, v === null || v === undefined ? null : Number(v)];
      }),
    ),
  }));
};
