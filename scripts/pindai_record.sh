#!/usr/bin/env bash
# Intip header dan baris awal sheet Record di berkas transaksi, khususnya kolom sekitar EJ (140) dan OW (413).
cd "$(dirname "$0")/.."
B="${BUN:-$HOME/.local/bin/bun}"
F=$(ls sumber_sheet_asli/All\ trx*.xlsx | head -1)
for S in "Record WL (Realtime)" "Record All"; do
  echo "=== $S"
  "$B" scripts/intip_sel.ts "$F" "$S" 4 A1 B1 C1 D1 E1 F1 A2 B2 C2 D2 E2 F2 A3 B3 C3 D3 E3 A4 B4 C4 \
    EH1 EI1 EJ1 EK1 EH2 EI2 EJ2 EK2 EJ3 EJ4 \
    OU1 OV1 OW1 OX1 OU2 OV2 OW2 OX2 OW3 OW4 2>&1 | cut -c1-250
done
