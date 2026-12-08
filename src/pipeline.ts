/**
 * Pipeline ETL satu periode (di memori). Tahap:
 *   1. buka workbook (biasa/streaming)             src/workbook.ts
 *   2. baca lewat profil sumber + deteksi drift     src/profil.ts
 *   3. validasi tipe, domain, duplikat              src/validasi.ts
 *   4. normalisasi wilayah                          src/wilayah.ts
 *   5. fakta unit-bulan dengan aturan bisnis        src/rules.ts (ambang dari config/params.yaml)
 *   6. metrik kualitas per berkas dan rekonsiliasi bulan lalu
 * Hasilnya dimuat ke PostgreSQL oleh src/db/muat.ts. Baris bermasalah tidak dibuang diam-diam
 * (anomali) dan perubahan format dicatat (drift).
 */
import { basename } from "node:path";
import { type Nilai, norm } from "./excel.ts";
import { type Kuadran, kuadranBerlaku, muatParams, type Params } from "./konfigurasi.ts";
import {
  type BarisStaging,
  bacaDenganProfil,
  type Drift,
  type HasilBaca,
  KONFIRMASI_KOSONG,
  type Konfirmasi,
  muatProfil,
  type Profil,
  sheetRelevan,
} from "./profil.ts";
import {
  akhirBulan,
  growth,
  hariKerja,
  kelompokUsia,
  labelKuadran,
  rataPerHari,
  rataRata,
  type StatusUnit,
  selisih,
  statusUnit,
  tanggalAcuan,
  usiaBulan,
} from "./rules.ts";
import { urutBaris } from "./urutan.ts";
import { type Anomali, type BarisBersih, tampil, validasi } from "./validasi.ts";
import { muatReferensi, normalisasiWilayah } from "./wilayah.ts";
import { type BukuKerja, bukaBukuKerja } from "./workbook.ts";

export type { Anomali } from "./validasi.ts";

export const BULAN_ID = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGS", "SEP", "OKT", "NOV", "DES"] as const;
export const BULAN_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type Masukan = { transaksi: string; master: string | null; laporanLalu: string; tahun: number; bulan: number };
export type OpsiJalan = {
  params?: Params;
  konfirmasi?: Konfirmasi;
  modeBaca?: "biasa" | "streaming" | "otomatis";
  dirProfil?: string;
  /** Pengenal proses; bawaan acak (metadata audit, tidak memengaruhi nilai laporan). */
  runId?: string;
};

export type Fakta = {
  id_atm: number;
  ritel_kode: string | null;
  ritel: string | null;
  kode_toko: string | null;
  nama_lokasi: string | null;
  nama_atm: string;
  cabang: string | null;
  provinsi: string | null;
  kab_kota: string | null;
  kode_provinsi: string | null;
  provinsi_baku: string | null;
  kode_kab_kota: string | null;
  kab_kota_baku: string | null;
  tgl_aktivasi: Date | null;
  usia: number | null;
  kelompok_usia: string | null;
  hari_kerja: number;
  total_txn: number;
  /** indeks 0 = Januari ... bulan laporan (tahun laporan). */
  avg: (number | null)[];
  avg_ytd: number | null;
  q_ytd: string | null;
  q: (string | null)[];
  avg_lalu: number | null;
  avg_kini: number | null;
  q_kini: string | null;
  selisih: number | null;
  growth: number | null;
  status: StatusUnit;
  status_master: string | null;
  sumber_baris: string;
};

export type Rekon = { kolom: string; cocok: number; total: number; beda: { id: number; laporan: string; sistem: string }[] };
export type Bacaan = { profil: string; berkas: string; sheet: string | null; baris: number; fatal: string | null };
export type MetrikKualitas = {
  profil: string;
  berkas: string;
  sheet: string | null;
  baris_dibaca: number;
  baris_valid: number;
  baris_ditolak: number;
  jumlah_anomali: number;
  jumlah_drift: number;
  /** Persentase sel terisi pada kolom profil yang terpetakan (0..1). */
  kelengkapan: number | null;
};

export type HasilRun = {
  run_id: string;
  status: "sukses" | "gagal";
  pesan: string[];
  masukan: Masukan;
  tanggal_acuan: Date;
  durasi_ms: number;
  bacaan: Bacaan[];
  staging: (BarisStaging & { profil: string })[];
  fakta: Fakta[];
  anomali: Anomali[];
  drift: Drift[];
  metrik: MetrikKualitas[];
  rekonsiliasi: Rekon[];
  params: Params;
  /** Ambang kuadran yang berlaku untuk bulan laporan. */
  kuadran: Kuadran[];
};

const pad = (n: number): string => String(n).padStart(2, "0");
export const kunciBulan = (t: number, b: number): string => `${t}-${pad(b)}`;
const bulanSebelum = (t: number, b: number): [number, number] => (b === 1 ? [t - 1, 12] : [t, b - 1]);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Nomor bulan (1..12) dari label bulan Indonesia atau Inggris tiga huruf. */
export const nomorBulan = (label: string): number | null => {
  const x = label.trim().toUpperCase().slice(0, 3);
  const i = BULAN_ID.indexOf(x as (typeof BULAN_ID)[number]);
  if (i >= 0) return i + 1;
  const j = BULAN_EN.findIndex((b) => b.toUpperCase() === x);
  return j >= 0 ? j + 1 : null;
};

export const jalankan = async (m: Masukan, opsi: OpsiJalan = {}): Promise<HasilRun> => {
  const t0 = performance.now();
  const params = opsi.params ?? muatParams();
  const konfirmasi = opsi.konfirmasi ?? KONFIRMASI_KOSONG;
  const dirProfil = opsi.dirProfil ?? "config/profiles";
  const run_id = opsi.runId ?? `${m.tahun}-${pad(m.bulan)}-${crypto.randomUUID().slice(0, 8)}`;
  const acuan = tanggalAcuan(params, m.tahun, m.bulan);
  const [thnLalu, blnLalu] = bulanSebelum(m.tahun, m.bulan);
  const kuadranBulan = (t: number, b: number): Kuadran[] => kuadranBerlaku(params, iso(akhirBulan(t, b)));
  const hasil: HasilRun = {
    run_id,
    status: "sukses",
    pesan: [],
    masukan: m,
    tanggal_acuan: acuan,
    durasi_ms: 0,
    bacaan: [],
    staging: [],
    fakta: [],
    anomali: [],
    drift: [],
    metrik: [],
    rekonsiliasi: [],
    params,
    kuadran: [],
  };
  const selesai = (): HasilRun => {
    hasil.durasi_ms = Math.round(performance.now() - t0);
    return hasil;
  };
  const gagal = (pesan: string): HasilRun => {
    hasil.status = "gagal";
    hasil.pesan.push(pesan);
    return selesai();
  };
  try {
    hasil.kuadran = kuadranBulan(m.tahun, m.bulan);
  } catch (e) {
    return gagal(e instanceof Error ? e.message : String(e));
  }
  const anomali = (b: BarisStaging, jenis: string, kolom: string | null, nilai: Nilai, ket: string): void => {
    hasil.anomali.push({ berkas: b.berkas, sheet: b.sheet, baris: b.baris, jenis, kolom, nilai: tampil(nilai), keterangan: ket });
  };

  // 1. Profil dan buka berkas (hanya sheet yang mungkin dipakai profil yang disimpan)
  const prof: Record<string, Profil> = {};
  for (const id of ["transaksi_data_ao", "transaksi_olahan_ulang", "master_atm", "laporan_bulanan"])
    prof[id] = muatProfil(`${dirProfil}/${id}.yaml`);
  const P = (id: string): Profil => prof[id] as Profil;
  const varsKini = { bulan_en: BULAN_EN[m.bulan - 1] ?? "", tahun: String(m.tahun) };
  const varsLalu = { bulan_en: BULAN_EN[blnLalu - 1] ?? "", tahun: String(thnLalu) };
  const wbs = new Map<string, BukuKerja>();
  const daftar: [string | null, Profil[], Record<string, string>[]][] = [
    [m.transaksi, [P("transaksi_data_ao"), P("transaksi_olahan_ulang")], [varsKini, varsLalu]],
    [m.master, [P("master_atm")], [{}]],
    [m.laporanLalu, [P("laporan_bulanan")], [{}]],
  ];
  for (const [f, ps, vars] of daftar) {
    if (f === null) continue;
    try {
      wbs.set(f, await bukaBukuKerja(f, { mode: opsi.modeBaca ?? "otomatis", pilihLembar: sheetRelevan(ps, vars) }));
    } catch (e) {
      hasil.pesan.push(`Berkas ${basename(f)} tidak bisa dibuka: ${e instanceof Error ? e.message : String(e)}`);
      hasil.status = "gagal";
    }
  }
  if (hasil.status === "gagal") return selesai();

  // 2. Baca lewat profil, 3. validasi
  const baca = (id: string, berkas: string | null, vars: Record<string, string> = {}): { r: HasilBaca; valid: BarisBersih[] } => {
    const kosong: HasilBaca = {
      profil: id,
      sheet: null,
      barisHeader: null,
      peta: {},
      baris: [],
      drift: [],
      fatal: "Berkas tidak diberikan",
    };
    const wb = berkas ? wbs.get(berkas) : undefined;
    const r = wb ? bacaDenganProfil(wb, P(id), vars, konfirmasi) : kosong;
    hasil.drift.push(...r.drift);
    hasil.bacaan.push({ profil: id, berkas: berkas ? basename(berkas) : "-", sheet: r.sheet, baris: r.baris.length, fatal: r.fatal });
    for (const b of r.baris) hasil.staging.push({ ...b, profil: id });
    const v = validasi(P(id), r.baris);
    hasil.anomali.push(...v.anomali);
    const kolomPeta = Object.keys(r.peta);
    const sel = r.baris.length * kolomPeta.length;
    const terisi = r.baris.reduce((s, b) => s + kolomPeta.filter((k) => b.nilai[k] !== null && b.nilai[k] !== undefined).length, 0);
    hasil.metrik.push({
      profil: id,
      berkas: berkas ? basename(berkas) : "-",
      sheet: r.sheet,
      baris_dibaca: r.baris.length,
      baris_valid: v.valid.length,
      baris_ditolak: v.ditolak,
      jumlah_anomali: v.anomali.length,
      jumlah_drift: r.drift.length,
      kelengkapan: sel ? terisi / sel : null,
    });
    return { r, valid: v.valid };
  };
  const aoKini = baca("transaksi_data_ao", m.transaksi, varsKini);
  const aoLalu = baca("transaksi_data_ao", m.transaksi, varsLalu);
  const olahan = baca("transaksi_olahan_ulang", m.transaksi);
  const master = baca("master_atm", m.master);
  const lapor = baca("laporan_bulanan", m.laporanLalu);
  for (const [x, wajib] of [
    [aoKini, true],
    [olahan, true],
    [lapor, true],
    [master, false],
    [aoLalu, false],
  ] as const) {
    if (x.r.fatal) {
      hasil.pesan.push(`${wajib ? "GAGAL" : "Peringatan"}: ${x.r.profil}: ${x.r.fatal}`);
      if (wajib) hasil.status = "gagal";
    }
  }
  if (hasil.status === "gagal") return selesai();

  const num = (v: BarisBersih["v"][string] | undefined): number | null => (typeof v === "number" ? v : null);
  const str = (v: BarisBersih["v"][string] | undefined): string | null => (typeof v === "string" ? v : null);
  const dat = (v: BarisBersih["v"][string] | undefined): Date | null => (v instanceof Date ? v : null);
  const kunciNama = (s: string): string => norm(s);

  // Olahan ulang: ID <-> nama ATM, tanggal mulai, riwayat AVG per bulan
  const idPerNama = new Map<string, number>();
  const namaPerId = new Map<number, string>();
  const tglOlahan = new Map<number, Date>();
  const riwayatOlahan = new Map<number, Map<string, number>>();
  for (const b of olahan.valid) {
    const id = num(b.v.id_atm) as number;
    const nama = str(b.v.nama_atm) as string;
    idPerNama.set(kunciNama(nama), id);
    namaPerId.set(id, nama);
    const tg = dat(b.v.tgl_mulai);
    if (tg) tglOlahan.set(id, tg);
    const rw = new Map<string, number>();
    for (const [k, v] of Object.entries(b.v)) {
      const mm = /^avg:(\w+) (\d{4})$/.exec(k);
      const bl = mm ? nomorBulan(mm[1] as string) : null;
      if (mm && bl && typeof v === "number") rw.set(kunciBulan(Number(mm[2]), bl), v);
    }
    riwayatOlahan.set(id, rw);
  }

  // Laporan bulan lalu: atribut unit dan riwayat AVG (tahun laporan lalu)
  const namaRitel = new Map(params.ritel.map((r) => [r.kode, r.nama]));
  const ritelNorm = new Set(params.ritel.flatMap((r) => [norm(r.nama), norm(r.kode)]));
  const lalu = new Map<number, BarisBersih>();
  for (const b of lapor.valid) {
    const id = num(b.v.id_atm) as number;
    lalu.set(id, b);
    const prov = str(b.v.provinsi);
    if (prov && ritelNorm.has(norm(prov))) {
      anomali(b.asal, "ritel_di_provinsi", "provinsi", prov, "Nama ritel tertulis di kolom provinsi; provinsi dikosongkan");
      b.v.provinsi = null;
    }
    const kode = str(b.v.ritel_kode);
    if (kode && !namaRitel.has(kode.toUpperCase()))
      anomali(b.asal, "ritel_tidak_dikenal", "ritel_kode", kode, "Kode ritel tidak ada di params.ritel");
  }
  const riwayatLaporan = (b: BarisBersih | undefined): Map<string, number> => {
    const rw = new Map<string, number>();
    if (!b) return rw;
    for (const [k, v] of Object.entries(b.v)) {
      const bl = k.startsWith("avg:") ? nomorBulan(k.slice(4)) : null;
      if (bl && typeof v === "number") rw.set(kunciBulan(thnLalu, bl), v);
    }
    return rw;
  };

  // Master ATM (opsional)
  const mst = new Map<number, BarisBersih>();
  for (const b of master.valid) mst.set(num(b.v.id_atm) as number, b);

  // Data AO: total per nama ATM
  const petaAO = (x: { valid: BarisBersih[] }): Map<string, { total: number; b: BarisBersih }> =>
    new Map(x.valid.map((b) => [kunciNama(str(b.v.nama_atm) as string), { total: num(b.v.total_txn) as number, b }]));
  const trxKini = petaAO(aoKini);
  const trxLalu = aoLalu.r.fatal ? new Map<string, { total: number; b: BarisBersih }>() : petaAO(aoLalu);

  // 4. Normalisasi wilayah
  const ref = muatReferensi(params.wilayah.referensi);
  const wilayahCache = new Map<string, ReturnType<typeof normalisasiWilayah>>();
  const wilayah = (b: BarisBersih | undefined): ReturnType<typeof normalisasiWilayah> | null => {
    if (!b) return null;
    const p = str(b.v.provinsi);
    const k = str(b.v.kab_kota);
    const kk = JSON.stringify([p, k]);
    let w = wilayahCache.get(kk);
    if (!w) {
      w = normalisasiWilayah(ref, p, k, params.wilayah.skor_minimum);
      wilayahCache.set(kk, w);
    }
    if (w.status_provinsi === "tidak_dikenal" || w.status_provinsi === "ambigu")
      anomali(
        b.asal,
        `provinsi_${w.status_provinsi}`,
        "provinsi",
        p,
        "Provinsi tidak cocok dengan referensi wilayah; kode wilayah dikosongkan",
      );
    if (w.status_kab_kota === "tidak_dikenal" || w.status_kab_kota === "ambigu")
      anomali(
        b.asal,
        `kab_kota_${w.status_kab_kota}`,
        "kab_kota",
        k,
        "Kab/kota tidak cocok dengan referensi wilayah; kode wilayah dikosongkan",
      );
    if (w.tidak_konsisten)
      anomali(
        b.asal,
        "wilayah_tidak_konsisten",
        "kab_kota",
        k,
        `Kab/kota berada di provinsi ${w.kab_kota_baku ?? "-"} yang berbeda dari kolom provinsi`,
      );
    return w;
  };

  // 5. Fakta unit-bulan
  const idTerpakai = new Set<number>();
  for (const [k, { total, b }] of trxKini) {
    const id = idPerNama.get(k);
    if (id === undefined) {
      anomali(b.asal, "nama_tanpa_id", "nama_atm", b.v.nama_atm ?? null, "Nama ATM tidak ada di olahan ulang; ID tidak ditebak (K5)");
      continue;
    }
    idTerpakai.add(id);
    const l = lalu.get(id);
    const ms = mst.get(id);
    const tgl = dat(l?.v.tgl_aktivasi) ?? dat(ms?.v.tgl_aktif) ?? tglOlahan.get(id) ?? null;
    const hk = hariKerja(m.tahun, m.bulan, tgl);
    if (hk <= 0) anomali(b.asal, "hari_kerja_nol", "hari_kerja", hk, "Hari kerja 0; rata-rata per hari dan kuadran dikosongkan (K7)");
    const avgKini = rataPerHari(total, hk);
    // Riwayat menurut prioritas sumber di params.riwayat.sumber (K10)
    const sumber = { laporan_lalu: riwayatLaporan(l), olahan_ulang: riwayatOlahan.get(id) ?? new Map<string, number>() };
    const riwayat = (t: number, bl: number): number | null => {
      for (const s of params.riwayat.sumber) {
        const v = sumber[s].get(kunciBulan(t, bl));
        if (v !== undefined) return v;
      }
      return null;
    };
    const avg = Array.from({ length: m.bulan }, (_, i) => (i === m.bulan - 1 ? avgKini : riwayat(m.tahun, i + 1)));
    const avgLalu = riwayat(thnLalu, blnLalu);
    if (!l) anomali(b.asal, "atribut_tidak_lengkap", null, id, "Unit tidak ada di laporan bulan lalu; atribut wilayah/ritel kosong");
    const w = wilayah(l);
    // Kode ritel dari laporan lalu; unit baru yang ada di master ATM diberi params.master.ritel_kode (K4)
    const kode = str(l?.v.ritel_kode)?.toUpperCase() ?? (ms ? params.master.ritel_kode : null);
    const avgYtd = rataRata(avg);
    const usia = usiaBulan(tgl, acuan);
    hasil.fakta.push({
      id_atm: id,
      ritel_kode: kode,
      ritel: kode ? (namaRitel.get(kode) ?? null) : null,
      kode_toko: str(l?.v.kode_toko) ?? str(ms?.v.kode_toko),
      nama_lokasi: str(l?.v.nama_lokasi) ?? str(ms?.v.nama_toko),
      nama_atm: namaPerId.get(id) ?? k,
      cabang: str(l?.v.cabang) ?? str(ms?.v.cabang),
      provinsi: str(l?.v.provinsi),
      kab_kota: str(l?.v.kab_kota),
      kode_provinsi: w?.kode_provinsi ?? null,
      provinsi_baku: w?.provinsi_baku ?? null,
      kode_kab_kota: w?.kode_kab_kota ?? null,
      kab_kota_baku: w?.kab_kota_baku ?? null,
      tgl_aktivasi: tgl,
      usia,
      kelompok_usia: kelompokUsia(params.kelompok_usia, usia),
      hari_kerja: hk,
      total_txn: total,
      avg,
      avg_ytd: avgYtd,
      q_ytd: labelKuadran(hasil.kuadran, avgYtd),
      q: avg.map((x, i) => labelKuadran(kuadranBulan(m.tahun, i + 1), x)),
      avg_lalu: avgLalu,
      avg_kini: avgKini,
      q_kini: labelKuadran(hasil.kuadran, avgKini),
      selisih: selisih(avgKini, avgLalu),
      growth: growth(avgKini, avgLalu),
      status: statusUnit(total, avgLalu),
      status_master: str(ms?.v.status),
      sumber_baris: `${b.asal.sheet}!${b.asal.baris}`,
    });
  }
  for (const [id, b] of lalu)
    if (!idTerpakai.has(id))
      anomali(b.asal, "unit_tidak_ada_transaksi", "id_atm", id, "Unit ada di laporan bulan lalu tetapi tidak ada di transaksi bulan ini");
  hasil.fakta.sort(urutBaris);

  // 6. Rekonsiliasi bulan lalu: hitungan sistem dari Data AO bulan lalu vs nilai di laporan bulan lalu
  if (!aoLalu.r.fatal) {
    const bl = BULAN_ID[blnLalu - 1] ?? "";
    const kq = kuadranBulan(thnLalu, blnLalu);
    const rk: Record<string, Rekon> = {};
    const cek = (kolom: string, id: number, a: string, s: string): void => {
      rk[kolom] ??= { kolom, cocok: 0, total: 0, beda: [] };
      const r = rk[kolom];
      r.total++;
      if (a === s) r.cocok++;
      else if (r.beda.length < 30) r.beda.push({ id, laporan: a, sistem: s });
    };
    const f = (x: number | null): string => (x === null ? "-" : x.toFixed(6));
    for (const [id, b] of lalu) {
      const nama = namaPerId.get(id);
      const t = nama ? trxLalu.get(kunciNama(nama)) : undefined;
      const tgl = dat(b.v.tgl_aktivasi) ?? tglOlahan.get(id) ?? null;
      const hk = hariKerja(thnLalu, blnLalu, tgl);
      const tot = t?.total ?? null;
      const av = rataPerHari(tot, hk);
      const aAv = num(b.v[`avg:${bl}`]);
      cek("TOTAL TXN", id, String(num(b.v.total_txn) ?? "-"), String(tot ?? "-"));
      cek("WORKING DAYS", id, String(num(b.v.hari_kerja) ?? "-"), String(hk));
      cek(`AVG ${bl}`, id, f(aAv), f(av));
      cek(`Q ${bl}`, id, labelKuadran(kq, aAv) ?? "-", labelKuadran(kq, av) ?? "-");
    }
    hasil.rekonsiliasi = Object.values(rk);
  }

  hasil.pesan.push(`Selesai: ${hasil.fakta.length} unit, ${hasil.anomali.length} anomali, ${hasil.drift.length} drift.`);
  return selesai();
};

/** Ubah nilai mentah staging menjadi teks (staging menyimpan apa adanya sebagai teks). */
export const nilaiTeks = (n: Record<string, Nilai>): Record<string, string | null> =>
  Object.fromEntries(Object.entries(n).map(([k, v]) => [k, tampil(v)]));
