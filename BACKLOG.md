# BACKLOG

Satu tugas = satu hal yang selesai dalam 1 sampai 3 hari. Centang `[x]` bila selesai. ID (misalnya `S2-04`) dipakai sebagai awalan nama tugas di ClickUp. Angka dalam kurung = estimasi hari kerja (perkiraan, boleh diubah). Definisi selesai: ada uji (bila berupa kode), `bun test`, `lint`, `typecheck` hijau, dokumen terkait diperbarui.

## Sprint 0: fondasi teknis

- [x] S0-01 Buat repo di `~/laporan-atm-etl`, `git init`, `.gitignore` (blokir `data/`, `*.xlsx`, `.env`), struktur folder (0.5) — repo bernama `ETL-Laporan`
- [x] S0-02 `bun init`, tsconfig strict, Biome, scripts di `package.json` (0.5) — `biome.json` ditambahkan 2026-12-08
- [x] S0-03 `docker-compose.yml` (Postgres 16 saja), `.env.example`, `db:up` (0.5)
- [ ] S0-04 Folder data privat di luar repo; isi `PRIVATE_DIR`; siapkan `data/contoh/` dan `data/profil/` (0.25)
- [x] S0-05 Tulis `docs/privasi.md` dari aturan privasi di `AGENTS.md` (0.25)

## Sprint 1: analisis berkas contoh dan desain

- [ ] S1-01 (pemilik) Taruh tiga berkas contoh di `data/contoh/`; pastikan satu set yang konsisten (0.25)
- [x] S1-02 Skrip ekstraksi struktur: daftar sheet, baris header, kolom, tipe, rumus per kolom, rujukan antarberkas (1.5)
- [x] S1-03 Tulis `docs/analisis_berkas_contoh.md` dari hasil ekstraksi (1)
- [x] S1-04 Tulis `docs/spesifikasi_rumus.md` (tiap rumus dengan rujukan sheet dan sel) dan `docs/pemetaan_sumber.md` (kolom sumber ke kolom laporan) (1.5)
- [ ] S1-05 Daftar pertanyaan terbuka di `docs/keputusan_terbuka.md`; (pemilik) wawancara bapak untuk menjawabnya (1)
- [ ] S1-06 Desain model data di `docs/kamus_data.md` (grain, fakta, dimensi, tiga schema); (pemilik) tinjau dan setujui (1)
- [x] S1-07 `sql/001`-`004`: schema dan tabel; runner `migrate` dengan checksum (1.5)
- [x] S1-08 `config/params.yaml` dengan ambang dari rumus contoh, dibaca dan divalidasi zod (0.5) — skema zod `src/konfigurasi.ts`; asumsi K-xx ditambahkan sebagai kunci baru
- [x] S1-09 Tulis aturan di `src/rules.ts`, test-first, termasuk batas kuadran dan kasus tepi (1.5) — `tests/rules.test.ts`, `tests/konfigurasi.test.ts`
- [x] S1-10 Snapshot referensi provinsi dan kab/kota publik beserta metadata sumber (1) — `config/referensi/wilayah.csv` + `wilayah.meta.yaml` (Kepmendagri 300.2.2-2138/2025, perlu verifikasi ke lampiran resmi)

## Sprint 2: profil sumber, ingest, validasi (inti penelitian)

- [x] S2-01 Spesifikasi profil sumber di `docs/profil_sumber.md` dan skema zod (1) — `docs/profil_sumber.md`, `SkemaProfil`
- [x] S2-02 Pembaca workbook: daftar sheet, deteksi baris header, nilai cache rumus, streaming untuk berkas besar (1.5) — `src/workbook.ts` (biasa/streaming; perbaikan bug exceljs hasil rumus 0)
- [x] S2-03 Pemeta kolom berdasarkan profil (alias, posisi, tipe) (1.5) — `tests/profil.test.ts`
- [x] S2-04 Deteksi schema drift (hilang, baru, pindah, berganti nama) ke `audit.log_drift` (1.5)
- [x] S2-05 Pemetaan semiotomatis dengan skor keyakinan; di bawah ambang diminta konfirmasi (2) — konfirmasi manusia di `data/profil/konfirmasi.yaml`
- [x] S2-06 Muat ke `staging` sebagai teks beserta berkas, sheet, baris, `run_id` (1)
- [x] S2-07 Validasi zod dan lintas baris: kelengkapan, tipe, duplikat, hari kerja nol (1.5) — `src/validasi.ts`, `tests/validasi.test.ts`
- [x] S2-08 Normalisasi wilayah dan deteksi nama ritel di kolom provinsi (1.5) — `src/wilayah.ts`; teks sumber tidak diubah, kode baku ditambahkan
- [x] S2-09 `audit.log_anomali`, `audit.run_log`, dan metrik kualitas per berkas (1) — `audit.metrik_kualitas` (sql/006)
- [x] S2-10 Injektor kesalahan dan manifest ground truth (anomali dan drift) (2)
- [x] S2-11 Uji: injektor mengubah tepat titik yang tercatat; recall anomali dan drift terhadap manifest (1)

## Sprint 3: data warehouse dan transformasi

- [x] S3-01 Muat dimensi gerai, wilayah, ritel, waktu (1.5)
- [x] S3-02 Muat `fact_kinerja_bulanan` per periode, idempoten dalam satu transaksi (1.5)
- [x] S3-03 Riwayat bulan sebelumnya dari sumber rekap; `param_kuadran` berversi per tanggal berlaku (1.5) — riwayat dari laporan lalu lalu olahan ulang (K10); `kuadran_versi_lain`
- [x] S3-04 SQL rata-rata per hari, kuadran, usia terhadap tanggal acuan (1.5) — `dwh.v_kinerja_bulanan`, `dwh.v_laporan_bulanan` (sql/006)
- [x] S3-05 SQL selisih dan pertumbuhan dengan aturan unit baru dari konfigurasi (1)
- [x] S3-06 SQL rekap per provinsi, kab/kota, ritel, cabang, sebaran kuadran (2) — `v_rekap_provinsi`, `_kab_kota`, `_ritel`, `_cabang`, `v_sebaran_kuadran`
- [x] S3-07 Uji silang: hasil SQL sama dengan `rules.ts` (1) — `tests/db.test.ts` (per unit dan rekap)
- [x] S3-08 Uji idempoten dan rollback (kegagalan di tengah muat mempertahankan isi lama) (1)

## Sprint 4: laporan Excel dan rekonsiliasi

- [x] S4-01 Penulis Excel: sheet utama dan format kolom mengikuti contoh jadi (2)
- [x] S4-02 Sheet rekap provinsi dan kab/kota (1.5)
- [x] S4-03 Sheet per ritel dan sheet khusus ritel (1.5)
- [x] S4-04 Putuskan K8 (nilai saja atau rumus hidup), implementasikan (1)
- [x] S4-05 Rekonsiliasi: bandingkan laporan hasil sistem dengan nilai sel di contoh jadi; catat persen cocok, selisih maksimum, dan cakupan (2)
- [x] S4-06 Selidiki dan jelaskan setiap perbedaan (aturan, sumber, atau implementasi) (1)
- [x] S4-07 Uji reproduksibilitas dua cetakan; metadata workbook deterministik (1)

## Sprint 5: katalog analisis, dashboard, evaluasi

- [x] S5-01 `config/katalog_analisis.yaml` (ukuran, pengelompokan, filter) (0.5)
- [x] S5-02 Pembangun query dari katalog, tanpa injeksi SQL, dengan uji (1.5)
- [x] S5-03 Dashboard: halaman Ringkasan, Rincian, Audit dengan koneksi DB (1.5)
- [x] S5-04 Halaman unggah dan jalankan proses (1.5)
- [x] S5-05 Halaman status proses, anomali, dan drift (1)
- [x] S5-06 Halaman analisis pilihan dari katalog dan unduh Excel (2)
- [ ] S5-07 Uji waktu pipeline pada 1 ribu, 10 ribu, 100 ribu baris (data contoh diperbanyak dengan replikasi baris ber-ID baru) (1) — sebagian: 1k dan 10k terukur (`bun run uji-waktu`), 100k belum (generator dummy > 30 menit)
- [ ] S5-08 Ukur waktu manual vs otomatis dan usaha adaptasi saat format sumber berubah (1.5) — sebagian (2026-12-09): usaha adaptasi diukur (`bun run uji-adaptasi`: 1 baris profil, 0 baris kode); waktu manual menunggu wawancara pemilik (K12)
- [x] S5-09 Opsional: satu berkas program dengan `bun build --compile` (1) — `bun run build`; dijalankan dari folder repo (membaca `config/`, `sql/`)

## Prototipe demo (2026-12-02)

Dibuat cepat untuk demo ke dosen, di atas data dummy, **tanpa PostgreSQL** (pipeline di memori). Tugas di atas yang tersentuh tetap belum dicentang bila belum memenuhi definisi selesai.

- [x] D-01 Profil sumber YAML generik (`config/profiles/`) dan pembaca dengan deteksi drift (`src/profil.ts`) — dasar S2-01 s.d. S2-05, belum ada uji dan skema zod
- [x] D-02 Pipeline di memori: staging, validasi anomali, fakta unit-bulan (`src/pipeline.ts`) — dasar S2-06, S2-07; belum dimuat ke `staging`/`dwh`
- [x] D-03 `src/rules.ts` + `tests/rules.test.ts`; params ditambah ritel, hari kerja, unit baru, kelompok usia — dasar S1-08, S1-09; belum ada `docs/spesifikasi_rumus.md`
- [x] D-04 Penulis Excel: sheet ALL, rekap provinsi/kab-kota/ritel, sheet audit (`src/laporan.ts`) — dasar S4-01, S4-02
- [x] D-05 Rekonsiliasi bulan lalu (hitungan sistem vs laporan jadi) — dasar S4-05
- [x] D-06 Katalog analisis dan analisis di memori (`src/analisis.ts`) — dasar S5-01, S5-02
- [x] D-07 Dashboard `bun run demo`: Ringkasan, Rincian, Analisis, Audit, Rekonsiliasi, Evaluasi, Proses/unggah — dasar S5-03 s.d. S5-06
- [x] D-08 Injektor 11 mutasi + manifest, evaluasi recall (`scripts/injeksi.ts`, `src/evaluasi.ts`) — S2-10; uji otomatis S2-11 belum
- [x] D-09a PostgreSQL di Docker, migrasi 001-005 + checksum, pemuat idempoten satu transaksi, `docs/kamus_data.md`, uji idempoten/rollback/view SQL = rules.ts (2026-12-02) — S0-03, S1-07, S3-02, S3-08; dasar S1-06 (kamus data perlu ditinjau pemilik), S3-01, S3-04, S3-05, S3-07
- [x] D-09b Dashboard dan laporan Excel membaca dari database; uji untuk profil, pipeline, injektor
- [x] D-10 Pasang Biome dan zod (disetujui pemilik 2026-12-09 lewat `CLAUDE.md`)

## Penulisan (dikerjakan belakangan, ruang kerja terpisah)

- [ ] W-01 Konfirmasi arah penelitian ke dosen capstone dan pembimbing skripsi
- [ ] W-02 Rumusan masalah, tujuan, dan batasan sesuai fokus ETL tahan perubahan format
- [ ] W-03 Cari dan verifikasi 3-5 jurnal penelitian terdahulu yang sejenis
- [ ] W-04 Bab I-III, ranpel, lalu Bab IV-V setelah ada hasil
- [ ] W-05 Baseline waktu manual dari wawancara; slide capstone

## Keputusan terbuka yang paling berpengaruh

Aturan kasus tepi (unit baru, hari kerja nol), asal setiap atribut laporan (cabang, tanggal aktivasi), K8 (nilai saja atau rumus hidup), tenggat dan penilaian capstone, siapa yang mengelola profil sumber, dan contoh perubahan format sumber yang nyata. Semuanya dicatat di `docs/keputusan_terbuka.md`.
