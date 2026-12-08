-- 001: tiga schema, satu per lapisan (lihat docs/kamus_data.md).
--   staging : data sumber apa adanya + asal-usul (lineage)
--   dwh     : data warehouse, skema bintang (dimensi + fakta unit-bulan)
--   audit   : run log, log drift, log anomali
CREATE SCHEMA IF NOT EXISTS staging;
CREATE SCHEMA IF NOT EXISTS dwh;
CREATE SCHEMA IF NOT EXISTS audit;
