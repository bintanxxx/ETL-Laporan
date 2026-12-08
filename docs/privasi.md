# Privasi dan penanganan data

Turunan dari `AGENTS.md` (aturan 1, 2, dan bagian Konvensi). Berlaku untuk pemilik, pembimbing, dan AI agent.

## Nama samaran

| Asli | Ditulis sebagai |
|---|---|
| Perusahaan pemilik laporan | **PT X** |
| Tiga jaringan ritel tempat ATM berada | **Ritel A**, **Ritel B**, **Ritel C** (kode `RA`, `RB`, `RC`) |
| Nama gerai/toko | tidak ditulis; dalam data dummy dibangkitkan dari kata umum |

Nama asli yang mungkin masih muncul di berkas contoh (nama sheet, header, isi sel) **tidak boleh** disalin ke kode, dokumen, uji, nama berkas, pesan commit, atau tangkapan layar untuk skripsi.

## Letak data

| Data | Letak | Masuk git? |
|---|---|---|
| Data asli perusahaan | `PRIVATE_DIR` di luar folder repo (diisi di `.env`) | Tidak |
| Berkas contoh / dummy | `data/contoh/` | Tidak (`data/` diblokir `.gitignore`) |
| Profil sumber yang memuat nama dari berkas (misalnya nama sheet asli) | `data/profil/` | Tidak |
| Konfirmasi pemetaan kolom oleh manusia | `data/profil/konfirmasi.yaml` | Tidak |
| Profil generik tanpa nama asli | `config/profiles/` | Ya |
| Kata sandi database | `.env` (dibuat `bun run db:env`) | Tidak; `.env.example` tanpa nilai asli |
| Hasil laporan, unggahan, injeksi | `data/keluaran/`, `data/unggahan/`, `data/injeksi/` | Tidak |

`.gitignore` juga memblokir `*.xlsx`, `*.xls`, `*.xlsm` di mana pun, sehingga berkas Excel tidak ikut ter-commit walau salah taruh.

## Aturan kerja

1. Data asli tidak dibuka kecuali pemilik memintanya secara eksplisit, dan hanya di komputer pemilik.
2. Lingkungan cloud dan demo hanya memakai data dummy (`bun run dummy`).
3. Angka evaluasi di skripsi diambil dari data dummy dan injektor, kecuali pemilik menyatakan lain.
4. Bila pipeline dijalankan pada data asli, keluaran (`data/keluaran/`) dan basis data lokal berisi data asli: jangan diunggah atau dibagikan.
5. Pesan galat dan log audit dapat memuat isi sel. Log dari data asli diperlakukan sama dengan data asli.

## Pemeriksaan sebelum commit

```bash
git status --short          # pastikan tidak ada berkas di data/ atau *.xlsx
git diff --cached           # baca ulang; cari nama asli
```
