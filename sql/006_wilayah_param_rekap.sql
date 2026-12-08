-- 006: normalisasi wilayah, parameter usia/aturan, metrik kualitas, view laporan dan rekap.
-- Berkas lama (001-005) tidak diedit; view lama diganti di sini.

-- Wilayah: teks sumber tetap (kunci unik lama), ditambah kode dan nama baku dari referensi publik
-- (config/referensi/wilayah.csv). Rekap dikelompokkan menurut kode baku agar beda penulisan tidak memecah grup.
ALTER TABLE dwh.dim_wilayah
  ADD COLUMN kode_provinsi  text,
  ADD COLUMN provinsi_baku  text,
  ADD COLUMN kode_kab_kota  text,
  ADD COLUMN kab_kota_baku  text;

-- Status unit di master ATM bulan itu (AKTIF/OUT; hanya ritel yang punya master).
ALTER TABLE dwh.fact_kinerja_bulanan ADD COLUMN status_master text;

-- Kandidat header/sheet pada drift (bahan konfirmasi manusia).
ALTER TABLE audit.log_drift ADD COLUMN kandidat text;

-- Kelompok usia unit (bulan), dari config/params.yaml kelompok_usia. Batas atas eksklusif.
CREATE TABLE dwh.param_kelompok_usia (
  urutan      smallint PRIMARY KEY,
  label       text     NOT NULL UNIQUE,
  batas_atas  integer                                 -- NULL = tanpa batas
);

-- Metrik kualitas per berkas/sheet per proses (S2-09).
CREATE TABLE audit.metrik_kualitas (
  id             bigserial PRIMARY KEY,
  run_id         text    NOT NULL REFERENCES audit.run_log (run_id),
  profil         text    NOT NULL,
  berkas         text    NOT NULL,
  sheet          text,
  baris_dibaca   integer NOT NULL,
  baris_valid    integer NOT NULL,
  baris_ditolak  integer NOT NULL,
  jumlah_anomali integer NOT NULL,
  jumlah_drift   integer NOT NULL,
  kelengkapan    numeric(6, 5)                          -- 0..1
);
CREATE INDEX metrik_kualitas_run_idx ON audit.metrik_kualitas (run_id);

DROP VIEW dwh.v_rekap_provinsi;
DROP VIEW dwh.v_kinerja_bulanan;

-- Kinerja unit-bulan: implementasi SQL aturan bisnis (pasangan src/rules.ts).
CREATE VIEW dwh.v_kinerja_bulanan AS
WITH dasar AS (
  SELECT
    f.id_atm, f.id_waktu, f.asal_data, f.hari_kerja, f.total_txn, f.id_ritel, f.id_wilayah, f.run_id,
    f.status_master, f.sumber_baris,
    w.tahun, w.bulan, w.nama_bulan, w.tanggal_acuan, w.id_waktu_sebelum,
    CASE
      WHEN f.asal_data = 'transaksi' THEN
        CASE WHEN f.hari_kerja > 0 THEN f.total_txn::numeric / f.hari_kerja END
      ELSE f.rata_per_hari_sumber
    END AS rata_per_hari
  FROM dwh.fact_kinerja_bulanan f
  JOIN dwh.dim_waktu w USING (id_waktu)
),
lengkap AS (
  SELECT
    d.*,
    s.rata_per_hari AS rata_per_hari_sebelum,
    a.tgl_aktivasi,
    -- Usia seperti DATEDIF(tgl_aktivasi, tanggal_acuan, "M"); kosong bila belum aktif
    CASE WHEN a.tgl_aktivasi IS NOT NULL AND a.tgl_aktivasi <= d.tanggal_acuan THEN
      (extract(year FROM age(d.tanggal_acuan, a.tgl_aktivasi)) * 12
       + extract(month FROM age(d.tanggal_acuan, a.tgl_aktivasi)))::integer
    END AS usia_bulan
  FROM dasar d
  LEFT JOIN dasar s ON s.id_atm = d.id_atm AND s.id_waktu = d.id_waktu_sebelum
  LEFT JOIN dwh.dim_atm a ON a.id_atm = d.id_atm
)
SELECT
  l.id_atm, l.id_waktu, l.tahun, l.bulan, l.nama_bulan, l.tanggal_acuan, l.asal_data,
  l.hari_kerja, l.total_txn, l.rata_per_hari, l.rata_per_hari_sebelum,
  l.id_ritel, r.kode AS ritel_kode, r.nama AS ritel,
  l.id_wilayah, wl.provinsi, wl.kab_kota, wl.cabang,
  wl.kode_provinsi, wl.provinsi_baku, wl.kode_kab_kota, wl.kab_kota_baku,
  a.nama_lokasi, a.nama_atm, a.kode_toko, l.tgl_aktivasi, l.usia_bulan,
  ku.label AS kelompok_usia,
  q.label AS kuadran,
  -- Selisih: Excel menganggap bulan lalu kosong = 0
  CASE WHEN l.rata_per_hari IS NOT NULL THEN l.rata_per_hari - COALESCE(l.rata_per_hari_sebelum, 0) END AS selisih,
  -- Growth: kosong bila bulan lalu kosong atau 0 (unit baru, K6)
  CASE WHEN l.rata_per_hari_sebelum IS NOT NULL AND l.rata_per_hari_sebelum <> 0 AND l.rata_per_hari IS NOT NULL
       THEN (l.rata_per_hari - l.rata_per_hari_sebelum) / l.rata_per_hari_sebelum END AS growth,
  CASE
    WHEN l.asal_data <> 'transaksi' THEN NULL
    WHEN l.total_txn = 0 THEN 'MATI'
    WHEN l.rata_per_hari_sebelum IS NULL THEN 'BARU'
    ELSE 'AKTIF'
  END AS status_unit,
  l.status_master, l.sumber_baris, l.run_id
FROM lengkap l
LEFT JOIN dwh.dim_ritel   r  ON r.id_ritel = l.id_ritel
LEFT JOIN dwh.dim_wilayah wl ON wl.id_wilayah = l.id_wilayah
LEFT JOIN dwh.dim_atm     a  ON a.id_atm = l.id_atm
LEFT JOIN LATERAL (
  SELECT pk.label
  FROM dwh.param_kuadran pk
  WHERE pk.berlaku_mulai = (
          SELECT max(p2.berlaku_mulai) FROM dwh.param_kuadran p2 WHERE p2.berlaku_mulai <= l.tanggal_acuan)
    AND (pk.batas_bawah IS NULL OR l.rata_per_hari >= pk.batas_bawah)
    AND (pk.batas_atas  IS NULL OR l.rata_per_hari <  pk.batas_atas)
  ORDER BY pk.urutan
  LIMIT 1
) q ON true
LEFT JOIN LATERAL (
  SELECT pu.label
  FROM dwh.param_kelompok_usia pu
  WHERE l.usia_bulan IS NOT NULL AND (pu.batas_atas IS NULL OR l.usia_bulan < pu.batas_atas)
  ORDER BY pu.urutan
  LIMIT 1
) ku ON true;

-- Baris laporan bulanan (sheet ALL): satu baris per unit yang punya data transaksi bulan itu, dengan
-- rata-rata Jan..bulan itu (AVERAGE mengabaikan kosong) dan kuadrannya.
CREATE VIEW dwh.v_laporan_bulanan AS
SELECT
  k.*,
  ytd.avg_ytd,
  qy.label AS kuadran_ytd
FROM dwh.v_kinerja_bulanan k
CROSS JOIN LATERAL (
  SELECT avg(h.rata_per_hari) AS avg_ytd
  FROM dwh.v_kinerja_bulanan h
  WHERE h.id_atm = k.id_atm AND h.tahun = k.tahun AND h.bulan <= k.bulan
) ytd
LEFT JOIN LATERAL (
  SELECT pk.label
  FROM dwh.param_kuadran pk
  WHERE pk.berlaku_mulai = (
          SELECT max(p2.berlaku_mulai) FROM dwh.param_kuadran p2 WHERE p2.berlaku_mulai <= k.tanggal_acuan)
    AND (pk.batas_bawah IS NULL OR ytd.avg_ytd >= pk.batas_bawah)
    AND (pk.batas_atas  IS NULL OR ytd.avg_ytd <  pk.batas_atas)
  ORDER BY pk.urutan
  LIMIT 1
) qy ON true
WHERE k.asal_data = 'transaksi';

-- Rekap (S3-06). Rata-rata per hari = rata-rata dari rata-rata unit (sama seperti AVERAGE kolom di Excel).
CREATE VIEW dwh.v_rekap_provinsi AS
SELECT id_waktu, kode_provinsi, COALESCE(provinsi_baku, provinsi, '(kosong)') AS provinsi,
       count(*) AS jumlah_unit, sum(total_txn) AS total_txn, avg(rata_per_hari) AS rata_per_hari,
       avg(selisih) AS rata_selisih, avg(growth) AS rata_growth
FROM dwh.v_kinerja_bulanan WHERE asal_data = 'transaksi'
GROUP BY id_waktu, kode_provinsi, COALESCE(provinsi_baku, provinsi, '(kosong)');

CREATE VIEW dwh.v_rekap_kab_kota AS
SELECT id_waktu, kode_kab_kota, COALESCE(provinsi_baku, provinsi, '(kosong)') AS provinsi,
       COALESCE(kab_kota_baku, kab_kota, '(kosong)') AS kab_kota,
       count(*) AS jumlah_unit, sum(total_txn) AS total_txn, avg(rata_per_hari) AS rata_per_hari,
       avg(selisih) AS rata_selisih, avg(growth) AS rata_growth
FROM dwh.v_kinerja_bulanan WHERE asal_data = 'transaksi'
GROUP BY id_waktu, kode_kab_kota, COALESCE(provinsi_baku, provinsi, '(kosong)'), COALESCE(kab_kota_baku, kab_kota, '(kosong)');

CREATE VIEW dwh.v_rekap_ritel AS
SELECT id_waktu, ritel_kode, COALESCE(ritel, '(kosong)') AS ritel,
       count(*) AS jumlah_unit, sum(total_txn) AS total_txn, avg(rata_per_hari) AS rata_per_hari,
       avg(selisih) AS rata_selisih, avg(growth) AS rata_growth
FROM dwh.v_kinerja_bulanan WHERE asal_data = 'transaksi'
GROUP BY id_waktu, ritel_kode, COALESCE(ritel, '(kosong)');

CREATE VIEW dwh.v_rekap_cabang AS
SELECT id_waktu, COALESCE(cabang, '(kosong)') AS cabang,
       count(*) AS jumlah_unit, sum(total_txn) AS total_txn, avg(rata_per_hari) AS rata_per_hari,
       avg(selisih) AS rata_selisih, avg(growth) AS rata_growth
FROM dwh.v_kinerja_bulanan WHERE asal_data = 'transaksi'
GROUP BY id_waktu, COALESCE(cabang, '(kosong)');

-- Sebaran kuadran per ritel (termasuk unit tanpa kuadran: hari kerja 0).
CREATE VIEW dwh.v_sebaran_kuadran AS
SELECT id_waktu, COALESCE(ritel, '(kosong)') AS ritel, COALESCE(kuadran, '(tanpa kuadran)') AS kuadran, count(*) AS jumlah_unit
FROM dwh.v_kinerja_bulanan WHERE asal_data = 'transaksi'
GROUP BY id_waktu, COALESCE(ritel, '(kosong)'), COALESCE(kuadran, '(tanpa kuadran)');
