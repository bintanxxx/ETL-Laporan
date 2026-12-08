# Injektor kesalahan dan evaluasi recall

Injektor menyuntikkan kesalahan yang diketahui ke **salinan** data dummy, supaya kemampuan deteksi sistem bisa diukur terhadap kunci jawaban (ground truth). Data asli tidak dipakai karena letak kesalahannya tidak diketahui.

## Cara kerja

```bash
bun run injeksi        # data/contoh/ -> data/injeksi/ + manifest.json
bun run proses -- --dir data/injeksi --out data/keluaran_injeksi
```

1. Tiga berkas dummy disalin ke `data/injeksi/` dengan nama yang sama.
2. Titik tertentu diubah menurut daftar mutasi eksplisit di `scripts/injeksi.ts`. Tanpa acak: hasilnya sama setiap kali dijalankan.
3. Tiap mutasi dicatat di `data/injeksi/manifest.json`: id, kategori (anomali/drift), berkas, sheet, baris, jenis, dan jenis deteksi yang dianggap cocok.
4. `src/evaluasi.ts` mencocokkan anomali dan drift hasil pipeline dengan manifest. Anomali cocok bila berkas, sheet, baris, dan jenisnya sama. Drift cocok bila berkas dan jenisnya sama (dan kolomnya, bila disebut).
5. **Recall** = mutasi terdeteksi / seluruh mutasi, dihitung terpisah untuk anomali, drift, dan total. Hasilnya tampil di halaman **Evaluasi** dashboard.

## Daftar mutasi (periode 2026-08)

| ID | Kategori | Berkas / sheet | Perubahan | Deteksi yang diharapkan |
|---|---|---|---|---|
| M01 | anomali | transaksi / Data AO Aug, baris 5 | Nama ATM dikosongkan | `identitas_kosong` |
| M02 | anomali | transaksi / Data AO Aug, baris 8 | Total transaksi diisi teks | `total_bukan_angka` |
| M03 | anomali | transaksi / Data AO Aug, baris 12 | Nama ATM baris 11 disalin | `duplikat` |
| M04 | drift | transaksi / Data AO Aug | Header `Total` -> `Totals` | `kolom_berganti_nama` |
| M05 | anomali | transaksi / olahan ulang, baris 20 | Tanggal `31/02/2026` | `tanggal_tidak_valid` |
| M06 | anomali | laporan lalu / ALL, baris 10 | `Ritel B` di kolom PROPINSI | `ritel_di_provinsi` |
| M07 | anomali | laporan lalu / ALL, baris 15 | ID baris 14 disalin | `duplikat` |
| M08 | drift | laporan lalu / ALL | Header `TGL AKTIVASI` -> `TGL AKTIF` | `perlu_konfirmasi` (atau `kolom_berganti_nama`) |
| M09 | drift | laporan lalu / ALL | Kolom baru `CATATAN` | `kolom_baru` |
| M10 | drift | master | Sheet berganti nama | `sheet_berganti_nama` |
| M11 | drift | master | Dua baris disisipkan di atas header | `header_pindah` |

Hasil pada 2026-12-02: **11/11 terdeteksi (recall 100%)**, dan laporan tetap dihasilkan tanpa mengubah kode.

## Ambang kemiripan

Pemetaan nama kolom/sheet yang berubah memakai kemiripan Dice berbasis bigram (`src/excel.ts`). Ambangnya ada di tiap profil (`toleransi`): skor >= 0,85 dipetakan otomatis dan dicatat sebagai drift; 0,6 sampai 0,85 dicatat `perlu_konfirmasi` dan **tidak** dipetakan sampai dikonfirmasi manusia; di bawah 0,6 dianggap kolom hilang + kolom baru. Nilai ambang ini pilihan awal dan perlu dibahas atau diuji sensitivitasnya.

## Keterbatasan

- Daftar mutasi masih sedikit dan belum mencakup hari kerja nol, kolom wajib hilang, atau sheet wajib hilang (kasus gagal aman).
- Recall 100% pada mutasi yang dirancang sendiri belum berarti sistem menangkap semua perubahan nyata. Perlu ditambah contoh perubahan format yang benar-benar pernah terjadi (lihat K1 di `docs/keputusan_terbuka.md`).
- Presisi (deteksi palsu) belum dihitung.
- Uji otomatis bahwa injektor mengubah tepat titik yang tercatat (BACKLOG S2-11) belum ada.
