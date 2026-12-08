/**
 * Pipeline ETL (versi demo, di memori): baca lewat profil -> staging -> validasi -> fakta unit-bulan.
 * Baris bermasalah tidak dibuang diam-diam: dicatat sebagai anomali. Perubahan format dicatat sebagai drift.
 * Catatan: versi ini belum memuat ke PostgreSQL (BACKLOG S1-07, S3-02); struktur data mengikuti grain unit-bulan.
 */
import { basename } from "node:path";
import ExcelJS from "exceljs";
import { angka, type Nilai, norm, tanggal, teks } from "./excel.ts";
import { type BarisStaging, bacaDenganProfil, type Drift, type HasilBaca, muatProfil } from "./profil.ts";
import {
  akhirBulan,
  growth,
  hariKerja,
  labelKuadran,
  muatParams,
  type Params,
  rataPerHari,
  rataRata,
  selisih,
  usiaBulan,
} from "./rules.ts";

export const BULAN_ID = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGS", "SEP", "OKT", "NOV", "DES"] as const;
const BULAN_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type Masukan = { transaksi: string; master: string; laporanLalu: string; tahun: number; bulan: number };

export type Anomali = {
  berkas: string;
  sheet: string;
  baris: number | null;
  jenis: string;
  kolom: string | null;
  nilai: string | null;
  keterangan: string;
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
  tgl_aktivasi: Date | null;
  usia: number | null;
  hari_kerja: number;
  total_txn: number;
  avg: (number | null)[]; // indeks 0 = Januari ... bulan laporan
  avg_ytd: number | null;
  q_ytd: string | null;
  q: (string | null)[];
  avg_kini: number | null;
  q_kini: string | null;
  selisih: number | null;
  growth: number | null;
  status: "AKTIF" | "BARU" | "MATI";
  sumber_baris: string;
};

export type Rekon = { kolom: string; cocok: number; total: number; beda: { id: number; laporan: string; sistem: string }[] };

export type HasilRun = {
  run_id: string;
  status: "sukses" | "gagal";
  pesan: string[];
  masukan: Masukan;
  tanggal_acuan: Date;
  durasi_ms: number;
  bacaan: { profil: string; berkas: string; sheet: string | null; baris: number; fatal: string | null }[];
  staging: (BarisStaging & { profil: string })[];
  fakta: Fakta[];
  anomali: Anomali[];
  drift: Drift[];
  rekonsiliasi: Rekon[];
  params: Params;
};

const bukaWorkbook = async (berkas: string): Promise<ExcelJS.Workbook> => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(berkas);
  return wb;
};

const kunciNama = (s: string): string => s.trim().toUpperCase().replace(/\s+/g, " ");
const tampil = (v: Nilai): string | null => (v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export const jalankan = async (m: Masukan): Promise<HasilRun> => {
  const t0 = performance.now();
  const params = muatParams();
  // Pengenal proses unik (metadata audit, tidak memengaruhi nilai laporan).
  const run_id = `${m.tahun}-${String(m.bulan).padStart(2, "0")}-${crypto.randomUUID().slice(0, 8)}`;
  const acuan = akhirBulan(m.tahun, m.bulan);
  const blnLalu = m.bulan === 1 ? 12 : m.bulan - 1;
  const thnLalu = m.bulan === 1 ? m.tahun - 1 : m.tahun;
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
    rekonsiliasi: [],
    params,
  };
  const anomali = (
    b: BarisStaging | null,
    berkas: string,
    sheet: string,
    jenis: string,
    kolom: string | null,
    nilai: Nilai,
    ket: string,
  ): void => {
    hasil.anomali.push({
      berkas: b?.berkas ?? berkas,
      sheet: b?.sheet ?? sheet,
      baris: b?.baris ?? null,
      jenis,
      kolom,
      nilai: tampil(nilai),
      keterangan: ket,
    });
  };
  const selesai = (): HasilRun => {
    hasil.durasi_ms = Math.round(performance.now() - t0);
    return hasil;
  };

  // 1. Buka berkas
  const wbs = new Map<string, ExcelJS.Workbook>();
  for (const f of [m.transaksi, m.master, m.laporanLalu]) {
    try {
      wbs.set(f, await bukaWorkbook(f));
    } catch (e) {
      hasil.status = "gagal";
      hasil.pesan.push(`Berkas ${basename(f)} tidak bisa dibuka: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (hasil.status === "gagal") return selesai();

  // 2. Baca lewat profil
  const baca = (profil: string, berkas: string, vars: Record<string, string> = {}): HasilBaca => {
    const wb = wbs.get(berkas) as ExcelJS.Workbook;
    const r = bacaDenganProfil(wb, muatProfil(`config/profiles/${profil}.yaml`), basename(berkas), vars);
    hasil.drift.push(...r.drift);
    hasil.bacaan.push({ profil, berkas: basename(berkas), sheet: r.sheet, baris: r.baris.length, fatal: r.fatal });
    for (const b of r.baris) hasil.staging.push({ ...b, profil });
    return r;
  };
  const aoKini = baca("transaksi_data_ao", m.transaksi, { bulan_en: BULAN_EN[m.bulan - 1] ?? "", tahun: String(m.tahun) });
  const aoLalu = baca("transaksi_data_ao", m.transaksi, { bulan_en: BULAN_EN[blnLalu - 1] ?? "", tahun: String(thnLalu) });
  const olahan = baca("transaksi_olahan_ulang", m.transaksi);
  const master = baca("master_atm", m.master);
  const lapor = baca("laporan_bulanan", m.laporanLalu);
  for (const [r, wajib] of [
    [aoKini, true],
    [olahan, true],
    [lapor, true],
    [master, false],
    [aoLalu, false],
  ] as const) {
    if (r.fatal) {
      hasil.pesan.push(`${wajib ? "GAGAL" : "Peringatan"}: ${r.fatal}`);
      if (wajib) hasil.status = "gagal";
    }
  }
  if (hasil.status === "gagal") return selesai();

  // 3. Validasi dan indeks: olahan ulang (ID <-> nama ATM)
  const idPerNama = new Map<string, number>();
  const namaPerId = new Map<number, string>();
  const tglOlahan = new Map<number, Date>();
  for (const b of olahan.baris) {
    const id = angka(b.nilai.id_atm ?? null);
    const nama = teks(b.nilai.nama_atm ?? null);
    if (id === null || nama === null) {
      anomali(b, "", "", "identitas_kosong", id === null ? "id_atm" : "nama_atm", null, "ID atau nama ATM kosong");
      continue;
    }
    if (id === undefined) {
      anomali(b, "", "", "id_bukan_angka", "id_atm", b.nilai.id_atm ?? null, "ID ATM bukan angka");
      continue;
    }
    if (namaPerId.has(id) || idPerNama.has(kunciNama(nama))) {
      anomali(b, "", "", "duplikat", "id_atm", id, "ID atau nama ATM sudah muncul di baris lain; baris ini diabaikan");
      continue;
    }
    idPerNama.set(kunciNama(nama), id);
    namaPerId.set(id, nama);
    const tg = tanggal(b.nilai.tgl_mulai ?? null);
    if (tg === undefined)
      anomali(b, "", "", "tanggal_tidak_valid", "tgl_mulai", b.nilai.tgl_mulai ?? null, "Tanggal mulai operasi tidak sah");
    else if (tg) tglOlahan.set(id, tg);
  }

  // Laporan bulan lalu: atribut dan riwayat
  const namaRitel = new Map(params.ritel.map((r) => [r.kode, r.nama]));
  const ritelNorm = new Set(params.ritel.flatMap((r) => [norm(r.nama), norm(r.kode)]));
  const lalu = new Map<number, BarisStaging>();
  for (const b of lapor.baris) {
    const id = angka(b.nilai.id_atm ?? null);
    if (id === null || id === undefined) {
      anomali(
        b,
        "",
        "",
        id === null ? "identitas_kosong" : "id_bukan_angka",
        "id_atm",
        b.nilai.id_atm ?? null,
        "ID ATM kosong atau bukan angka",
      );
      continue;
    }
    if (lalu.has(id)) {
      anomali(b, "", "", "duplikat", "id_atm", id, `ID ${id} sudah ada di baris ${lalu.get(id)?.baris}; baris ini diabaikan`);
      continue;
    }
    lalu.set(id, b);
    const prov = teks(b.nilai.provinsi ?? null);
    if (prov && ritelNorm.has(norm(prov)))
      anomali(b, "", "", "ritel_di_provinsi", "provinsi", prov, "Nama ritel tertulis di kolom provinsi; provinsi dikosongkan");
    if (tanggal(b.nilai.tgl_aktivasi ?? null) === undefined)
      anomali(b, "", "", "tanggal_tidak_valid", "tgl_aktivasi", b.nilai.tgl_aktivasi ?? null, "Tanggal aktivasi tidak sah");
    const kode = teks(b.nilai.ritel_kode ?? null);
    if (kode && !namaRitel.has(kode.toUpperCase()))
      anomali(b, "", "", "ritel_tidak_dikenal", "ritel_kode", kode, "Kode ritel tidak ada di params.ritel");
  }

  // Master ATM
  const mst = new Map<number, BarisStaging>();
  for (const b of master.baris) {
    const id = angka(b.nilai.id_atm ?? null);
    if (id === null || id === undefined) {
      anomali(b, "", "", "identitas_kosong", "id_atm", b.nilai.id_atm ?? null, "ID ATM kosong atau bukan angka di master");
      continue;
    }
    if (mst.has(id)) anomali(b, "", "", "duplikat", "id_atm", id, "ID ATM ganda di master");
    else mst.set(id, b);
  }

  // Data AO: total per nama ATM
  const bacaAO = (r: HasilBaca, catatAnomali: boolean): Map<string, { total: number; b: BarisStaging }> => {
    const out = new Map<string, { total: number; b: BarisStaging }>();
    for (const b of r.baris) {
      const nama = teks(b.nilai.nama_atm ?? null);
      const total = angka(b.nilai.total_txn ?? null);
      if (nama === null) {
        if (catatAnomali) anomali(b, "", "", "identitas_kosong", "nama_atm", null, "Nama ATM kosong; baris tidak bisa dihubungkan");
        continue;
      }
      if (total === undefined || total === null) {
        if (catatAnomali)
          anomali(b, "", "", "total_bukan_angka", "total_txn", b.nilai.total_txn ?? null, "Total transaksi kosong atau bukan angka");
        continue;
      }
      const k = kunciNama(nama);
      if (out.has(k)) {
        if (catatAnomali)
          anomali(b, "", "", "duplikat", "nama_atm", nama, `Nama ATM sudah ada di baris ${out.get(k)?.b.baris}; baris ini diabaikan`);
        continue;
      }
      out.set(k, { total, b });
    }
    return out;
  };
  const trxKini = bacaAO(aoKini, true);
  const trxLalu = aoLalu.fatal ? new Map<string, { total: number; b: BarisStaging }>() : bacaAO(aoLalu, false);

  // 4. Fakta unit-bulan
  const idTerpakai = new Set<number>();
  for (const [k, { total, b }] of trxKini) {
    const id = idPerNama.get(k);
    if (id === undefined) {
      anomali(b, "", "", "nama_tanpa_id", "nama_atm", b.nilai.nama_atm ?? null, "Nama ATM tidak ada di olahan ulang; tidak ditebak (K5)");
      continue;
    }
    idTerpakai.add(id);
    const l = lalu.get(id);
    const ms = mst.get(id);
    const v = (n: string): Nilai => l?.nilai[n] ?? null;
    const tgl = tanggal(v("tgl_aktivasi")) || tanggal(ms?.nilai.tgl_aktif ?? null) || tglOlahan.get(id) || null;
    const hk = hariKerja(m.tahun, m.bulan, tgl);
    if (hk <= 0) anomali(b, "", "", "hari_kerja_nol", "hari_kerja", hk, "Hari kerja 0; rata-rata per hari tidak dihitung");
    const avgKini = rataPerHari(total, hk);
    const avg: (number | null)[] = BULAN_ID.slice(0, m.bulan).map((bl, i) => {
      if (i === m.bulan - 1) return avgKini;
      const x = angka(v(`avg:${bl}`));
      return typeof x === "number" ? x : null;
    });
    const avgLalu = m.bulan >= 2 ? (avg[m.bulan - 2] ?? null) : null;
    const prov = teks(v("provinsi"));
    const kode = teks(v("ritel_kode"))?.toUpperCase() ?? null;
    if (!l) anomali(b, "", "", "atribut_tidak_lengkap", null, id, "Unit tidak ada di laporan bulan lalu; atribut wilayah/ritel kosong");
    const avgYtd = rataRata(avg);
    hasil.fakta.push({
      id_atm: id,
      ritel_kode: kode,
      ritel: kode ? (namaRitel.get(kode) ?? null) : null,
      kode_toko: teks(v("kode_toko")) ?? teks(ms?.nilai.kode_toko ?? null),
      nama_lokasi: teks(v("nama_lokasi")) ?? teks(ms?.nilai.nama_toko ?? null),
      nama_atm: namaPerId.get(id) ?? k,
      cabang: teks(v("cabang")) ?? teks(ms?.nilai.cabang ?? null),
      provinsi: prov && ritelNorm.has(norm(prov)) ? null : prov,
      kab_kota: teks(v("kab_kota")),
      tgl_aktivasi: tgl,
      usia: usiaBulan(tgl, acuan),
      hari_kerja: hk,
      total_txn: total,
      avg,
      avg_ytd: avgYtd,
      q_ytd: labelKuadran(params.kuadran, avgYtd),
      q: avg.map((x) => labelKuadran(params.kuadran, x)),
      avg_kini: avgKini,
      q_kini: labelKuadran(params.kuadran, avgKini),
      selisih: selisih(avgKini, avgLalu),
      growth: growth(avgKini, avgLalu),
      status: total === 0 ? "MATI" : avgLalu === null ? "BARU" : "AKTIF",
      sumber_baris: `${b.sheet}!${b.baris}`,
    });
  }
  for (const [id, b] of lalu)
    if (!idTerpakai.has(id))
      anomali(
        b,
        "",
        "",
        "unit_tidak_ada_transaksi",
        "id_atm",
        id,
        "Unit ada di laporan bulan lalu tetapi tidak ada di transaksi bulan ini",
      );
  hasil.fakta.sort((a, b) => (a.ritel_kode ?? "~").localeCompare(b.ritel_kode ?? "~") || a.id_atm - b.id_atm);

  // 5. Rekonsiliasi bulan lalu: hitungan sistem dari Data AO bulan lalu vs nilai di laporan bulan lalu
  if (!aoLalu.fatal) {
    const bl = BULAN_ID[blnLalu - 1] ?? "";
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
      const tgl = tanggal(b.nilai.tgl_aktivasi ?? null) || tglOlahan.get(id) || null;
      const hk = hariKerja(thnLalu, blnLalu, tgl);
      const tot = t?.total ?? null;
      const av = rataPerHari(tot, hk);
      const aTot = angka(b.nilai.total_txn ?? null);
      const aHk = angka(b.nilai.hari_kerja ?? null);
      const aAv = angka(b.nilai[`avg:${bl}`] ?? null);
      cek("TOTAL TXN", id, String(aTot ?? "-"), String(tot ?? "-"));
      cek("WORKING DAYS", id, String(aHk ?? "-"), String(hk));
      cek(`AVG ${bl}`, id, f(typeof aAv === "number" ? aAv : null), f(av));
      cek(
        `Q ${bl}`,
        id,
        labelKuadran(params.kuadran, typeof aAv === "number" ? aAv : null) ?? "-",
        labelKuadran(params.kuadran, av) ?? "-",
      );
    }
    hasil.rekonsiliasi = Object.values(rk);
  }

  hasil.pesan.push(`Selesai: ${hasil.fakta.length} unit, ${hasil.anomali.length} anomali, ${hasil.drift.length} drift.`);
  return selesai();
};
