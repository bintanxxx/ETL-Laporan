# Analisis berkas contoh (S1-03)

Dihasilkan dari `scripts/pindai_struktur.ts` (pembaca streaming; S1-02) pada **berkas dummy** yang
meniru struktur berkas contoh. Di cloud tidak ada data asli; pemilik menjalankan skrip yang sama pada
berkas contoh asli secara lokal dan mencocokkan tabel ini (perlu verifikasi). Nama asli tidak ditulis.

```bash
bun scripts/pindai_struktur.ts <berkas.xlsx> [baris dibaca] [baris dicetak] [sheet...]
```

## Berkas dan perannya

| Berkas | Peran | Sheet relevan | Header | Rumus penting |
|---|---|---|---|---|
| transaksi bulanan | sumber transaksi | `Data AO <Mon> <tgl> (<tahun>)` (satu per bulan), `olahan ulang` | baris 1 (Data AO), baris 3 (olahan) | `Total` = `SUM(B,E,H,…)` atas blok tanggal; olahan: `AVERAGE` per tahun |
| master ATM | atribut unit Ritel A (kode toko, cabang, status, tanggal aktif) | `Daftar ATM Aktif & Out` | baris 5 | — (nilai) |
| laporan bulan lalu / laporan jadi | riwayat AVG dan atribut unit; target rekonsiliasi | `ALL` (+ sheet per ritel, rekap) | baris 1, data mulai baris 3 | `AVERAGE`, `IFS` kuadran, `SUM(N/M)`, selisih, % growth (lihat `spesifikasi_rumus.md`) |

## Hubungan antarberkas

- Transaksi (`Data AO`) hanya memuat **nama ATM pendek**; ID diperoleh dari `olahan ulang` (nama → ID). Baris
  tanpa padanan dicatat anomali `nama_tanpa_id` (K5).
- Laporan bulan lalu memberi STORE, KODE, lokasi, wilayah, dan `AVG <bulan>` sebelumnya (kunci: ID).
- Master ATM memberi atribut unit baru Ritel A (kunci: ID ATM) (K4).
- Laporan jadi bulan laporan = keluaran yang ditiru; dipakai untuk rekonsiliasi sel per sel (`docs/rekonsiliasi.md`).

## Temuan yang menjadi drift atau keputusan

- Nama sheet `Data AO` berubah tiap bulan (pola, bukan nama tetap) → aturan pola di profil (K3).
- Kolom hari kerja / total di sumber lama dirujuk lewat nomor kolom VLOOKUP yang tidak lagi cocok (K1, K2).
- Kolom USIA memakai `TODAY()` → tidak deterministik; sistem memakai akhir bulan laporan (K9).
- `% GROWTH` unit baru menghasilkan `#DIV/0!` di Excel (K6).
