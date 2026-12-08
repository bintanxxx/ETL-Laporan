# Data dummy (sintetis)

Data dummy meniru **struktur** berkas asli (nama sheet, letak header, nama kolom, bentuk rumus) tanpa memuat isi asli. Dipakai untuk pengembangan, pengujian, demo, dan seluruh angka evaluasi di skripsi. Data asli hanya dipakai di komputer pemilik lewat `PRIVATE_DIR`.

## Cara membuat

```bash
bun run dummy                       # 300 unit, seed 20260831, keluaran di data/contoh/
bun run dummy -- --unit 10000       # lebih banyak unit (uji waktu)
bun run dummy -- --seed 7           # set data lain yang tetap konsisten
bash scripts/cek_dummy.sh           # typecheck, cek determinisme, intip isi
```

Keluaran ada di `data/contoh/` (tidak masuk git).

## Berkas yang dihasilkan

| Berkas | Meniru | Isi |
|---|---|---|
| `dummy_transaksi_2026-08.xlsx` | berkas transaksi bulanan | `olahan ulang`: ID, nama ATM, batch, tanggal mulai operasi, rata-rata transaksi per hari per bulan sejak Jan 2024 (blok per tahun, diakhiri kolom `Average` berumus). `Data AO July 31 (2026)` dan `Data AO Aug 31 (2026)`: transaksi per blok tanggal (1-2, 3-4, ..., 31). Tiap blok berisi pasangan kolom [nama ATM, jumlah], ditutup kolom `Total` berumus `SUM`. |
| `dummy_master_atm.xlsx` | daftar ATM aktif dan out | Judul di baris 1, header 35 kolom di baris 5, data mulai baris 6. Kolom yang terisi: cabang, kode toko, nama toko, status, posisi ATM, tanggal aktif mesin, ID ATM. Hanya Ritel A, seperti aslinya. |
| `dummy_laporan_2026-07.xlsx` | laporan jadi bulan lalu, sheet `ALL` | Header di baris 1, data mulai baris 3. Rumus `AVERAGE`, kuadran `IFS`, `SUM(total/hari kerja)`, selisih, dan % growth ditulis bersama nilai cache-nya. Dipakai sebagai sumber riwayat. |
| `dummy_ringkasan.json` | (tidak ada) | Jumlah unit per ritel, unit baru, unit mati, unit dengan hari kerja kurang, sebaran kuadran |

## Hubungan antarberkas (meniru aslinya)

- Berkas transaksi memakai **nama ATM pendek** (huruf besar, maksimal 20 karakter, misalnya `ATM RA MELATI 31`).
- Laporan dan master memakai **nama lokasi/toko** (misalnya `Ritel A Melati 31`).
- Penghubungnya adalah **ID ATM**: `olahan ulang` (ID ↔ nama ATM), master (ID ↔ nama toko), laporan (ID).

Ini disengaja: pipeline harus menangani kunci nama di sheet transaksi, sama seperti pada data asli.

## Cara data dibangkitkan

- **Pembangkit acak ber-seed** (mulberry32). Seed yang sama selalu menghasilkan isi yang identik. Metadata workbook juga diset tetap. Pengecekan dilakukan pada isi tiap entri `.xlsx`, karena stempel waktu arsip zip selalu berubah.
- **Ritel:** Ritel A 60%, Ritel B 30%, Ritel C 10%.
- **Wilayah:** nama provinsi dan kab/kota publik. Cabang dibuat sebagai nama kota induk.
- **Nama lokasi:** gabungan kata umum yang dipilih acak. Tidak ada nama toko asli.
- **Tingkat transaksi:** tiap unit punya tingkat dasar log-normal (median sekitar 30 transaksi per hari), ditambah pola musiman ringan dan derau 12% per bulan. Transaksi harian dibangkitkan dengan distribusi Poisson.
- **Kasus tepi yang sengaja ada:**
  - unit yang baru aktif di bulan lalu dan di bulan laporan;
  - unit mati (0 transaksi) mulai bulan tertentu, berstatus `OUT` di master;
  - unit dengan hari kerja kurang dari jumlah hari dalam bulan;
  - unit tanpa nilai bulan sebelumnya, sehingga % growth menjadi `#DIV/0!` seperti di Excel.
- **Ambang kuadran** dibaca dari `config/params.yaml`. Rumus `IFS` di laporan dummy disusun dari parameter itu.

Data dummy ini sendiri **bersih** (tanpa kesalahan yang disuntikkan). Kesalahan dibuat oleh injektor (`bun run injeksi`) di atas salinan berkas ini, di `data/injeksi/`; lihat `docs/injektor.md`.

## Perbedaan yang disadari dengan berkas asli

- Berkas transaksi asli punya sekitar 40 sheet (snapshot bulanan sejak 2024, rekap per batch, data tidak aktif). Dummy hanya memuat sheet yang diduga dipakai untuk laporan bulanan.
- `USIA` di laporan asli memakai `DATEDIF(..., TODAY())`. Dummy menulis nilai terhadap tanggal acuan akhir bulan (aturan: tanpa tanggal sistem).
- Riwayat di `olahan ulang` dimulai Jan 2024, tidak sejak 2015.
- **Sel rumus bernilai 0 ditulis sebagai angka 0 tanpa rumus.** Pustaka `exceljs` tidak menyimpan nilai cache rumus bila hasilnya 0, sehingga sel itu terbaca kosong (misalnya total unit mati). Di berkas asli Excel selalu menyimpan nilai cache, jadi ini hanya keterbatasan pembuat dummy. Laporan keluaran sistem memakai `fullCalcOnLoad` agar Excel menghitung ulang rumus saat dibuka.
- Isi `olahan ulang` untuk bulan laporan dibiarkan kosong (dihitung dari `Data AO`). Perlu dipastikan dengan pemilik (lihat `docs/keputusan_terbuka.md`).
