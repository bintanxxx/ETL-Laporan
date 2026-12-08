#!/usr/bin/env bash
# Petakan blok kolom sheet Record di berkas transaksi asli (hasil hanya ke terminal).
cd "$(dirname "$0")/.."
B="${BUN:-$HOME/.local/bin/bun}"
F=$(ls sumber_sheet_asli/All\ trx*.xlsx | head -1)
"$B" scripts/peta_blok.ts "$F" "${1:-Record WL (Realtime)}" 140 413
