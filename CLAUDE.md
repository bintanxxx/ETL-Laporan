@AGENTS.md

# Mode kerja malam (otonom, cloud) — berlaku sampai 2026-12-10 08:00 WIB

Pemilik sedang tidak di depan laptop. Izin yang sudah diberikan pemilik (2026-12-09):

- Selesaikan sistem sesuai `BACKLOG.md`; sesuaikan backlog bila perlu (catat alasannya di backlog).
- Tidak perlu menunggu konfirmasi rencana; tulis rencana singkat di `docs/rencana_malam.md` lalu langsung kerjakan.
- Dependensi yang disetujui: exceljs, yaml, zod, @biomejs/biome. Dependensi lain tetap dilarang.
- Commit per tugas dan push ke branch `malam` (jangan ke `main`, jangan force push). Pesan commit bahasa Indonesia.

Batasan:

- Sumber data **hanya dummy**: jalankan `bun run dummy` untuk membuat `data/contoh/` (tidak ada di git). Tidak ada data asli di cloud.
- Keputusan terbuka K1–K8 belum dijawab bapak: pilih asumsi paling masuk akal, tulis di `docs/keputusan_terbuka.md` dengan status `asumsi` dan letakkan nilainya di config, bukan di kode.
- Lewati tugas milik pemilik (wawancara, baseline manual) dan seluruh bagian Penulisan (W-xx).
- PostgreSQL: bila Docker tidak tersedia, pasang PostgreSQL 16 lewat apt dan isi `.env` dari `.env.example`.
- Prioritas: pipeline ujung ke ujung berjalan (profil → drift → staging → validasi → dwh → laporan Excel → dashboard) dengan uji hijau, lalu injektor dan recall, lalu katalog analisis dan dashboard lengkap, lalu evaluasi.
- Setiap selesai satu tugas: `bun test`, `bun run lint`, `bun run typecheck`, centang backlog, commit, push.
- Di akhir, tulis `docs/laporan_malam.md`: apa yang selesai, cara menjalankan, asumsi yang diambil, yang belum selesai, dan bahan bab skripsi.
