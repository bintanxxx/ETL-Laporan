# Rencana kerja malam (2026-12-08 s.d. 2026-12-10 08:00 WIB)

Dasar: izin di `CLAUDE.md` (mode kerja malam). Data hanya dummy (`bun run dummy`). Keputusan K1–K8 diisi asumsi di `docs/keputusan_terbuka.md`, nilainya di `config/`.

## Kondisi awal

- Prototipe demo berjalan di memori: profil + drift, validasi, fakta, laporan Excel, katalog, dashboard, injektor (11 mutasi).
- PostgreSQL: migrasi 001–005, pemuat idempoten, uji idempoten/rollback/view = rules.ts.
- Belum ada: `biome.json` (lint gagal), skema zod, uji profil/pipeline/injektor, laporan dan dashboard dari database, dokumen analisis/spesifikasi/pemetaan/privasi.
- Lingkungan cloud: Docker tidak ada; PostgreSQL 16 dipasang langsung (port 5432), `.env` dibuat lokal.

## Urutan (sesuai prioritas di CLAUDE.md)

1. **Fondasi**: `biome.json`, lint hijau, rencana ini. (S0-01, S0-02, S0-05, D-10)
2. **Konfigurasi tervalidasi**: skema zod untuk `params.yaml`, profil, katalog; aturan di `rules.ts` dilengkapi test-first; `docs/spesifikasi_rumus.md`. (S1-08, S1-09, S1-04, S2-01)
3. **Pembaca dan profil**: pembaca workbook (biasa + streaming untuk berkas besar), pemeta kolom, drift, konfirmasi pemetaan manusia; uji per jenis drift. (S2-02 s.d. S2-05)
4. **Staging, validasi, normalisasi wilayah**: validasi zod + lintas baris; referensi wilayah publik; metrik kualitas per berkas. (S2-06 s.d. S2-09, S1-10)
5. **DWH dan SQL**: migrasi baru untuk usia, kelompok usia, parameter aturan, view rekap (provinsi, kab/kota, ritel, cabang, kuadran); uji silang SQL = rules.ts. (S3-01 s.d. S3-07)
6. **Laporan dari database**: laporan Excel dibaca dari view, sheet per ritel, K8, reproduksibilitas. (S4-01 s.d. S4-04, S4-07, D-09b)
7. **Rekonsiliasi** terhadap laporan jadi (dummy Juli) sel per sel. (S4-05, S4-06)
8. **Injektor dan recall**: mutasi diperluas, uji otomatis. (S2-10, S2-11)
9. **Katalog dan dashboard dari database**: pembangun query daftar putih, halaman lengkap. (S5-01 s.d. S5-06)
10. **Evaluasi**: waktu 1k/10k/100k, adaptasi format, laporan malam. (S5-07, S5-08, `docs/laporan_malam.md`)

Setiap tugas: `bun test`, `bun run lint`, `bun run typecheck`, centang backlog, commit (bahasa Indonesia), push ke `malam`.

## Prinsip yang dijaga

- Ambang dan aturan hanya di `config/params.yaml`; SQL membaca dari tabel parameter yang diisi dari berkas itu.
- Tanpa tanggal sistem dalam perhitungan; tanggal acuan = akhir bulan laporan.
- Dua implementasi aturan (TypeScript dan SQL) diuji sama.
- Nama kolom/ukuran dari konfigurasi atau pengguna hanya lewat daftar putih di kode.
- Tidak ada nama asli; hanya PT X dan Ritel A, B, C.
