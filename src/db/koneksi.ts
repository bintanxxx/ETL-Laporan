/** Koneksi PostgreSQL memakai Bun.SQL bawaan (tanpa ORM, tanpa dependensi tambahan). */
import { SQL } from "bun";

export const urlDatabase = (): string => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL belum diisi. Jalankan: bash scripts/buat_env.sh lalu bun run db:up");
  return url;
};

export const koneksi = (): SQL => new SQL(urlDatabase());

/** true bila database bisa dihubungi (dipakai uji untuk melewati tes DB saat database mati). */
export const dbTersedia = async (): Promise<boolean> => {
  if (!process.env.DATABASE_URL) return false;
  const sql = new SQL({ url: urlDatabase(), connectionTimeout: 2, max: 1 });
  try {
    await sql`SELECT 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.close();
  }
};
