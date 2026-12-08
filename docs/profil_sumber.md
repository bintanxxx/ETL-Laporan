# Spesifikasi profil sumber

Profil sumber adalah berkas YAML yang menjelaskan **cara membaca satu jenis berkas/sheet sumber**. Inilah inti fokus penelitian: bila format sumber berubah, yang disesuaikan cukup profilnya, bukan kode. Skema divalidasi dengan zod (`src/konfigurasi.ts`, `SkemaProfil`); profil yang tidak sah ditolak saat dimuat dengan pesan yang menyebut letak kesalahannya.

Letak: `config/profiles/*.yaml` (generik, masuk git). Profil yang memuat nama dari berkas asli (misalnya nama sheet yang mengandung nama ritel) disimpan di `data/profil/` (tidak masuk git) dan dipakai dengan `dirProfil`.

## Struktur

| Kunci | Wajib | Arti |
|---|---|---|
| `id` | ya | Nama profil, huruf kecil dan garis bawah; sama dengan nama berkas |
| `versi` | ya | Bilangan bulat; dinaikkan setiap profil diubah (jejak adaptasi format) |
| `sheet.nama` | salah satu | Daftar nama sheet yang diterima (dibandingkan setelah normalisasi huruf/spasi) |
| `sheet.pola` | salah satu | Regex nama sheet; boleh memuat variabel `{bulan_en}`, `{tahun}` yang diisi pipeline |
| `header.baris` | ya | Baris header menurut profil |
| `header.cari_sampai` | ya | Baris terakhir yang diperiksa saat mencari header (deteksi header pindah) |
| `data_offset` | ya | Jarak baris data pertama dari baris header |
| `kolom[]` | ya | Kolom yang dipetakan (lihat di bawah) |
| `seri[]` | tidak | Kolom berulang, misalnya `AVG JAN`, `AVG FEB`; kunci staging `nama:<grup regex>`; `label_offset` menambahkan teks dari baris di bawah header (misalnya tahun) |
| `abaikan_pola[]` | tidak | Regex header yang sengaja tidak dipakai (tidak dicatat sebagai kolom baru) |
| `kunci[]` | tidak | Kolom yang nilainya harus unik (cek duplikat lintas baris) |
| `toleransi.otomatis` | ya | Skor kemiripan minimum untuk pemetaan otomatis |
| `toleransi.konfirmasi` | ya | Skor minimum untuk diajukan ke manusia; harus ≤ `otomatis` |

### Kolom

| Kunci | Arti |
|---|---|
| `nama` | Nama kolom standar di sistem (dipakai validasi, staging, dwh) |
| `alias[]` | Teks header yang diterima (persis setelah normalisasi) |
| `posisi` | Nomor kolom menurut profil; bila alias ditemukan di posisi lain dicatat `kolom_pindah` |
| `relatif` | `{ kolom, geser }`: kolom ditentukan relatif terhadap kolom lain (misalnya angka di kanan nama ATM) |
| `tipe` | `teks`, `angka`, atau `tanggal` (dipakai validasi) |
| `wajib` | Bila tidak terpetakan → pembacaan gagal (fatal); bila kosong/tidak sah di suatu baris → baris ditolak |

## Algoritme pembacaan (`src/profil.ts`)

1. **Sheet**: cocokkan `pola`, lalu `nama` persis; bila tidak ada, cari sheet paling mirip (kemiripan Dice bigram, `src/excel.ts`). Skor ≥ `otomatis` → dipakai, dicatat `sheet_berganti_nama`; skor di antara `konfirmasi` dan `otomatis` → `perlu_konfirmasi`, tidak dipakai; selain itu `sheet_hilang` (fatal).
2. **Header**: baris 1..`cari_sampai` dengan alias cocok terbanyak. Berbeda dari `header.baris` → `header_pindah`. Bila tidak ada alias yang cocok sama sekali, dipakai `header.baris`.
3. **Pemetaan kolom**, berurutan:
   1. alias persis (posisi profil diutamakan bila alias muncul lebih dari sekali); beda posisi → `kolom_pindah`;
   2. konfirmasi manusia yang sudah tersimpan (`terima`);
   3. kemiripan terhadap header yang belum terpakai (header di `abaikan_pola`, seri, atau yang pernah `tolak` tidak dipakai): ≥ `otomatis` → dipetakan, `kolom_berganti_nama`; di antara → `perlu_konfirmasi`, tidak dipetakan; di bawah → `kolom_hilang`;
   4. kolom `relatif`.
4. Kolom wajib tidak terpetakan → fatal (tidak ada baris yang dimuat dari sheet itu).
5. Header yang tidak terpetakan, bukan seri, dan tidak diabaikan → `kolom_baru`; nilainya disimpan di `atribut_tambahan` (tidak dihitung).
6. Baris data: semua baris dari `header + data_offset` sampai baris terakhir; baris yang semua kolom profilnya kosong dilewati. Nilai disimpan apa adanya beserta berkas, sheet, dan nomor baris.

Semua drift dicatat ke `audit.log_drift` dengan skor kemiripan dan teks kandidat.

## Konfirmasi manusia

Pemetaan yang kurang meyakinkan tidak ditebak. Keputusan manusia (`terima`/`tolak`) disimpan di `data/profil/konfirmasi.yaml` (dibuat dari halaman Audit dashboard) dan dipakai pada proses berikutnya:

```yaml
kolom:
  - { profil: laporan_bulanan, kolom: tgl_aktivasi, header: TGL AKTIF, keputusan: terima }
sheet:
  - { profil: master_atm, sheet: Daftar ATM Baru, keputusan: tolak }
```

Bila perubahan format bersifat permanen, alias baru sebaiknya ditambahkan ke profil (dan `versi` dinaikkan); berkas konfirmasi adalah jalur cepat tanpa mengedit profil.

## Ambang kemiripan

`otomatis: 0.85` dan `konfirmasi: 0.6` adalah pilihan awal. Contoh skor (Dice bigram, setelah huruf besar dan tanda baca dibuang):

| Profil | Header di berkas | Skor | Hasil |
|---|---|---|---|
| `Total` | `Totals` | 0,89 | dipetakan otomatis |
| `TGL AKTIVASI` | `TGL AKTIF` | 0,71 | perlu konfirmasi |
| `Daftar ATM Aktif & Out` (sheet) | `Daftar ATM Aktif dan Out` | 0,86 | dipakai otomatis |
| `TOTAL TXN` | `JUMLAH` | 0 | kolom hilang |

Sensitivitas ambang perlu diuji lebih lanjut dengan contoh perubahan format yang nyata (K11).

## Profil yang ada

| Profil | Berkas | Sheet |
|---|---|---|
| `transaksi_data_ao` | berkas transaksi | `Data AO <bulan> <tgl> (<tahun>)`, satu per bulan |
| `transaksi_olahan_ulang` | berkas transaksi | `olahan ulang` (ID ↔ nama ATM, tanggal mulai, riwayat AVG) |
| `master_atm` | master ATM | `Daftar ATM Aktif & Out` (hanya Ritel A) |
| `laporan_bulanan` | laporan bulan lalu | `ALL` (atribut unit dan riwayat AVG) |
