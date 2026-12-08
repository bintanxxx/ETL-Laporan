# AGENTS.md

Panduan untuk AI agent (Codex dan sejenisnya). Baca penuh sebelum mengubah apa pun. Pemilik proyek adalah mahasiswa Sistem Informasi; proyek ini untuk capstone dan skripsi, jadi setiap keputusan desain harus bisa dijelaskan secara tertulis.

## Tujuan

Mengotomasi laporan kinerja unit ATM yang sekarang disusun manual di Excel oleh satu operator. Excel tidak diganti: pipeline ETL dan data warehouse bekerja di belakang dan menghasilkan Excel berformat sama, plus dashboard. Perusahaan ditulis **PT X**, ritel **Ritel A, B, C**.

**Fokus penelitian:** proses ETL yang tahan perubahan format sumber, lewat profil sumber (konfigurasi), deteksi schema drift, validasi, dan audit. Laporan utama tetap; analisis tambahan dipilih pengguna dari katalog yang sudah ditentukan. Bukan alat BI bebas.

## Scope

**Di dalam:** membaca Excel sumber lewat profil sumber, mendeteksi schema drift dan anomali, staging, validasi, data warehouse unit-bulan, laporan analisa transaksi bulanan (Excel), analisis pilihan dari katalog, dashboard sederhana, berjalan lokal.

**Di luar:** otorisasi transaksi atau sistem ATM, alat BI bebas (kolom dan hitungan sembarang), hosting dan produksi, data asli perusahaan, machine learning, data streaming atau skala besar. Bila diminta sesuatu di luar daftar ini, tanyakan dulu. Penulisan laporan ilmiah dikerjakan di tempat lain; jangan menulisnya kecuali diminta.

## Berkas contoh (titik awal)

`data/contoh/` berisi tiga berkas Excel yang sudah disamarkan oleh pemilik: **dua sumber** dan **satu laporan jadi** (hasil dari dua sumber itu, bulan yang sama). Berkas ini boleh dibaca. Fungsinya:

1. Sumber pengetahuan struktur, rumus, dan hubungan antarberkas. Rumus dibaca dari sel contoh jadi (properti formula), bukan ditebak.
2. Target rekonsiliasi: laporan yang dihasilkan sistem dibandingkan dengan nilai sel di contoh jadi.
3. Bahan dasar injektor kesalahan (salinan yang diubah di titik terdaftar).

Tugas pertama adalah menganalisisnya (lihat `BACKLOG.md`, Sprint 1). Setiap aturan atau pemetaan yang ditulis harus bisa ditelusuri ke sheet dan sel di contoh. Hal yang tidak bisa dipastikan ditanyakan ke pemilik dan dicatat di `docs/keputusan_terbuka.md`. Jangan berasumsi.

## Aturan yang tidak boleh dilanggar

1. **Privasi.** Nama asli perusahaan, ritel, atau gerai yang mungkin masih muncul di berkas contoh (nama sheet, header, isi sel) tidak boleh disalin ke kode, dokumen, uji, nama berkas, atau pesan commit. Gunakan Ritel A, B, C. Profil sumber yang memuat nama dari berkas disimpan di `data/profil/` (diabaikan git); `config/profiles/` hanya berisi profil generik.
2. **Jangan membaca data asli.** Data asli dan profilnya ada di luar repo (`PRIVATE_DIR`). Jangan dibuka kecuali pemilik memintanya secara eksplisit.
3. **Satu sumber aturan bisnis.** Ambang kuadran dan aturan kasus tepi hanya di `config/params.yaml` (nilainya diambil dari rumus contoh jadi). Jangan menulis angka ambang di kode atau SQL.
4. **Tanpa tanggal sistem dalam perhitungan.** Fungsi menerima tanggal acuan sebagai argumen. Jangan memakai `new Date()` atau `CURRENT_DATE` untuk hasil laporan.
5. **Pemuatan idempoten per periode**, dalam satu transaksi. Memproses periode yang sama dua kali menggantikan, bukan menggandakan, dan kegagalan membatalkan perubahan.
6. **Baris bermasalah dan perubahan format tidak dibuang diam-diam.** Catat ke `audit.log_anomali` dan `audit.log_drift`.
7. **Nama kolom, tabel, atau ukuran dari konfigurasi atau input pengguna tidak boleh masuk SQL begitu saja.** Validasi terhadap daftar putih (katalog analisis, profil). Nilai memakai parameter terikat.
8. **Jangan mengarang referensi ilmiah.** Minta pemilik mencarinya atau tandai perlu verifikasi.
9. **Jangan commit atau push, dan jangan menambah dependensi** tanpa bertanya.

## Stack

- Runtime dan uji: **Bun** (`bun test`), **TypeScript strict** (tanpa `any`).
- Database: PostgreSQL 16 via Docker Compose (hanya database). Klien: `Bun.sql` bawaan (verifikasi versi Bun terpasang; bila belum memadai, gunakan `postgres`). Tanpa ORM; SQL ditulis langsung dengan parameter terikat.
- Excel: `exceljs` (baca nilai cache dan rumus; berkas besar dibaca dengan pembaca streaming; tulis laporan). Validasi: `zod`. Konfigurasi: `yaml`.
- Lint dan format: Biome. Dashboard awal: `Bun.serve` dengan HTML sisi server.
- Dependensi dijaga minimal; menambah lainnya wajib bertanya. Pencocokan teks kemiripan nama kolom ditulis sendiri.
- Hosting ditunda; semuanya berjalan lokal di WSL Ubuntu.

## Arsitektur

```
Excel -> profile (baca + deteksi drift) -> staging (teks, beserta berkas/sheet/baris/run_id)
  -> validate -> dwh (fakta unit-bulan + dimensi) -> sql transform -> report (Excel) + ui
```

- Schema: `staging` (apa adanya), `dwh` (dimensi, fakta, `param_kuadran` berversi), `audit` (`log_anomali`, `log_drift`, `run_log`).
- Grain fakta: satu unit ATM pada satu bulan, kunci unik (unit, periode). Model rinci didesain dari analisis berkas contoh dan ditulis di `docs/kamus_data.md` sebelum SQL dibuat.
- `src/rules.ts` ditulis baru dari `docs/spesifikasi_rumus.md`, test-first. SQL harus cocok dengannya pada data yang sama (dua implementasi saling menguji).
- Perubahan skema lewat berkas SQL baru bernomor di `sql/`; checksum mendeteksi perubahan berkas lama. Jangan mengedit berkas yang sudah diterapkan.

## Profil sumber (ringkas)

Satu berkas YAML per jenis sumber: id dan versi, aturan sheet, cara menemukan baris header, pemetaan kolom (alias, tipe, wajib atau tidak), toleransi. Pembaca membandingkan header berkas dengan profil dan mencatat drift: kolom hilang, baru, pindah, atau berganti nama. Kecocokan yang kurang meyakinkan membutuhkan konfirmasi manusia, tidak ditebak. Kolom tak dikenal disimpan di `atribut_tambahan` (JSONB), tidak dihitung. Spesifikasi: `docs/profil_sumber.md`.

## Katalog analisis (ringkas)

`config/katalog_analisis.yaml` mendaftar ukuran (misalnya jumlah unit, rata-rata per hari, selisih, pertumbuhan, sebaran kuadran), pengelompokan (provinsi, kab/kota, ritel, cabang, kuadran, kelompok usia), dan filter (periode, ritel, wilayah). Pengguna memilih dari daftar itu; query disusun dari daftar putih. Isi final ditentukan setelah analisis berkas contoh dan wawancara.

## Injektor kesalahan

`scripts/` memuat injektor yang menyalin berkas contoh lalu mengubah titik tertentu menurut daftar mutasi eksplisit (deterministik, tanpa acak): anomali (identitas kosong, total bukan angka, duplikat, hari kerja nol, nama ritel di kolom provinsi, tanggal tidak valid) dan drift (header pindah, kolom berganti nama, kolom hilang atau baru, sheet berganti nama). Tiap mutasi dicatat di manifest ground truth (berkas, sheet, baris, jenis). Manifest dipakai untuk menghitung recall.

## Perintah

```
bun install
bun run db:up | db:down | db:logs
bun test
bun run lint
bun run typecheck
```

`migrate`, `run`, `report`, `dev`, dan skrip lain ditambahkan sesuai sprint.

## Konvensi

- Fungsi aturan bisnis murni; nilai kosong adalah `null`.
- Nama tabel dan kolom huruf kecil dengan garis bawah (lihat `docs/kamus_data.md`). Ubah skema berarti perbarui kamus data.
- Rumus baru: tambah baris di `docs/spesifikasi_rumus.md` (dengan rujukan sheet dan sel contoh) dan uji yang mencakup batas dan kasus tepi.
- Perubahan kecil dan terarah. Jangan merombak struktur tanpa bertanya.
- Kata sandi dan jalur privat hanya lewat `.env` (tidak masuk git); `.env.example` tanpa nilai asli.

## Cara bekerja

1. Baca `BACKLOG.md`; ambil tugas belum tercentang berikutnya pada sprint aktif.
2. Untuk perubahan yang menyentuh lebih dari beberapa berkas, tulis rencana singkat dan tunggu konfirmasi.
3. Kerjakan; jalankan `bun test`, `bun run lint`, `bun run typecheck`; centang di `BACKLOG.md`; perbarui dokumen terkait.
4. Laporkan ringkas: apa yang berubah, bagaimana diuji, hal yang masih terbuka.

## Komunikasi dengan pemilik

- Bahasa Indonesia, santai tapi jelas. Satu langkah sekali.
- Jelaskan alasan tiap keputusan desain dalam satu atau dua kalimat (bahan skripsi).
- Di akhir tiap tahap, sebutkan bahan yang bisa masuk bab skripsi.
- Hal ambigu: tanya maksimal satu pertanyaan sekaligus.

## Evaluasi (jangan diubah tanpa diskusi)

- **Akurasi:** persentase sel laporan yang cocok dengan nilai di contoh jadi (cakupan sheet dan kolom dicatat).
- **Recall:** anomali dan drift yang disuntikkan, dicocokkan ke manifest.
- **Waktu:** menit per siklus dibanding baseline manual.
- **Reproduksibilitas:** dua kali proses menghasilkan keluaran dan isi fakta identik.
- **Adaptasi format:** waktu dan jumlah baris kode yang berubah saat format sumber berubah (target: hanya profil).
