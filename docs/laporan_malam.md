# Laporan kerja malam (2026-12-08 s.d. 2026-12-09)

Dikerjakan otonom di cloud dengan izin di `CLAUDE.md`. Semua angka di bawah dari **data dummy**
(`bun run dummy`); tidak ada data asli yang dibaca. Branch: `malam` (belum digabung ke `main`).

## Yang selesai

Pipeline ujung ke ujung berjalan dan teruji: **profil → drift → staging → validasi → dwh → laporan Excel → dashboard**.

| Bagian | Isi | Backlog |
|---|---|---|
| Fondasi | Biome (lint hijau), skema zod untuk `params.yaml`, profil, katalog | S0, S1-08/09, S2-01 |
| Pembaca dan profil | Pembaca workbook biasa + streaming (berkas besar), deteksi drift (kolom hilang/baru/pindah/berganti nama, sheet berganti nama, header pindah) dengan skor kemiripan bigram, konfirmasi manusia di `data/profil/konfirmasi.yaml` | S2-02..05 |
| Validasi dan wilayah | Validasi per baris dan lintas baris (duplikat), normalisasi provinsi/kab-kota ke referensi Kemendagri, metrik kualitas per berkas | S2-06..09, S1-10 |
| DWH | Migrasi `sql/006`: wilayah baku, status master, parameter kelompok usia, metrik kualitas, view kinerja/laporan/rekap; ambang kuadran berversi | S3 |
| Laporan Excel | Sheet ALL, per ritel, khusus Ritel A, rekap provinsi/kab-kota/ritel, audit; mode rumus hidup atau nilai (K8); dibaca dari DB (`bun run proses -- --db`) | S4-01..04, D-09b |
| Rekonsiliasi | Akurasi sel **97,50 %** terhadap laporan jadi dummy; tiap selisih dijelaskan (`docs/rekonsiliasi.md`) | S4-05/06 |
| Reproduksibilitas | Dua cetakan identik isinya; dua kali muat DB menghasilkan fakta identik (uji) | S4-07 |
| Injektor dan recall | 11 mutasi deterministik + manifest; **recall 100 %** (anomali dan drift), uji otomatis | S2-10/11 |
| Katalog | Pembangun query SQL dari daftar putih, nilai filter sebagai parameter terikat, uji injeksi SQL | S5-01/02 |
| Dashboard | Ringkasan, Rincian, Analisis (dari DB), Audit, Rekonsiliasi, Evaluasi, Proses (unggah), Riwayat run (DB), unduh Excel dari DB | S5-03..06 |
| Evaluasi | Uji waktu 1k/10k/100k, uji adaptasi format, satu berkas program | S5-07..09 |
| Dokumen | spesifikasi rumus, pemetaan sumber, analisis berkas contoh, rekonsiliasi, status asumsi K1–K12 | S1-02..04 |

Uji: 69 lulus (`bun test`), lint dan typecheck bersih.

## Cara menjalankan

```bash
bun install
bun run dummy                      # data dummy ke data/contoh/
bun run injeksi                    # salinan + 11 kesalahan ke data/injeksi/
bun run db:env && bun run db:up    # atau PostgreSQL 16 lokal; isi DATABASE_URL di .env
bun run migrate
bun run proses -- --periode 2026-08 --db   # pipeline + muat DB + laporan Excel dari DB
bun run demo                       # dashboard http://localhost:3000
bun run rekonsiliasi               # akurasi vs laporan jadi
bun run evaluasi                   # recall vs manifest
bun run uji-waktu -- --db          # waktu 1k/10k/100k
bun run uji-adaptasi               # usaha adaptasi format
bun test && bun run lint && bun run typecheck
```

## Asumsi yang diambil (semua di config, status `asumsi` di `docs/keputusan_terbuka.md`)

| Butir | Asumsi | Letak |
|---|---|---|
| K1/K2 | Hari kerja = hari kalender sejak aktivasi s.d. akhir bulan | `params.yaml hari_kerja` |
| K3 | Sheet dicari lewat pola; nama mirip skor tinggi dipakai otomatis + dicatat drift | profil |
| K4 | Wilayah dari laporan lalu; unit baru dari master diberi kode RA | `params.yaml master`, `wilayah` |
| K5 | Nama tidak ditebak ke ID; dicatat anomali | pipeline |
| K6 | % growth unit baru dikosongkan | `params.yaml unit_baru` |
| K7 | Hari kerja 0: rata-rata dan kuadran kosong, anomali | `params.yaml hari_kerja_nol` |
| K8 | Rumus hidup + nilai cache | `params.yaml laporan.mode` |
| K9 | USIA sampai akhir bulan laporan | `params.yaml usia` |
| K10 | Riwayat dari laporan lalu, cadangan olahan ulang | `params.yaml riwayat` |
| K11, K12 | Ditunda (butuh wawancara) | — |

## Hasil evaluasi (dummy)

- **Akurasi:** 8541/8760 sel = 97,50 % (sheet ALL, Juli). Semua kolom hasil rumus dari data yang sama cocok 100 %; selisih dari asumsi hari kerja (K1/K2), unit baru tanpa atribut (K4), dan `#DIV/0!` (K6).
- **Recall:** 11/11 mutasi terdeteksi (6 anomali, 5 drift).
- **Waktu:** lihat tabel di bawah (`out/uji_waktu.json`).
- **Reproduksibilitas:** isi dua cetakan identik; fakta identik setelah dua kali muat.
- **Adaptasi format:** kolom berganti nama yang perlu konfirmasi diselesaikan dengan 1 baris profil (alias), 0 baris kode.

| Unit | Baris transaksi | Buat dummy | Pipeline | Tulis Excel | Muat DB |
|---|---|---|---|---|---|
| 1.000 | 973 | 1,6 s | 1,0 s | 0,6 s | 0,5 s |
| 10.000 | 9.729 | 15,3 s | 7,7 s | 7,4 s | 3,6 s |
| 100.000 | — | tidak selesai dalam 30 menit | — | — | — |

Pipeline sampai 10 ribu unit tumbuh kira-kira linear. Uji 100 ribu **belum terukur**: generator data dummy
(`scripts/buat_dummy.ts`) tidak selesai dalam batas 30 menit, jadi pipeline-nya tidak sempat diuji. Hambatannya
di pembuat data, bukan di pipeline, tetapi itu belum dibuktikan.

## Yang belum selesai

- S5-07: ukuran 100 ribu unit belum terukur (generator dummy terlalu lambat; perlu dioptimalkan atau dijalankan lebih lama).
- Tugas pemilik: S0-04 (folder privat), S1-01 (berkas contoh asli), S1-05 (wawancara K1–K12), S1-06 (persetujuan model data), seluruh W-xx.
- S5-08: baseline waktu manual (butuh K12).
- Verifikasi rujukan sel dan analisis berkas pada berkas contoh **asli** (dokumen ditulis dari dummy).
- Referensi wilayah: `config/referensi/wilayah.meta.yaml` bertanda perlu verifikasi.

## Bahan bab skripsi

- **Bab III (metode/desain):** arsitektur staging–dwh–audit, profil sumber sebagai konfigurasi, skor kemiripan dua ambang (otomatis vs konfirmasi manusia), dua implementasi aturan yang saling menguji, daftar putih katalog.
- **Bab IV (hasil):** tabel akurasi per kolom (`docs/rekonsiliasi.md`), tabel recall per jenis mutasi (`out/evaluasi_recall.json`), tabel waktu 1k/10k/100k, hasil uji adaptasi (1 baris profil, 0 baris kode), uji reproduksibilitas.
- **Keterbatasan:** semua angka dari data dummy; asumsi K1–K10 menunggu konfirmasi.
