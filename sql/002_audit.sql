-- 002: lapisan audit. Ditambah setiap proses (append-only); tidak dihapus saat periode diproses ulang,
-- sehingga riwayat semua proses dan temuannya tetap ada.

CREATE TABLE audit.run_log (
  run_id          text PRIMARY KEY,
  periode         integer     NOT NULL,              -- yyyymm, misalnya 202608
  status          text        NOT NULL CHECK (status IN ('berjalan', 'sukses', 'gagal')),
  mulai           timestamptz NOT NULL,              -- waktu proses (metadata, bukan nilai laporan)
  selesai         timestamptz,
  durasi_ms       integer,
  jumlah_unit     integer,
  jumlah_anomali  integer,
  jumlah_drift    integer,
  berkas          jsonb       NOT NULL DEFAULT '{}'::jsonb,  -- berkas sumber yang dipakai
  pesan           jsonb       NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX run_log_periode_idx ON audit.run_log (periode);

CREATE TABLE audit.log_drift (
  id       bigserial PRIMARY KEY,
  run_id   text NOT NULL REFERENCES audit.run_log (run_id),
  profil   text NOT NULL,
  berkas   text NOT NULL,
  sheet    text NOT NULL,
  jenis    text NOT NULL CHECK (jenis IN (
             'sheet_hilang', 'sheet_berganti_nama', 'header_pindah', 'kolom_hilang',
             'kolom_baru', 'kolom_pindah', 'kolom_berganti_nama', 'perlu_konfirmasi')),
  kolom    text,
  skor     numeric(5, 4),                            -- kemiripan Dice 0..1 bila relevan
  detail   text NOT NULL
);
CREATE INDEX log_drift_run_idx ON audit.log_drift (run_id);

CREATE TABLE audit.log_anomali (
  id          bigserial PRIMARY KEY,
  run_id      text NOT NULL REFERENCES audit.run_log (run_id),
  berkas      text NOT NULL,
  sheet       text NOT NULL,
  baris       integer,                               -- nomor baris di Excel
  jenis       text NOT NULL,
  kolom       text,
  nilai       text,                                  -- nilai mentah yang bermasalah
  keterangan  text NOT NULL
);
CREATE INDEX log_anomali_run_idx ON audit.log_anomali (run_id);
CREATE INDEX log_anomali_jenis_idx ON audit.log_anomali (jenis);
