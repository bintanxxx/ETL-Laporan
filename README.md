# Laporan ATM ETL

Pipeline ETL dan data warehouse untuk mengotomasi laporan kinerja unit ATM yang sekarang disusun manual di Excel. Studi kasus anonim (PT X), berkas contoh disamarkan. Dipakai untuk capstone dan bahan skripsi.

Excel tidak diganti. Laporan keluaran tetap Excel berformat sama, tetapi prosesnya terotomasi, tervalidasi, dan tahan terhadap perubahan format berkas sumber.

## Fokus penelitian

Proses ETL yang tahan perubahan format sumber. Tiap berkas sumber dibaca lewat **profil sumber** (konfigurasi, bukan kode): sheet mana, header di mana, kolom mana berarti apa. Bila format berubah, sistem mendeteksi _schema drift_, mencatatnya, dan cukup profilnya yang disesuaikan. Laporan utama tetap; analisis tambahan dipilih pengguna dari **katalog analisis** yang sudah ditentukan.

## Alur

```
Excel sumber -> baca via profil sumber -> deteksi drift -> staging (teks apa adanya)
  -> validasi -> dwh (dimensi + fakta unit-bulan) -> transformasi SQL -> laporan Excel + dashboard
```

PostgreSQL 16 di Docker (hanya database). Aplikasi berjalan langsung di WSL dengan Bun dan TypeScript. Schema: `staging`, `dwh`, `audit`.

## Prasyarat (WSL Ubuntu)

- Bun (`bun --version`) dan Docker dengan Compose (`docker compose version`).
- Simpan proyek di folder ini

## Memulai

```bash
cp .env.example .env        # isi kata sandi dan PRIVATE_DIR
bun install
bun run db:up               # nyalakan PostgreSQL
bun test
```

Taruh tiga berkas contoh di `data/contoh/`: dua sumber dan satu laporan jadi (satu set yang konsisten, bulan yang sama). Folder `data/` tidak masuk git. Perintah lain (`migrate`, `run`, `report`, `dev`) tersedia setelah sprint terkait selesai (lihat `BACKLOG.md`).

## Demo cepat (prototipe, tanpa database)

```bash
bun install
bun run demo                # dashboard di http://localhost:3000 (data dummy dibuat & diproses otomatis)
```

Bila `localhost` tidak terbuka dari browser Windows, pakai IP WSL (`hostname -I`), misalnya `http://172.x.x.x:3000`. Port bisa diganti: `PORT=4000 bun run demo`.

Perintah lain:

| Perintah | Fungsi |
|---|---|
| `bun run dummy` | Buat data dummy di `data/contoh/` (lihat `docs/data_dummy.md`) |
| `bun run injeksi` | Salin dummy ke `data/injeksi/` dan suntikkan 11 kesalahan + `manifest.json` (lihat `docs/injektor.md`) |
| `bun run proses -- --periode 2026-08 [--dir data/injeksi]` | Jalankan pipeline dari terminal, tulis laporan ke `data/keluaran/` |
| `bun run evaluasi` | Recall deteksi pada `data/injeksi/` terhadap manifest (`out/evaluasi_recall.json`) |
| `bun run rekonsiliasi` | Akurasi sel laporan sistem vs laporan jadi dummy (`docs/rekonsiliasi.md`) |
| `bun run uji-waktu -- --n 1000,10000,100000 [--db]` | Uji waktu pipeline (`out/uji_waktu.json`) |
| `bun run uji-adaptasi` | Usaha adaptasi saat format berubah: hanya profil yang diubah (`out/uji_adaptasi.json`) |
| `bun run build` | Opsional: satu berkas program `dist/etl-dashboard` (dijalankan dari folder repo) |
| `bun test`, `bun run lint`, `bun run typecheck` | Uji, lint, dan cek tipe |

Halaman dashboard: **Riwayat** (audit.run_log, bila database terhubung), **Ringkasan**, **Rincian unit**, **Analisis** (dari katalog), **Audit** (run log, drift, anomali), **Rekonsiliasi** (hitungan sistem vs laporan jadi), **Evaluasi** (recall injektor), **Proses** (jalankan atau unggah tiga berkas `.xlsx`).

### Database (PostgreSQL di Docker)

```bash
bun run db:env              # buat .env dengan kata sandi acak (sekali saja)
bun run db:up               # nyalakan PostgreSQL 16 di 127.0.0.1:5434
bun run migrate             # terapkan sql/NNN_*.sql yang belum diterapkan
bun run proses -- --db      # proses periode dan muat ke staging, dwh, audit
bun run db:psql             # buka konsol SQL
```

Model data dan alasan desainnya: `docs/kamus_data.md`. Uji database (`tests/db.test.ts`) otomatis dilewati bila database belum menyala.

Bila `DATABASE_URL` di `.env` terhubung, dashboard memuat setiap proses sukses ke database; halaman Analisis (query dari daftar putih katalog), Riwayat, dan unduhan Excel membaca dari database. Tanpa database, dashboard tetap jalan di memori. Tanpa Docker, PostgreSQL 16 lewat apt juga bisa (isi `DATABASE_URL` sesuai). Berkas unggahan disimpan di `data/unggahan/` (tertimpa tiap unggah). Gunakan data dummy saja; data asli tidak boleh ditaruh di folder repo.

## Struktur

| Folder atau berkas             | Isi                                                                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `config/params.yaml`           | Parameter bisnis (ambang kuadran, aturan kasus tepi)                                                              |
| `config/katalog_analisis.yaml` | Daftar ukuran, pengelompokan, dan filter yang boleh dipilih pengguna                                              |
| `config/profiles/`             | Profil sumber generik tanpa nama asli                                                                             |
| `sql/`                         | Skema dan transformasi, berkas bernomor                                                                           |
| `src/`                         | Kode: `excel`, `profil`, `rules`, `pipeline`, `laporan`, `analisis`, `evaluasi`, `sumber`, `server` (dashboard)   |
| `scripts/`                     | Ekstraksi struktur berkas contoh dan injektor kesalahan                                                           |
| `tests/`                       | Pengujian `bun test`                                                                                              |
| `docs/`                        | Analisis berkas contoh, spesifikasi rumus, pemetaan sumber, kamus data, profil sumber, keputusan terbuka, privasi |
| `data/`                        | Lokal, tidak masuk git: `contoh/` (berkas contoh), `profil/` (profil yang memuat nama dari berkas)                |
| `BACKLOG.md`                   | Daftar pekerjaan dengan ceklis                                                                                    |
| `AGENTS.md`                    | Panduan AI agent                                                                                                  |

## Data dan privasi

Nama perusahaan ditulis PT X, ritel ditulis Ritel A, B, C. Berkas asli dan profil untuk data asli disimpan di luar repo (`PRIVATE_DIR`). Nama yang masih muncul di berkas contoh tidak boleh disalin ke kode, dokumen, uji, atau pesan commit. Baca `docs/privasi.md`.

## Evaluasi

Akurasi (kecocokan sel laporan terhadap contoh jadi), recall anomali dan drift yang disuntikkan, waktu satu siklus dibanding manual, reproduksibilitas, dan usaha adaptasi saat format sumber berubah.
# ETL-Capstone-Project
# ETL-Capstone-Project
