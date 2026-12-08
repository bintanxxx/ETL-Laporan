/**
 * Database sementara untuk uji: dibuat dari DATABASE_URL (peran perlu hak CREATEDB), dimigrasi,
 * lalu dihapus setelah uji. Uji tidak menyentuh isi database kerja. Bila database tidak tersedia,
 * mengembalikan null dan uji DB dilewati.
 */
import { SQL } from "bun";
import { dbTersedia, urlDatabase } from "../src/db/koneksi.ts";
import { migrasi } from "../src/db/migrate.ts";

export type DbUji = { sql: SQL; tutup: () => Promise<void> };

export const siapkanDbUji = async (): Promise<DbUji | null> => {
  if (!(await dbTersedia())) return null;
  const nama = `uji_${process.pid}_${Math.floor(performance.now() * 1000)}`;
  const admin = new SQL({ url: urlDatabase(), max: 1 });
  await admin.unsafe(`CREATE DATABASE ${nama}`);
  const u = new URL(urlDatabase());
  u.pathname = `/${nama}`;
  const sql = new SQL({ url: u.toString(), max: 4 });
  await migrasi(sql);
  return {
    sql,
    tutup: async () => {
      await sql.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${nama} WITH (FORCE)`);
      await admin.close();
    },
  };
};
