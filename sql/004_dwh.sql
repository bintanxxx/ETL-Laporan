-- 004: data warehouse, skema bintang. Grain fakta: satu unit ATM pada satu bulan.

-- Dimensi waktu (bulan). Kunci yyyymm agar mudah dibaca; id_waktu_sebelum memudahkan selisih/growth.
CREATE TABLE dwh.dim_waktu (
  id_waktu          integer PRIMARY KEY,               -- 202608
  tahun             smallint NOT NULL,
  bulan             smallint NOT NULL CHECK (bulan BETWEEN 1 AND 12),
  nama_bulan        text     NOT NULL,                 -- JAN..DES, seperti header laporan
  hari_dalam_bulan  smallint NOT NULL,
  tanggal_acuan     date     NOT NULL,                 -- akhir bulan; acuan usia dan versi param
  id_waktu_sebelum  integer  NOT NULL
);

CREATE TABLE dwh.dim_ritel (
  id_ritel  smallserial PRIMARY KEY,
  kode      text NOT NULL UNIQUE,                      -- RA, RB, RC (kolom STORE laporan)
  nama      text NOT NULL                              -- Ritel A, B, C
);

CREATE TABLE dwh.dim_wilayah (
  id_wilayah  serial PRIMARY KEY,
  provinsi    text,
  kab_kota    text,
  cabang      text,
  CONSTRAINT dim_wilayah_uk UNIQUE NULLS NOT DISTINCT (provinsi, kab_kota, cabang)
);

-- Dimensi ATM. Kunci alami = ID ATM dari sumber. SCD tipe 1: atribut ditimpa dengan nilai terbaru;
-- wilayah dan ritel per bulan tetap tersimpan di fakta (snapshot).
CREATE TABLE dwh.dim_atm (
  id_atm        bigint PRIMARY KEY,
  nama_atm      text,                                  -- nama pendek di berkas transaksi
  nama_lokasi   text,                                  -- nama lokasi di laporan/master
  kode_toko     text,
  tgl_aktivasi  date,
  id_ritel      smallint REFERENCES dwh.dim_ritel (id_ritel),
  id_wilayah    integer  REFERENCES dwh.dim_wilayah (id_wilayah),
  run_terakhir  text NOT NULL
);

-- Ambang kuadran berversi. Nilai berasal dari config/params.yaml (satu sumber aturan bisnis);
-- versi yang berlaku untuk suatu bulan = berlaku_mulai terbesar yang <= tanggal acuan bulan itu.
CREATE TABLE dwh.param_kuadran (
  id             serial PRIMARY KEY,
  berlaku_mulai  date     NOT NULL,
  urutan         smallint NOT NULL,
  label          text     NOT NULL,
  batas_bawah    numeric,                              -- inklusif; NULL = tanpa batas
  batas_atas     numeric,                              -- eksklusif; NULL = tanpa batas
  CONSTRAINT param_kuadran_uk UNIQUE (berlaku_mulai, label),
  CONSTRAINT param_kuadran_batas_ck CHECK (batas_bawah IS NULL OR batas_atas IS NULL OR batas_bawah < batas_atas)
);

-- Fakta unit-bulan.
--   asal_data = 'transaksi'        : dihitung dari sheet transaksi bulan itu (total_txn, hari_kerja terisi)
--   asal_data = 'riwayat_laporan'  : bulan lampau yang hanya diketahui rata-ratanya dari laporan bulan lalu
-- Rata-rata per hari TIDAK disimpan untuk baris transaksi; dihitung di view dari total/hari kerja
-- (ukuran aditif disimpan, ukuran turunan dihitung).
CREATE TABLE dwh.fact_kinerja_bulanan (
  id_atm                bigint   NOT NULL REFERENCES dwh.dim_atm (id_atm),
  id_waktu              integer  NOT NULL REFERENCES dwh.dim_waktu (id_waktu),
  id_ritel              smallint REFERENCES dwh.dim_ritel (id_ritel),
  id_wilayah            integer  REFERENCES dwh.dim_wilayah (id_wilayah),
  asal_data             text     NOT NULL CHECK (asal_data IN ('transaksi', 'riwayat_laporan')),
  hari_kerja            smallint CHECK (hari_kerja >= 0),
  total_txn             bigint   CHECK (total_txn >= 0),
  rata_per_hari_sumber  numeric,
  run_id                text     NOT NULL REFERENCES audit.run_log (run_id),
  sumber_baris          text,                          -- lineage: sheet!baris
  CONSTRAINT fact_kinerja_bulanan_pk PRIMARY KEY (id_atm, id_waktu),
  CONSTRAINT fact_asal_ck CHECK (
    (asal_data = 'transaksi' AND total_txn IS NOT NULL AND hari_kerja IS NOT NULL)
    OR (asal_data = 'riwayat_laporan' AND rata_per_hari_sumber IS NOT NULL))
);
CREATE INDEX fact_waktu_idx ON dwh.fact_kinerja_bulanan (id_waktu);
CREATE INDEX fact_wilayah_idx ON dwh.fact_kinerja_bulanan (id_wilayah);
CREATE INDEX fact_ritel_idx ON dwh.fact_kinerja_bulanan (id_ritel);
