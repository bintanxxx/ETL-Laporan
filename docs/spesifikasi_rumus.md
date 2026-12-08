# Spesifikasi rumus laporan (S1-04)

Sumber kebenaran tiap rumus: sel rumus di laporan jadi, sheet **ALL** (baris data mulai baris 3).
Huruf kolom mengikuti tata letak laporan bulan Agustus (`headerAll(8)`); kolom bergeser bila bulan
berbeda, sehingga sistem mencari kolom lewat teks header, bukan huruf. Implementasi ganda yang saling
menguji: `src/rules.ts` (TypeScript) dan view `dwh.v_kinerja_bulanan` / `dwh.v_laporan_bulanan` (SQL);
kesamaannya diuji di `tests/db.test.ts`.

> Catatan: rujukan sel di bawah diverifikasi pada berkas **dummy** yang meniru struktur contoh.
> Pemilik perlu mencocokkan ulang ke berkas contoh asli secara lokal (perlu verifikasi).

| # | Kolom laporan | Rumus Excel (baris r) | Implementasi | Kasus tepi | Uji |
|---|---|---|---|---|---|
| R1 | AVG &lt;BLN&gt; bulan laporan | `SUM(TOTAL_TXN_r / WORKING_DAYS_r)` | `rataPerHari` | hari kerja 0 atau kosong → kosong, anomali `hari_kerja_nol` (K7) | rules.test |
| R2 | AVG &lt;BLN&gt; bulan lampau | nilai (disalin dari laporan lalu) | riwayat `fact` asal `laporan_lalu`/`olahan_ulang` | tidak ada → kosong (K10) | db.test |
| R3 | AVG JAN-&lt;BLN&gt; | `AVERAGE(AVG JAN_r : AVG BLN_r)` | `rataRata` (abaikan kosong) | semua kosong → kosong | rules.test |
| R4 | Q &lt;BLN&gt;, Q AVG | `IFS(x<25,"Bronze",25<=x<40,"Silver",40<=x<80,"Gold",x>=80,"Platinum")` | `labelKuadran` + `params.yaml kuadran` (berversi) | batas bawah inklusif, atas eksklusif; x kosong → kosong | rules.test, db.test |
| R5 | &lt;BLN&gt; VS &lt;BLN-1&gt; | `AVG_BLN_r - AVG_BLN-1_r` | `selisih` | salah satu kosong → kosong | rules.test |
| R6 | % GROWTH | `(AVG_BLN_r - AVG_BLN-1_r) / AVG_BLN-1_r` | `growth` | pembagi 0/kosong → kosong atau `#DIV/0!` (K6, `unit_baru.growth`) | rules.test |
| R7 | USIA | `DATEDIF(TGL_AKTIVASI_r, TODAY(), "y")` di contoh | `usiaBulan(tgl, acuan)` (tahun = bulan/12) | acuan = akhir bulan laporan, bukan TODAY() (K9, aturan 4) | rules.test |
| R8 | WORKING DAYS | nilai (VLOOKUP ke berkas transaksi di contoh) | `hariKerja` metode `kalender_sejak_aktivasi` | asumsi K1/K2 | rules.test |
| R9 | Rekap: jumlah unit, rata-rata per hari, sebaran kuadran | `COUNTIF`/`AVERAGE` per kelompok | `rekapMemori`, `dwh.v_rekap_*` | kelompok kosong → "(kosong)" | db.test |
| R10 | Kelompok usia (analisis) | — (tambahan sistem) | `kelompokUsia` + `params.yaml kelompok_usia` | usia kosong → kosong | db.test |

Selisih hasil rekonsiliasi terhadap laporan jadi dijelaskan di `docs/rekonsiliasi.md`.
