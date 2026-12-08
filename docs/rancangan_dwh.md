# Rancangan database dan data warehouse

Dokumen ini menjelaskan *mengapa* model data dibentuk seperti sekarang. Rincian kolom per tabel ada di [kamus_data.md](kamus_data.md); DDL ada di `sql/001`–`005`. Bila keduanya berbeda, `sql/` yang benar.

Diagram disimpan sebagai kode di [`docs/diagram/`](diagram/):

| Berkas | Isi | Cara membuka |
|---|---|---|
| `erd_dwh.dbml` | ERD lengkap tiga schema | dbdiagram.io (tempel) atau drawDB (Import → DBML). Bisa juga drawDB → Import from SQL → PostgreSQL dengan isi `sql/002`–`004` |
| `star_schema.mmd` | Star schema `dwh` | Pratinjau Mermaid di VS Code, atau Excalidraw → *Mermaid to Excalidraw* |
| `arsitektur_data.mmd` | Lapisan data dan alirannya | Sama seperti di atas |
| `alur_muat.mmd` | Alur muat per periode | Sama seperti di atas |

## 1. Kebutuhan informasi

DWH harus bisa menghasilkan laporan analisa transaksi bulanan dan analisis dari katalog. Pertanyaan yang dijawab:

| Pertanyaan | Ukuran | Dimensi |
|---|---|---|
| Berapa transaksi per hari tiap unit bulan ini? | rata-rata per hari | ATM, waktu |
| Unit mana Bronze/Silver/Gold/Platinum? | kuadran | ATM, waktu |
| Naik atau turun dibanding bulan lalu? | selisih, growth | ATM, waktu |
| Bagaimana kinerja per provinsi, kab/kota, cabang, ritel? | jumlah unit, total, rata-rata, sebaran kuadran | wilayah, ritel, waktu |
| Bagaimana menurut umur unit? | kelompok usia | ATM (tgl aktivasi), waktu |

Ukuran dan dimensi di atas diturunkan dari kolom laporan contoh jadi (lihat kamus data, kolom "Sumber").

## 2. Arsitektur lapisan data

Tiga schema dengan peran berbeda (diagram: `arsitektur_data.mmd`):

| Schema | Peran | Alasan dipisah |
|---|---|---|
| `staging` | Data sumber apa adanya + asal-usul (berkas, sheet, baris) | Jejak balik dari angka laporan ke sel Excel; tidak berubah walau profil berubah (JSONB) |
| `dwh` | Star schema, data bersih | Struktur yang dioptimalkan untuk laporan dan agregasi |
| `audit` | Run, drift, anomali | Bukti kualitas proses; append-only sehingga riwayat tidak hilang saat periode diproses ulang |

## 3. Model dimensional

### 3.1 Grain

**Satu unit ATM pada satu bulan**, kunci `(id_atm, id_waktu)`.
Alasan: satuan baris laporan jadi adalah unit-bulan, dan data sumber tidak memberi rincian harian per transaksi yang dibutuhkan laporan. Grain yang sama dengan laporan membuat rekonsiliasi sel per sel langsung.

### 3.2 Star schema

Satu tabel fakta, empat dimensi, satu tabel parameter (diagram: `star_schema.mmd`).

```mermaid
erDiagram
    dim_waktu   ||--o{ fact_kinerja_bulanan : id_waktu
    dim_atm     ||--o{ fact_kinerja_bulanan : id_atm
    dim_ritel   |o--o{ fact_kinerja_bulanan : id_ritel
    dim_wilayah |o--o{ fact_kinerja_bulanan : id_wilayah
```

Dipilih **star**, bukan snowflake: `dim_wilayah` sengaja dibuat datar (provinsi, kab/kota, cabang dalam satu tabel). Volume kecil (ribuan unit), query laporan lebih sederhana (satu join per dimensi), dan hierarki wilayah di sumber tidak selalu lengkap sehingga normalisasi ke tabel provinsi/kab-kota terpisah justru menambah kasus null.

### 3.3 Ukuran dan sifat aditif

| Ukuran | Disimpan / dihitung | Sifat | Konsekuensi agregasi |
|---|---|---|---|
| `total_txn` | disimpan | aditif | boleh dijumlah lintas ATM, wilayah, ritel |
| `hari_kerja` | disimpan | semi-aditif | boleh dijumlah lintas ATM, tidak bermakna dijumlah lintas bulan |
| `rata_per_hari` | dihitung di view | non-aditif | rekap memakai rata-rata atau Σtotal/Σhari, tidak dijumlah |
| `kuadran` | dihitung di view | kategori | dihitung (count), bukan dijumlah |
| `selisih`, `growth` | dihitung di view | non-aditif | rekap memakai rata-rata |
| `rata_per_hari_sumber` | disimpan (baris riwayat) | non-aditif | hanya untuk bulan lampau yang tidak punya total |

Prinsip: **ukuran dasar disimpan, ukuran turunan dihitung.** Dengan begitu rata-rata dan kuadran tidak bisa tidak sinkron dengan total, dan perubahan ambang kuadran tidak perlu memuat ulang fakta.

### 3.4 Dimensi

| Dimensi | Kunci | Perubahan atribut | Alasan |
|---|---|---|---|
| `dim_waktu` | `yyyymm` (kunci cerdas) | tetap | Terbaca manusia; `id_waktu_sebelum` mempermudah selisih/growth; `tanggal_acuan` menggantikan tanggal sistem (aturan 4) |
| `dim_atm` | ID ATM dari sumber (kunci alami) | SCD tipe 1 (ditimpa) | ID sudah stabil dan unik di semua berkas; riwayat wilayah/ritel tetap aman karena disalin ke fakta |
| `dim_wilayah` | surrogate | tetap; baris baru bila kombinasi baru | Kombinasi provinsi-kab/kota-cabang unik (`NULLS NOT DISTINCT`) |
| `dim_ritel` | surrogate, `kode` unik | ditimpa | Hanya tiga anggota; nama samaran dari `params.yaml` |

`id_ritel` dan `id_wilayah` disimpan **di fakta juga** (snapshot per bulan). Ini pengganti SCD tipe 2 yang lebih sederhana: bila unit pindah wilayah, bulan lama tetap terhitung di wilayah lama.

### 3.5 Parameter kuadran berversi

`param_kuadran` tidak terhubung lewat FK. View memilih versi dengan aturan: `berlaku_mulai` terbesar yang ≤ `tanggal_acuan` bulan itu. Nilainya disalin dari `config/params.yaml` setiap muat, sehingga ambang tetap punya satu sumber (aturan 3) dan bulan lampau tetap memakai ambang yang berlaku saat itu.

### 3.6 Dua asal data di fakta

| `asal_data` | Kapan | Kolom wajib (CHECK) |
|---|---|---|
| `transaksi` | bulan laporan, dihitung dari sheet transaksi | `total_txn`, `hari_kerja` |
| `riwayat_laporan` | bulan lampau, hanya rata-rata dari laporan bulan lalu | `rata_per_hari_sumber` |

Dibedakan agar angka hasil hitungan sistem tidak dicampur dengan angka salinan tanpa tanda, dan baris `transaksi` tidak tertimpa riwayat.

## 4. Rancangan pemuatan

Diagram: `alur_muat.mmd`. Implementasi: `src/db/muat.ts`.

1. Satu periode = **satu transaksi**. Bila ada error, ROLLBACK; isi DWH periode itu tetap versi lama (aturan 5).
2. **Idempoten:** staging dan fakta periode dihapus lalu diisi ulang; dimensi di-*upsert* (`ON CONFLICT`). Proses dua kali = hasil sama, bukan ganda.
3. **Urutan:** dimensi dulu, fakta kemudian, agar FK selalu terpenuhi.
4. **Kegagalan tetap tercatat:** catatan `run_log` gagal ditulis di transaksi terpisah setelah rollback, supaya tidak ikut terhapus.
5. **Lineage:** setiap baris fakta membawa `run_id` dan `sumber_baris` (sheet!baris).

## 5. Transformasi di view

`dwh.v_kinerja_bulanan` adalah implementasi kedua aturan bisnis (yang pertama `src/rules.ts`); keduanya diuji sama di `tests/db.test.ts`.

| Kolom | Rumus | Kasus tepi |
|---|---|---|
| `rata_per_hari` | `total_txn / hari_kerja`; baris riwayat: `rata_per_hari_sumber` | hari kerja 0 → kosong |
| `kuadran` | label `param_kuadran` versi berlaku, `batas_bawah ≤ x < batas_atas` | x kosong → kosong |
| `selisih` | x − x bulan lalu | bulan lalu kosong dianggap 0 (sama dengan Excel) |
| `growth` | (x − x bulan lalu) / x bulan lalu | bulan lalu kosong atau 0 → kosong (K6 terbuka) |

`dwh.v_rekap_provinsi` meringkas per provinsi per bulan dan menjadi contoh pola agregasi untuk katalog analisis.

## 6. Integritas dan fisik

- **Constraint:** PK fakta `(id_atm, id_waktu)` mencegah duplikat; CHECK `asal_data` memastikan kolom wajib sesuai asal; CHECK nilai non-negatif untuk `total_txn` dan `hari_kerja`; FK ke semua dimensi dan `audit.run_log`.
- **Indeks:** fakta pada `id_waktu`, `id_wilayah`, `id_ritel` (filter dan pengelompokan katalog); audit pada `run_id` dan `jenis` (halaman audit dashboard).
- **Migrasi:** berkas SQL bernomor + checksum di `public.skema_migrasi`. Berkas lama tidak diedit agar skema di semua mesin bisa direproduksi.

## 7. Hal yang masih terbuka

- Hari kerja (K1, K2) dan growth unit baru (K6): lihat [keputusan_terbuka.md](keputusan_terbuka.md).
- Usia dan kelompok usia belum ada di view.
- Riwayat bulan lampau memakai wilayah/ritel terkini sebagai pendekatan.
