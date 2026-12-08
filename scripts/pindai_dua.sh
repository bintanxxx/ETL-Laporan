#!/usr/bin/env bash
# Pindai struktur berkas Toko Nasional dan mentahan (300 baris/sheet) ke /tmp/pindai_dua.txt
cd "$(dirname "$0")/.."
B="${BUN:-$HOME/.local/bin/bun}"
{
  for f in sumber_sheet_asli/Toko*.xlsx sumber_sheet_asli/mentahan*.xlsx; do
    "$B" scripts/pindai_struktur.ts "$f" 300 5 2>&1
    echo
  done
} > /tmp/pindai_dua.txt
wc -c /tmp/pindai_dua.txt
