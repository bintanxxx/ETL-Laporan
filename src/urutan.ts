/**
 * Urutan baris laporan: kode ritel (kosong di akhir), lalu ID ATM. Pembanding eksplisit, bukan
 * localeCompare: localeCompare menaruh tanda baca sebelum huruf sehingga hasilnya bergantung locale.
 */
export const urutBaris = (a: { ritel_kode: string | null; id_atm: number }, b: { ritel_kode: string | null; id_atm: number }): number => {
  if (a.ritel_kode !== b.ritel_kode) {
    if (a.ritel_kode === null) return 1;
    if (b.ritel_kode === null) return -1;
    return a.ritel_kode < b.ritel_kode ? -1 : 1;
  }
  return a.id_atm - b.id_atm;
};
