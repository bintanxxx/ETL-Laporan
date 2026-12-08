/** Lokasi berkas sumber bawaan per periode (nama berkas dummy). */
import { join } from "node:path";

export const berkasDefault = (dir: string, tahun: number, bulan: number): { transaksi: string; master: string; laporanLalu: string } => {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const lt = bulan === 1 ? tahun - 1 : tahun;
  const lb = bulan === 1 ? 12 : bulan - 1;
  return {
    transaksi: join(dir, `dummy_transaksi_${tahun}-${pad(bulan)}.xlsx`),
    master: join(dir, "dummy_master_atm.xlsx"),
    laporanLalu: join(dir, `dummy_laporan_${lt}-${pad(lb)}.xlsx`),
  };
};
