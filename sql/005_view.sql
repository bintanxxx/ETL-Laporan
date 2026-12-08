-- 005: transformasi SQL. Implementasi kedua aturan bisnis (yang pertama: src/rules.ts);
-- keduanya diuji agar sama pada data yang sama. Tidak ada angka ambang di sini: kuadran
-- diambil dari dwh.param_kuadran versi yang berlaku pada tanggal acuan bulan itu.

CREATE VIEW dwh.v_kinerja_bulanan AS
WITH dasar AS (
  SELECT
    f.id_atm, f.id_waktu, f.asal_data, f.hari_kerja, f.total_txn, f.id_ritel, f.id_wilayah, f.run_id,
    w.tahun, w.bulan, w.nama_bulan, w.tanggal_acuan, w.id_waktu_sebelum,
    CASE
      WHEN f.asal_data = 'transaksi' THEN
        CASE WHEN f.hari_kerja > 0 THEN f.total_txn::numeric / f.hari_kerja END
      ELSE f.rata_per_hari_sumber
    END AS rata_per_hari
  FROM dwh.fact_kinerja_bulanan f
  JOIN dwh.dim_waktu w USING (id_waktu)
)
SELECT
  d.*,
  r.kode  AS ritel_kode,
  r.nama  AS ritel,
  wl.provinsi, wl.kab_kota, wl.cabang,
  a.nama_lokasi, a.nama_atm, a.kode_toko, a.tgl_aktivasi,
  q.label AS kuadran,
  s.rata_per_hari AS rata_per_hari_sebelum,
  -- Selisih: Excel menganggap bulan lalu kosong = 0
  CASE WHEN d.rata_per_hari IS NOT NULL THEN d.rata_per_hari - COALESCE(s.rata_per_hari, 0) END AS selisih,
  -- Growth: kosong bila bulan lalu kosong atau 0 (unit baru, keputusan terbuka K6)
  CASE WHEN s.rata_per_hari IS NOT NULL AND s.rata_per_hari <> 0 AND d.rata_per_hari IS NOT NULL
       THEN (d.rata_per_hari - s.rata_per_hari) / s.rata_per_hari END AS growth
FROM dasar d
LEFT JOIN dwh.dim_ritel   r  ON r.id_ritel = d.id_ritel
LEFT JOIN dwh.dim_wilayah wl ON wl.id_wilayah = d.id_wilayah
LEFT JOIN dwh.dim_atm     a  ON a.id_atm = d.id_atm
LEFT JOIN dasar           s  ON s.id_atm = d.id_atm AND s.id_waktu = d.id_waktu_sebelum
LEFT JOIN LATERAL (
  SELECT pk.label
  FROM dwh.param_kuadran pk
  WHERE pk.berlaku_mulai = (
          SELECT max(p2.berlaku_mulai) FROM dwh.param_kuadran p2 WHERE p2.berlaku_mulai <= d.tanggal_acuan)
    AND (pk.batas_bawah IS NULL OR d.rata_per_hari >= pk.batas_bawah)
    AND (pk.batas_atas  IS NULL OR d.rata_per_hari <  pk.batas_atas)
  ORDER BY pk.urutan
  LIMIT 1
) q ON true;

-- Rekap per provinsi dan kuadran (contoh agregasi untuk laporan/dashboard).
CREATE VIEW dwh.v_rekap_provinsi AS
SELECT
  id_waktu, provinsi,
  count(*)                       AS jumlah_unit,
  sum(total_txn)                 AS total_txn,
  avg(rata_per_hari)             AS rata_per_hari,
  avg(growth)                    AS rata_growth,
  count(*) FILTER (WHERE kuadran IS NOT NULL) AS unit_berkuadran
FROM dwh.v_kinerja_bulanan
WHERE asal_data = 'transaksi'
GROUP BY id_waktu, provinsi;
