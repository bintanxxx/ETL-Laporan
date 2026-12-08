# Keputusan terbuka

Daftar pertanyaan untuk operator laporan (bapak) yang tidak bisa dipastikan dari berkas contoh. Tiap butir memuat apa yang sudah diketahui, pertanyaannya, dan dampaknya bagi sistem. Jawaban dicatat di kolom **Jawaban** beserta tanggal; setelah dijawab, aturan terkait dipindahkan ke `config/params.yaml`, profil sumber, atau `docs/spesifikasi_rumus.md`.

Nama samaran: perusahaan **PT X**, ritel **Ritel A, B, C**. Berkas disebut menurut perannya:

- **berkas transaksi**: workbook transaksi bulanan seluruh unit (sangat lebar, banyak sheet);
- **mentahan**: workbook perantara, satu sheet per ritel, berisi VLOOKUP ke berkas transaksi;
- **laporan jadi**: workbook analisa transaksi bulanan (keluaran yang ditiru sistem);
- **toko nasional**: daftar toko Ritel A (kode toko, cabang, provinsi, kab/kota);
- **master ATM**: daftar ATM aktif dan out.

Status: `terbuka`, `asumsi` (dipakai sementara oleh sistem, nilainya di config), `dijawab`, `ditunda`.

---

## K1. Kolom mana yang benar untuk Working Days dan Total TXN

- **Diketahui:** mentahan mengambil Working Days dan Total TXN lewat `VLOOKUP(ID, ..., 140, ...)` dan `VLOOKUP(ID, ..., 413, ...)` ke sheet "Record WL (tanpa adjust WD)" di berkas transaksi. Sheet itu sudah tidak ada; yang ada sekarang "Record WL (Realtime)" (733 kolom). Di sheet Realtime, kolom 140 (EJ) berada di blok "Day" bulan Jul dengan nilai sekitar 200 (terlalu besar untuk hari kerja), dan kolom 413 (OW) berisi `SUMIF` per Group (rekap, bukan nilai per unit). Jadi nomor kolom lama tidak berlaku di sheet baru.
- **Pertanyaan:** saat menyusun laporan bulan ini, sheet dan kolom mana yang Bapak pakai untuk hari kerja dan total transaksi per unit? Apakah nomor kolom di VLOOKUP diubah manual tiap bulan?
- **Dampak:** menentukan pemetaan kolom di profil sumber berkas transaksi. Kasus ini juga contoh nyata schema drift (sheet berganti nama, kolom bergeser) untuk evaluasi.
- **Status:** asumsi (2026-12-09). **Asumsi:** hari kerja = hari kalender sejak aktivasi sampai akhir bulan; total TXN = kolom Total sheet Data AO. Letak: `params.yaml` `hari_kerja`, profil transaksi. **Jawaban:**

## K2. Arti "tanpa adjust WD" dan "Realtime"

- **Diketahui:** nama sheet lama menyiratkan ada versi hari kerja yang disesuaikan (adjusted) dan yang tidak.
- **Pertanyaan:** apa beda keduanya? Hari kerja di laporan memakai versi yang mana?
- **Dampak:** rata-rata per hari = total / hari kerja, jadi pilihan ini langsung mengubah kuadran.
- **Status:** asumsi (2026-12-09). **Asumsi:** sama dengan K1 (versi tanpa penyesuaian). Letak: `params.yaml` `hari_kerja.metode`. **Jawaban:**

## K3. Sheet mana yang selalu ada setiap bulan

- **Diketahui:** berkas transaksi punya puluhan sheet (snapshot bulanan, rekap batch, data tidak aktif). Nama sheet ikut berubah (contoh K1, juga sheet "Data AO <bulan> <tanggal> (<tahun>)").
- **Pertanyaan:** sheet mana yang wajib ada tiap bulan, dan pola nama mana yang tetap? Siapa yang membuat atau mengganti nama sheet?
- **Dampak:** aturan pencarian sheet di profil sumber (nama tetap, pola, atau dipilih manusia).
- **Status:** asumsi (2026-12-09). **Asumsi:** sheet dicari lewat pola nama di profil; nama mirip dipakai otomatis bila skor tinggi dan dicatat sebagai drift, selebihnya perlu konfirmasi. Letak: `config/profiles/*.yaml`. **Jawaban:**

## K4. Sumber provinsi dan kab/kota

- **Diketahui:** toko nasional memuat Propinsi dan Kab/Kota (huruf besar) untuk Ritel A, dihubungkan lewat kode toko. Untuk Ritel B dan C belum ada sumber yang jelas.
- **Pertanyaan:** dari mana wilayah Ritel B dan C diambil? Bila toko nasional dan laporan bulan lalu berbeda, mana yang dipercaya?
- **Dampak:** dimensi wilayah dan normalisasi (BACKLOG S2-08, S1-10).
- **Status:** asumsi (2026-12-09). **Asumsi:** wilayah dari laporan bulan lalu; master ATM hanya memuat Ritel A (unit baru dari master diberi kode RA); unit baru tanpa sumber wilayah dibiarkan kosong. Letak: `params.yaml` `master.ritel_kode`, `wilayah`. **Jawaban:**

## K5. Pencocokan nama ke ID

- **Diketahui:** sheet transaksi memakai nama ATM pendek, laporan dan master memakai nama lokasi atau toko. Penghubung yang aman adalah ID ATM.
- **Pertanyaan:** apakah setiap baris di semua sumber pasti punya ID? Bila ada yang hanya bernama, bagaimana Bapak mencocokkannya sekarang?
- **Dampak:** baris tanpa ID dicatat sebagai anomali dan tidak ditebak (AGENTS.md aturan 6); perlu tahu seberapa sering terjadi.
- **Status:** asumsi (2026-12-09). **Asumsi:** nama tidak ditebak ke ID; baris tanpa padanan dicatat anomali `nama_tanpa_id`. **Jawaban:**

## K6. Aturan unit baru

- **Diketahui:** unit yang baru aktif tidak punya nilai bulan sebelumnya, sehingga % growth di Excel menjadi `#DIV/0!`.
- **Pertanyaan:** unit baru (aktif bulan ini atau bulan lalu) ditampilkan bagaimana: dikosongkan, ditulis "BARU", atau dibiarkan error? Apakah dihitung dalam rata-rata dan sebaran kuadran?
- **Dampak:** aturan kasus tepi di `config/params.yaml` dan SQL selisih/pertumbuhan (S3-05).
- **Status:** asumsi (2026-12-09). **Asumsi:** % growth unit baru dikosongkan, unit tetap dihitung dalam rata-rata dan sebaran. Letak: `params.yaml` `unit_baru.growth` (`kosong`/`div0`). **Jawaban:**

## K7. Hari kerja nol atau kurang dari sebulan

- **Diketahui:** pembagian total / hari kerja gagal bila hari kerja nol; unit dengan hari kerja sebagian juga ada.
- **Pertanyaan:** unit dengan hari kerja nol dimasukkan ke kuadran apa (atau dikeluarkan)? Apakah unit dengan hari kerja sedikit diberi catatan?
- **Dampak:** validasi (S2-07) dan aturan kuadran (`src/rules.ts`).
- **Status:** asumsi (2026-12-09). **Asumsi:** rata-rata dan kuadran dikosongkan, unit tetap tampil, dicatat anomali `hari_kerja_nol`. Letak: `params.yaml` `hari_kerja_nol`. **Jawaban:**

## K8. Nilai saja atau rumus hidup di laporan Excel

- **Diketahui:** laporan jadi memakai rumus (`AVERAGE`, `IFS`, `SUM`, selisih, % growth).
- **Pertanyaan:** apakah penerima laporan perlu rumus yang masih hidup (bisa diedit), atau cukup nilai?
- **Dampak:** penulis Excel (S4-04). Nilai saja lebih mudah direproduksi; rumus hidup lebih mirip kebiasaan sekarang.
- **Status:** asumsi (2026-12-09). **Asumsi:** rumus hidup beserta nilai cache (mirip kebiasaan sekarang); mode `nilai` tersedia. Letak: `params.yaml` `laporan.mode`. **Jawaban:**

## K9. Tanggal acuan USIA

- **Diketahui:** kolom USIA di laporan jadi memakai `DATEDIF(..., TODAY())`, sehingga nilainya berubah tergantung hari berkas dibuka.
- **Pertanyaan:** usia seharusnya dihitung sampai tanggal berapa: akhir bulan laporan, tanggal laporan dikirim, atau hari ini?
- **Dampak:** sistem tidak memakai tanggal sistem (AGENTS.md aturan 4); perlu tanggal acuan yang disepakati. Akan ada selisih yang wajar saat rekonsiliasi dengan laporan jadi.
- **Status:** asumsi (2026-12-09). **Asumsi:** akhir bulan laporan. Letak: `params.yaml` `usia.acuan`. **Jawaban:**

## K10. Isi bulan berjalan di sheet olahan

- **Diketahui:** sheet olahan berisi rata-rata transaksi per hari per bulan; untuk bulan laporan, nilainya diduga dihitung dari sheet "Data AO".
- **Pertanyaan:** apakah bulan laporan diisi dari "Data AO", dari Record WL, atau diketik manual?
- **Dampak:** menentukan sumber kebenaran total transaksi bulan berjalan (berkaitan dengan K1).
- **Status:** asumsi (2026-12-09). **Asumsi:** riwayat AVG diambil dari laporan bulan lalu, cadangan sheet olahan ulang; bulan laporan dihitung dari Data AO. Letak: `params.yaml` `riwayat.sumber`. **Jawaban:**

## K11. Contoh perubahan format yang pernah terjadi

- **Pertanyaan:** dalam setahun terakhir, perubahan apa yang pernah terjadi pada berkas sumber (sheet berganti nama, kolom ditambah, header pindah)? Berapa lama Bapak menyesuaikannya?
- **Dampak:** dasar skenario injektor kesalahan dan baseline evaluasi "adaptasi format".
- **Status:** ditunda (butuh wawancara pemilik; skenario injektor memakai daftar AGENTS.md). **Jawaban:**

## K12. Waktu penyusunan manual

- **Pertanyaan:** berapa lama satu siklus laporan bulanan disusun manual, dan langkah mana yang paling lama?
- **Dampak:** baseline evaluasi waktu (BACKLOG W-05, S5-08).
- **Status:** ditunda (butuh wawancara pemilik; baseline waktu manual). **Jawaban:**

---

## Asumsi sementara di prototipe demo (2026-12-02)

Agar prototipe bisa berjalan, beberapa butir yang masih terbuka diberi asumsi sementara. Semuanya ada di `config/params.yaml` atau profil, bukan di kode, dan harus diganti setelah dijawab.

| Butir | Asumsi sementara | Letak | Dampak yang terlihat |
|---|---|---|---|
| K1, K2 | Hari kerja = hari kalender sejak tanggal aktivasi (bila aktif di bulan itu) sampai akhir bulan | `params.yaml` `hari_kerja` | Rekonsiliasi Juli: hari kerja cocok sekitar 93%; selisih dari mesin yang libur di tengah bulan |
| K5 | Baris transaksi yang namanya tidak ada di `olahan ulang` tidak ditebak ID-nya; dicatat sebagai anomali `nama_tanpa_id` | `src/pipeline.ts` | 8 unit baru Agustus (dummy) tidak masuk laporan |
| K6 | % growth unit tanpa nilai bulan lalu dikosongkan (bukan `#DIV/0!`) | `params.yaml` `unit_baru.growth` | Kolom % GROWTH kosong untuk unit baru |
| — | Kelompok usia: < 1 th, 1-3 th, 3-5 th, > 5 th | `params.yaml` `kelompok_usia` | Pengelompokan di halaman Analisis |
