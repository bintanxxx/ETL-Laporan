# Kamus data

Model data PostgreSQL untuk pipeline laporan ATM. Skema dibuat lewat migrasi bernomor di `sql/`. Setiap perubahan skema = berkas SQL baru + pembaruan dokumen ini.

## Gambaran

| Schema | Peran | Sifat isi |
|---|---|---|
| `staging` | Penampungan data sumber apa adanya + asal-usul | Sementara; diganti per periode |
| `dwh` | Data warehouse, skema bintang | Data bersih; fakta diganti per periode (idempoten) |
| `audit` | Jejak proses, drift, anomali | Append-only; tidak pernah dihapus oleh proses |
| `public.skema_migrasi` | Catatan migrasi + checksum | Dikelola runner `bun run migrate` |

```
                     dwh.dim_waktu
                          │
dwh.dim_ritel ── dwh.fact_kinerja_bulanan ── dwh.dim_wilayah
                          │
                     dwh.dim_atm            dwh.param_kuadran (berversi, dipakai view)

audit.run_log ──< audit.log_drift
              ──< audit.log_anomali
              ──< staging.baris_sumber
              ──< dwh.fact_kinerja_bulanan (run_id)
```

## Keputusan desain

| Keputusan | Alasan |
|---|---|
| Grain fakta = satu ATM pada satu bulan, kunci `(id_atm, id_waktu)` | Sama dengan satuan baris di laporan jadi; kunci unik mencegah data ganda |
| Ukuran aditif disimpan (`total_txn`, `hari_kerja`), rata-rata dan kuadran dihitung di view | Ukuran turunan tidak disimpan agar tidak bisa tidak sinkron; aturan cukup di satu tempat per implementasi |
| Ambang kuadran di tabel `param_kuadran` berversi per `berlaku_mulai` | Bila ambang berubah, bulan lampau tetap dihitung dengan aturan saat itu; angka tidak ditulis di SQL |
| `dim_atm` SCD tipe 1 (atribut ditimpa), wilayah/ritel juga disimpan di fakta | Sederhana; wilayah per bulan tetap terekam di fakta sebagai snapshot |
| Staging menyimpan nilai dalam JSONB | Tabel tidak perlu berubah saat profil sumber berubah; kolom tak dikenal masuk `atribut_tambahan` |
| Audit append-only, terpisah dari transaksi muat untuk kegagalan | Riwayat semua proses, termasuk yang gagal, tetap ada |
| Muat dalam satu transaksi; hapus lalu isi ulang per periode | Idempoten (tidak berganda) dan atomik (gagal = tidak ada yang berubah) |
| Kunci waktu `yyyymm` (misalnya 202608) | Mudah dibaca manusia dan diurutkan |
| Riwayat Jan..bulan lalu dari laporan bulan lalu disimpan sebagai `asal_data = 'riwayat_laporan'` | Sumber hanya memberi rata-rata, bukan total/hari kerja; dibedakan agar tidak dianggap setara hasil hitungan sistem, dan tidak menimpa baris hasil transaksi |

## audit

### audit.run_log
Satu baris per proses.

| Kolom | Tipe | Arti |
|---|---|---|
| run_id | text PK | Pengenal proses, `YYYY-MM-xxxxxxxx`; akhiran `-gagal` untuk catatan kegagalan muat |
| periode | integer | Periode laporan `yyyymm` |
| status | text | `berjalan`, `sukses`, `gagal` |
| mulai, selesai | timestamptz | Waktu proses (metadata, tidak dipakai untuk nilai laporan) |
| durasi_ms | integer | Lama pipeline |
| jumlah_unit, jumlah_anomali, jumlah_drift | integer | Ringkasan hasil |
| berkas | jsonb | Jalur berkas sumber yang dipakai |
| pesan | jsonb | Pesan proses (termasuk alasan gagal) |

### audit.log_drift
Perubahan format sumber yang terdeteksi saat membaca lewat profil (`src/profil.ts`).

| Kolom | Tipe | Arti |
|---|---|---|
| id | bigserial PK | |
| run_id | text FK | |
| profil, berkas, sheet | text | Di mana drift terjadi |
| jenis | text | `sheet_hilang`, `sheet_berganti_nama`, `header_pindah`, `kolom_hilang`, `kolom_baru`, `kolom_pindah`, `kolom_berganti_nama`, `perlu_konfirmasi` |
| kolom | text | Kolom profil atau header baru |
| kandidat | text | Teks header/sheet kandidat di berkas (bahan konfirmasi manusia; sql/006) |
| skor | numeric(5,4) | Kemiripan Dice 0..1 bila relevan |
| detail | text | Penjelasan untuk manusia |

### audit.log_anomali
Baris bermasalah yang tidak masuk fakta atau perlu perhatian.

| Kolom | Tipe | Arti |
|---|---|---|
| id | bigserial PK | |
| run_id | text FK | |
| berkas, sheet, baris | text, text, integer | Letak di Excel |
| jenis | text | Misalnya `identitas_kosong`, `total_bukan_angka`, `duplikat`, `tanggal_tidak_valid`, `ritel_di_provinsi`, `nama_tanpa_id`, `hari_kerja_nol`, `atribut_tidak_lengkap`, `unit_tidak_ada_transaksi` |
| kolom, nilai | text | Kolom dan nilai mentah bermasalah |
| keterangan | text | Penjelasan dan tindakan sistem |

### audit.metrik_kualitas
Metrik kualitas per berkas/sheet per proses (sql/006, BACKLOG S2-09).

| Kolom | Tipe | Arti |
|---|---|---|
| id | bigserial PK | |
| run_id | text FK | |
| profil, berkas, sheet | text | Sumber yang dibaca |
| baris_dibaca | integer | Baris data yang terbaca lewat profil |
| baris_valid | integer | Lolos validasi (masuk proses berikutnya) |
| baris_ditolak | integer | Ditolak validasi (kolom wajib kosong/tidak sah, duplikat) |
| jumlah_anomali, jumlah_drift | integer | Temuan pada sumber ini |
| kelengkapan | numeric(6,5) | Proporsi sel terisi pada kolom profil yang terpetakan |

## staging

### staging.baris_sumber
| Kolom | Tipe | Arti |
|---|---|---|
| id | bigserial PK | |
| run_id | text FK | Proses yang memuat |
| periode | integer | Periode laporan; staging periode ini diganti saat diproses ulang |
| profil | text | Profil sumber yang membaca (`config/profiles/*.yaml`) |
| berkas, sheet, baris | text, text, integer | Asal-usul (lineage) |
| nilai | jsonb | Nilai per kolom profil sebagai teks apa adanya (tanggal sebagai teks ISO `YYYY-MM-DD`) |
| atribut_tambahan | jsonb | Kolom yang tidak dikenal profil |

## dwh

### dwh.dim_waktu
| Kolom | Tipe | Arti |
|---|---|---|
| id_waktu | integer PK | `yyyymm` |
| tahun, bulan | smallint | |
| nama_bulan | text | `JAN`..`DES`, seperti header laporan |
| hari_dalam_bulan | smallint | |
| tanggal_acuan | date | Akhir bulan; acuan usia unit dan pemilihan versi `param_kuadran` |
| id_waktu_sebelum | integer | Bulan sebelumnya (untuk selisih dan growth) |

### dwh.dim_ritel
| Kolom | Tipe | Arti | Sumber |
|---|---|---|---|
| id_ritel | smallserial PK | | |
| kode | text unik | `RA`, `RB`, `RC` | laporan jadi, sheet ALL, kolom STORE |
| nama | text | Ritel A, B, C | `config/params.yaml` `ritel` |

### dwh.dim_wilayah
| Kolom | Tipe | Arti | Sumber |
|---|---|---|---|
| id_wilayah | serial PK | | |
| provinsi | text | | laporan jadi, kolom PROPINSI |
| kab_kota | text | | laporan jadi, kolom KAB/KOTA |
| cabang | text | | laporan jadi kolom CABANG; cadangan: master kolom CABANG |

| kode_provinsi, provinsi_baku | text | Hasil normalisasi terhadap referensi wilayah (sql/006) | `config/referensi/wilayah.csv` |
| kode_kab_kota, kab_kota_baku | text | Idem; kosong bila tidak dikenali (dicatat anomali) | `config/referensi/wilayah.csv` |

Unik `(provinsi, kab_kota, cabang)` dengan `NULLS NOT DISTINCT` (teks sumber). Rekap dikelompokkan menurut nama baku agar beda penulisan tidak memecah grup; teks sumber tetap dipakai di sheet ALL laporan.

### dwh.dim_atm
| Kolom | Tipe | Arti | Sumber |
|---|---|---|---|
| id_atm | bigint PK | ID ATM (kunci alami) | olahan ulang kolom A; laporan kolom ID; master kolom ID ATM |
| nama_atm | text | Nama pendek di berkas transaksi | olahan ulang kolom B |
| nama_lokasi | text | | laporan kolom NAMA LOKASI; cadangan master NAMA TOKO |
| kode_toko | text | | laporan kolom KODE; cadangan master KODE TOKO |
| tgl_aktivasi | date | | laporan TGL AKTIVASI; cadangan master TGL AKTIF MESIN, olahan ulang Tgl mulai operasi |
| id_ritel, id_wilayah | FK | Nilai terbaru | |
| run_terakhir | text | Proses terakhir yang memperbarui | |

### dwh.param_kuadran
| Kolom | Tipe | Arti |
|---|---|---|
| id | serial PK | |
| berlaku_mulai | date | Versi; dipilih nilai terbesar yang <= tanggal acuan bulan |
| urutan | smallint | Urutan naik |
| label | text | Bronze, Silver, Gold, Platinum |
| batas_bawah | numeric | Inklusif; NULL = tanpa batas |
| batas_atas | numeric | Eksklusif; NULL = tanpa batas |

Sumber nilai: `config/params.yaml` (`kuadran`, `kuadran_berlaku_mulai`, `kuadran_versi_lain`), yang diambil dari rumus `IFS` di laporan jadi sheet ALL kolom Q AVG.

### dwh.param_kelompok_usia
| Kolom | Tipe | Arti |
|---|---|---|
| urutan | smallint PK | |
| label | text unik | Misalnya `< 1 tahun` |
| batas_atas | integer | Usia (bulan) eksklusif; NULL = tanpa batas |

Sumber: `config/params.yaml` `kelompok_usia`; diisi ulang setiap muat (sql/006).

### dwh.fact_kinerja_bulanan
| Kolom | Tipe | Arti | Sumber |
|---|---|---|---|
| id_atm | bigint FK, PK | | |
| id_waktu | integer FK, PK | | |
| id_ritel, id_wilayah | FK | Snapshot bulan itu | |
| asal_data | text | `transaksi` atau `riwayat_laporan` | |
| hari_kerja | smallint | Untuk baris transaksi | asumsi sementara K1/K2 (`params.yaml` `hari_kerja`) |
| total_txn | bigint | Untuk baris transaksi | sheet Data AO bulan laporan, kolom di kanan "Total" |
| rata_per_hari_sumber | numeric | Untuk baris riwayat | laporan bulan lalu, kolom AVG <BLN> |
| run_id | text FK | | |
| sumber_baris | text | Lineage, misalnya `Data AO Aug 31 (2026)!57`; baris riwayat: `riwayat 2026-07` | |
| status_master | text | Status unit di master ATM (AKTIF/OUT) bulan itu; kosong bila ritel tanpa master (sql/006) | master kolom STATUS |

Constraint memastikan baris `transaksi` punya total dan hari kerja, dan baris `riwayat_laporan` punya rata-rata sumber.

### Views (sql/006)
- `dwh.v_kinerja_bulanan`: fakta + dimensi + `rata_per_hari` (total / hari kerja; riwayat memakai rata-rata sumber), `kuadran` (dari `param_kuadran` versi berlaku pada tanggal acuan bulan itu), `selisih` (kosong bulan lalu = 0, seperti Excel), `growth` (kosong bila bulan lalu kosong atau 0, K6), `usia_bulan` (DATEDIF "M" terhadap tanggal acuan), `kelompok_usia`, `status_unit` (MATI/BARU/AKTIF). Implementasi kedua aturan bisnis; diuji sama dengan `src/rules.ts` (`tests/db.test.ts`).
- `dwh.v_laporan_bulanan`: baris sheet ALL (hanya `asal_data = 'transaksi'`) + `avg_ytd` (rata-rata Jan..bulan itu, kosong diabaikan) dan `kuadran_ytd`.
- `dwh.v_rekap_provinsi`, `v_rekap_kab_kota`, `v_rekap_ritel`, `v_rekap_cabang`: jumlah unit, total transaksi, rata-rata per hari, rata-rata selisih, rata-rata growth per kelompok per bulan.
- `dwh.v_sebaran_kuadran`: jumlah unit per ritel per kuadran (termasuk `(tanpa kuadran)` untuk hari kerja 0).

## Batasan saat ini
- Dashboard belum membaca dari database (masih di memori).
- Riwayat bulan lampau memakai wilayah/ritel terkini sebagai pendekatan.
- Belum ada peran/hak akses database terpisah (satu pengguna `etl`).
