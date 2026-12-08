# Pemetaan kolom sumber ke laporan (S1-04)

Nama kolom kanonik (kiri) dipakai di staging, fakta, dan kode. Alias dan posisi ada di
`config/profiles/*.yaml`; bila header sumber berubah, yang diubah profil, bukan kode.

| Kolom laporan (ALL) | Kanonik | Sumber utama | Cadangan | Catatan |
|---|---|---|---|---|
| STORE | `ritel_kode` | laporan bulan lalu (`STORE`) | master ATM → `params.master.ritel_kode` | K4 |
| ID | `id_atm` | laporan lalu / olahan ulang / master (`ID ATM`) | — | kunci penghubung (K5) |
| KODE | `kode_toko` | laporan lalu (`KODE`) | master (`KODE TOKO`) | |
| NAMA LOKASI | `nama_lokasi` | laporan lalu | master (`NAMA TOKO`) | |
| CABANG | `cabang` | laporan lalu | master (`CABANG`) | |
| TGL AKTIVASI | `tgl_aktivasi` | laporan lalu | master (`TGL AKTIF MESIN`), olahan (`Tgl mulai operasi`) | |
| USIA | turunan | R7 | | |
| PROPINSI, KAB/KOTA | `provinsi`, `kab_kota` | laporan lalu | — | dinormalisasi ke `config/referensi/wilayah.csv` |
| WORKING DAYS | `hari_kerja` | dihitung (R8) | | K1/K2 |
| TOTAL TXN | `total_txn` | transaksi, sheet `Data AO <Bln> …`, kolom `Total` | | baris dihubungkan via nama ATM → ID dari olahan ulang |
| AVG &lt;bulan lampau&gt; | `avg:<BLN TAHUN>` | laporan lalu (`AVG <BLN>`) | olahan ulang (seri avg) | K10 |
| AVG bulan laporan, Q, selisih, growth | turunan | R1, R3–R6 | | |

Kolom sumber yang tidak dikenal profil disimpan di `atribut_tambahan` (JSONB) dan dicatat sebagai drift
`kolom_baru`, tidak dihitung.
