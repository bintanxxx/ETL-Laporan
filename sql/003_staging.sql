-- 003: lapisan staging. Satu baris = satu baris Excel yang terbaca lewat profil, nilai apa adanya.
-- Nilai disimpan sebagai JSONB (kunci = nama kolom profil) agar tabel ini tidak berubah ketika profil
-- berubah; kolom tak dikenal masuk atribut_tambahan. Staging bersifat sementara: saat periode yang
-- sama diproses ulang, isi staging periode itu diganti.

CREATE TABLE staging.baris_sumber (
  id                bigserial PRIMARY KEY,
  run_id            text    NOT NULL REFERENCES audit.run_log (run_id),
  periode           integer NOT NULL,
  profil            text    NOT NULL,
  berkas            text    NOT NULL,
  sheet             text    NOT NULL,
  baris             integer NOT NULL,
  nilai             jsonb   NOT NULL,
  atribut_tambahan  jsonb   NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX baris_sumber_periode_idx ON staging.baris_sumber (periode, profil);
