#!/usr/bin/env bash
# Cek cepat data dummy: typecheck, determinisme (dua kali buat = identik), dan intip beberapa sel.
set -u
cd "$(dirname "$0")/.."
B="${BUN:-$(command -v bun || echo "$HOME/.local/bin/bun")}"

echo "== typecheck"
"$B" run typecheck 2>&1 | tail -20

echo "== determinisme (isi tiap entri di dalam .xlsx, tanpa stempel waktu zip)"
# Hanya berkas dummy_*; berkas kunci Excel (~$...) diabaikan. Gagal keras bila hashing error,
# supaya dua keluaran kosong tidak dianggap "IDENTIK".
isi() {
  python3 - data/contoh/dummy_*.xlsx <<'PY' || return 1
import hashlib, sys, zipfile
for f in sys.argv[1:]:
    with zipfile.ZipFile(f) as z:
        for n in sorted(z.namelist()):
            print(hashlib.sha1(z.read(n)).hexdigest(), f, n)
PY
  sha1sum data/contoh/dummy_*.json || return 1
}
if ls data/contoh/~\$* >/dev/null 2>&1; then
  echo "PERINGATAN: ada berkas kunci Excel (~\$...) di data/contoh/; tutup Excel. Berkas itu diabaikan."
fi
"$B" scripts/buat_dummy.ts >/dev/null || { echo "GAGAL: buat_dummy (1)"; exit 1; }
H1=$(isi) || { echo "GAGAL: hashing isi (1)"; exit 1; }
"$B" scripts/buat_dummy.ts >/dev/null || { echo "GAGAL: buat_dummy (2)"; exit 1; }
H2=$(isi) || { echo "GAGAL: hashing isi (2)"; exit 1; }
if [ -z "$H1" ]; then echo "GAGAL: tidak ada isi untuk dibandingkan"; exit 1; fi
if [ "$H1" = "$H2" ]; then echo "IDENTIK ($(echo "$H1" | wc -l) entri)"; else echo "BERBEDA"; diff <(echo "$H1") <(echo "$H2"); exit 1; fi

echo "== laporan bulan lalu, sheet ALL (baris 1-3)"
"$B" scripts/intip_sel.ts data/contoh/dummy_laporan_2026-07.xlsx ALL 3

echo "== transaksi, Data AO Aug (baris 1-2, sebagian)"
"$B" scripts/intip_sel.ts data/contoh/dummy_transaksi_2026-08.xlsx "Data AO Aug 31 (2026)" 2 A1 B1 D1 AN1 A2 B2 E2 AN2 AO2

echo "== transaksi, olahan ulang (sebagian)"
"$B" scripts/intip_sel.ts data/contoh/dummy_transaksi_2026-08.xlsx "olahan ulang" 4 A1 B1 C1 D1 E1 E2 Q1 R1 R2 A4 B4 C4 D4 E4 Q4 AD1 AD4 AE4

echo "== master (baris 1, 5, 6 sebagian)"
"$B" scripts/intip_sel.ts data/contoh/dummy_master_atm.xlsx "Daftar ATM Aktif & Out" 6 A1 A5 E5 F5 G5 AD5 A6 E6 F6 G6 H6 N6 AD6
