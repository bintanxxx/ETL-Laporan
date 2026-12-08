# Rekonsiliasi laporan sistem vs laporan jadi (S4-05, S4-06)

Data: **dummy** (`bun run dummy`), periode Juli 2026, sheet ALL. Jalankan: `bun run rekonsiliasi`
(hasil rinci di `out/rekonsiliasi_<periode>.json`). Baris dipasangkan lewat kolom ID, kolom lewat teks
header; angka dibandingkan dengan toleransi relatif 1e-9.

## Hasil

- Baris: 292 acuan, 292 sistem, semuanya berpasangan.
- **Akurasi sel: 8541/8760 = 97,50 %.**
- 100 %: ID, TOTAL TXN, AVG JAN–JUN, Q JAN–JUN (seluruh riwayat dan rumus kuadran cocok).

## Penjelasan setiap perbedaan

| Kolom | Cocok | Sebab | Golongan |
|---|---|---|---|
| WORKING DAYS, AVG JUL, JUL VS JUN | 273/292 | Dummy memakai hari operasi mesin (libur unit), sistem memakai hari kalender (asumsi K1/K2). Satu nilai beda menurun ke AVG, selisih, AVG JAN–JUL, % GROWTH, Q JUL. | asumsi (K1/K2) |
| AVG JAN–JUL, % GROWTH, Q JUL | 254–286/292 | Turunan dari WORKING DAYS di atas. | turunan |
| % GROWTH `#DIV/0!` vs kosong | — | Contoh jadi membiarkan galat Excel; sistem mengosongkan pembagian dengan nol (K6). | asumsi (K6) |
| STORE, KODE, NAMA LOKASI, CABANG, PROPINSI, KAB/KOTA | 1–8 baris | Unit baru Juli tidak ada di master/laporan lalu, sehingga atributnya kosong (K4). | sumber |
| No | 213/292 | Unit tanpa ritel (baris di atas) diurutkan ke akhir, nomor urut setelahnya bergeser satu. Akan cocok bila atribut lengkap. | turunan dari sumber |

Tidak ada perbedaan yang berasal dari kesalahan implementasi rumus: semua kolom yang dihitung dari data
yang sama di kedua sisi cocok 100 %. Jalur memori dan jalur database (`--db`) menghasilkan nilai yang sama
dalam toleransi 1e-9 (beda hanya pembulatan float8→numeric).

Bahan skripsi: tabel di atas langsung menjadi tabel hasil akurasi (Bab IV), dengan catatan bahwa angka ini
dari data dummy; akurasi pada data asli diukur ulang oleh pemilik secara lokal.
