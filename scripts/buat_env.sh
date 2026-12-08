#!/usr/bin/env bash
# Membuat .env lokal dengan kata sandi acak bila belum ada. Tidak menimpa .env yang sudah ada.
set -eu
cd "$(dirname "$0")/.."
if [ -f .env ]; then
  echo ".env sudah ada, tidak diubah"
  exit 0
fi
P=$(openssl rand -hex 16)
{
  echo "POSTGRES_USER=etl"
  echo "POSTGRES_PASSWORD=$P"
  echo "POSTGRES_DB=laporan_atm"
  echo "POSTGRES_PORT=5434"
  echo "DATABASE_URL=postgres://etl:$P@127.0.0.1:5434/laporan_atm"
  echo "PRIVATE_DIR="
} > .env
chmod 600 .env
echo ".env dibuat (kata sandi acak)"
