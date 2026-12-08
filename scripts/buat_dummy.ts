/**
 * Pembuat data dummy (sintetis) yang meniru STRUKTUR berkas asli, tanpa isi asli.
 *
 * Hasil (di data/contoh/):
 *   1. dummy_transaksi_2026-08.xlsx  : meniru berkas transaksi bulanan
 *        - "olahan ulang"            : ID, nama ATM, batch, tgl mulai operasi, rata-rata per bulan (riwayat)
 *        - "Data AO July 31 (2026)"  : transaksi per blok tanggal, kunci = nama ATM
 *        - "Data AO Aug 31 (2026)"   : idem untuk bulan laporan
 *   2. dummy_master_atm.xlsx         : meniru daftar ATM aktif & out (hanya Ritel A, seperti aslinya)
 *   3. dummy_laporan_2026-07.xlsx    : meniru laporan jadi bulan lalu (sheet ALL), sumber riwayat
 *   4. dummy_ringkasan.json          : ringkasan isi (jumlah unit, unit baru, unit mati, dst.)
 *
 * Deterministik: seed tetap dan metadata workbook tetap, sehingga dua kali dijalankan hasilnya identik.
 * Ambang kuadran dibaca dari config/params.yaml (tidak ditulis di kode).
 *
 * Pemakaian: bun run dummy [--unit 300] [--seed 20260831] [--out data/contoh]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { parse } from "yaml";

// ---------- argumen ----------
const arg = (nama: string, bawaan: string): string => {
  const i = process.argv.indexOf(`--${nama}`);
  return i >= 0 && process.argv[i + 1] ? (process.argv[i + 1] as string) : bawaan;
};
const JUMLAH_UNIT = Number(arg("unit", "300"));
const SEED = Number(arg("seed", "20260831"));
const OUT = arg("out", "data/contoh");

// Periode laporan dan bulan sebelumnya
const TAHUN = 2026;
const BULAN_LAPORAN = 8; // Agustus
const BULAN_LALU = 7; // Juli
const RIWAYAT_MULAI = { tahun: 2024, bulan: 1 };
const TGL_METADATA = new Date(Date.UTC(2026, 8, 1)); // metadata workbook tetap

// ---------- parameter kuadran ----------
type Kuadran = { label: string; min: number | null; max: number | null };
const params = parse(readFileSync("config/params.yaml", "utf8")) as { kuadran: Kuadran[] };
const KUADRAN = params.kuadran;

const labelKuadran = (x: number): string => {
  for (const k of KUADRAN) if ((k.min === null || x >= k.min) && (k.max === null || x < k.max)) return k.label;
  throw new Error(`Nilai ${x} tidak masuk kuadran mana pun`);
};

/** Rumus IFS seperti di contoh jadi, disusun dari params (bukan angka di kode). */
const rumusKuadran = (sel: string): string => {
  const bagian = KUADRAN.map((k) => {
    const syarat: string[] = [];
    if (k.min !== null) syarat.push(`${sel}>=${k.min}`);
    if (k.max !== null) syarat.push(`${sel}<${k.max}`);
    const s = syarat.length === 2 ? `AND(${syarat.join(",")})` : (syarat[0] ?? "TRUE");
    return `${s},"${k.label}"`;
  });
  return `_xlfn.IFS(${bagian.join(",")})`;
};

// ---------- PRNG deterministik ----------
let state = SEED >>> 0;
const rand = (): number => {
  // mulberry32
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const randInt = (a: number, b: number): number => a + Math.floor(rand() * (b - a + 1));
const pilih = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const poisson = (lambda: number): number => {
  if (lambda <= 0) return 0;
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal()));
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L);
  return k - 1;
};

// ---------- data referensi fiktif / publik ----------
const RITEL = [
  { kode: "RA", nama: "Ritel A", porsi: 0.6 },
  { kode: "RB", nama: "Ritel B", porsi: 0.3 },
  { kode: "RC", nama: "Ritel C", porsi: 0.1 },
] as const;
type KodeRitel = (typeof RITEL)[number]["kode"];

// Nama wilayah administratif publik; cabang = kota induk fiktif per wilayah.
const WILAYAH = [
  { prov: "Sumatera Utara", kab: "Kota Medan", cabang: "MEDAN" },
  { prov: "Sumatera Utara", kab: "Kab Deli Serdang", cabang: "MEDAN" },
  { prov: "Sumatera Barat", kab: "Kota Padang", cabang: "PADANG" },
  { prov: "Riau", kab: "Kota Pekanbaru", cabang: "PEKANBARU" },
  { prov: "Kepulauan Riau", kab: "Kota Batam", cabang: "BATAM" },
  { prov: "Sumatera Selatan", kab: "Kota Palembang", cabang: "PALEMBANG" },
  { prov: "Lampung", kab: "Kota Bandar Lampung", cabang: "LAMPUNG" },
  { prov: "Banten", kab: "Kota Tangerang", cabang: "TANGERANG" },
  { prov: "Banten", kab: "Kab Serang", cabang: "SERANG" },
  { prov: "DKI Jakarta", kab: "Kota Jakarta Selatan", cabang: "JAKARTA" },
  { prov: "DKI Jakarta", kab: "Kota Jakarta Timur", cabang: "JAKARTA" },
  { prov: "Jawa Barat", kab: "Kota Bandung", cabang: "BANDUNG" },
  { prov: "Jawa Barat", kab: "Kab Bogor", cabang: "BOGOR" },
  { prov: "Jawa Barat", kab: "Kota Bekasi", cabang: "BEKASI" },
  { prov: "Jawa Tengah", kab: "Kota Semarang", cabang: "SEMARANG" },
  { prov: "DI Yogyakarta", kab: "Kab Sleman", cabang: "YOGYAKARTA" },
  { prov: "Jawa Timur", kab: "Kota Surabaya", cabang: "SURABAYA" },
  { prov: "Jawa Timur", kab: "Kab Sidoarjo", cabang: "SURABAYA" },
  { prov: "Bali", kab: "Kab Badung", cabang: "DENPASAR" },
  { prov: "Kalimantan Timur", kab: "Kota Balikpapan", cabang: "BALIKPAPAN" },
  { prov: "Sulawesi Selatan", kab: "Kota Makassar", cabang: "MAKASSAR" },
] as const;

const KATA = [
  "MAWAR",
  "MELATI",
  "ANGGREK",
  "KENANGA",
  "CEMPAKA",
  "FLAMBOYAN",
  "BERINGIN",
  "CENDANA",
  "MERANTI",
  "JATI",
  "PINUS",
  "BAMBU",
  "KELAPA",
  "DURIAN",
  "MANGGA",
  "RAMBUTAN",
  "NUSA",
  "BAHARI",
  "SENTOSA",
  "MAKMUR",
  "SEJAHTERA",
  "HARAPAN",
  "MERDEKA",
  "PERMAI",
  "INDAH",
  "RAYA",
  "JAYA",
  "LESTARI",
  "ASRI",
  "BARU",
  "UTAMA",
  "TENGAH",
] as const;
const JENIS = ["", "", "", "RAYA", "PASAR", "STASIUN", "PERUM", "TERMINAL", "KAMPUS", "PLAZA"] as const;

// ---------- utilitas tanggal ----------
const hariDalamBulan = (t: number, b: number): number => new Date(Date.UTC(t, b, 0)).getUTCDate();
const tgl = (t: number, b: number, h: number): Date => new Date(Date.UTC(t, b - 1, h));
const indeksBulan = (t: number, b: number): number => t * 12 + (b - 1);
const NAMA_BULAN_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NAMA_BULAN_PANJANG = [
  "JANUARI",
  "FEBRUARI",
  "MARET",
  "APRIL",
  "MEI",
  "JUNI",
  "JULI",
  "AGUSTUS",
  "SEPTEMBER",
  "OKTOBER",
  "NOVEMBER",
  "DESEMBER",
];
const NAMA_BULAN_ID = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGS", "SEP", "OKT", "NOV", "DES"];
/** Selisih bulan penuh seperti DATEDIF(awal, akhir, "M"). */
const datedifM = (awal: Date, akhir: Date): number => {
  let m = (akhir.getUTCFullYear() - awal.getUTCFullYear()) * 12 + (akhir.getUTCMonth() - awal.getUTCMonth());
  if (akhir.getUTCDate() < awal.getUTCDate()) m--;
  return m;
};

// ---------- pembuatan unit ATM ----------
type Bulanan = { total: number; hariKerja: number; harian: number[] | null };
type Unit = {
  id: number;
  ritel: KodeRitel;
  namaAtm: string; // nama pendek di berkas transaksi
  namaLokasi: string; // nama lokasi/toko di laporan & master
  kodeToko: string;
  wilayah: (typeof WILAYAH)[number];
  aktivasi: Date;
  mati: number | null; // indeks bulan mulai 0 transaksi (unit tidak aktif), atau null
  dasar: number; // tingkat rata-rata transaksi per hari
  bulan: Map<number, Bulanan>;
};

const pakaiNama = new Set<string>();
const pakaiKode = new Set<string>();

const buatNama = (r: KodeRitel): { namaAtm: string; namaLokasi: string } => {
  for (;;) {
    const j = pilih(JENIS);
    const kata = [j, pilih(KATA), rand() < 0.5 ? pilih(KATA) : String(randInt(1, 99))].filter(Boolean);
    const namaLokasi = `${RITEL.find((x) => x.kode === r)?.nama} ${kata.map((k) => k[0] + k.slice(1).toLowerCase()).join(" ")}`;
    // Nama di berkas transaksi: huruf besar dan dipotong 20 karakter, seperti aslinya
    const namaAtm = `ATM ${r} ${kata.join(" ")}`.slice(0, 20).trimEnd();
    if (!pakaiNama.has(namaAtm)) {
      pakaiNama.add(namaAtm);
      return { namaAtm, namaLokasi };
    }
  }
};

const buatKode = (): string => {
  const H = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (;;) {
    const k = Array.from({ length: 4 }, () => H[randInt(0, 25)]).join("");
    if (!pakaiKode.has(k)) {
      pakaiKode.add(k);
      return k;
    }
  }
};

const pilihRitel = (): KodeRitel => {
  const x = rand();
  let acc = 0;
  for (const r of RITEL) {
    acc += r.porsi;
    if (x < acc) return r.kode;
  }
  return "RA";
};

const buatAktivasi = (i: number): Date => {
  // Beberapa unit sengaja baru: aktif di bulan lalu atau bulan laporan (kasus tepi "unit baru").
  if (i % 37 === 5) return tgl(TAHUN, BULAN_LAPORAN, randInt(2, 20));
  if (i % 41 === 7) return tgl(TAHUN, BULAN_LALU, randInt(2, 25));
  const tahun = randInt(2015, 2026);
  const bulanMaks = tahun === 2026 ? BULAN_LALU - 1 : 12;
  const b = randInt(tahun === 2015 ? 8 : 1, bulanMaks);
  return tgl(tahun, b, randInt(1, hariDalamBulan(tahun, b)));
};

const iMulai = indeksBulan(RIWAYAT_MULAI.tahun, RIWAYAT_MULAI.bulan);
const iLalu = indeksBulan(TAHUN, BULAN_LALU);
const iLaporan = indeksBulan(TAHUN, BULAN_LAPORAN);

const units: Unit[] = [];
let idBerikut = 1000001;
for (let i = 0; i < JUMLAH_UNIT; i++) {
  const ritel = pilihRitel();
  const { namaAtm, namaLokasi } = buatNama(ritel);
  const aktivasi = buatAktivasi(i);
  const dasar = Math.max(1, Math.exp(3.4 + 0.65 * normal())); // median ~30 txn/hari
  // ~4% unit mati (0 transaksi) mulai bulan tertentu dalam setahun terakhir
  const mati = rand() < 0.04 ? randInt(iLaporan - 10, iLaporan) : null;
  idBerikut += randInt(1, 3); // naik dengan celah acak, selalu unik
  units.push({
    id: idBerikut,
    ritel,
    namaAtm,
    namaLokasi,
    kodeToko: buatKode(),
    wilayah: pilih(WILAYAH),
    aktivasi,
    mati,
    dasar,
    bulan: new Map(),
  });
}

// Isi transaksi per bulan
for (const u of units) {
  const iAktif = indeksBulan(u.aktivasi.getUTCFullYear(), u.aktivasi.getUTCMonth() + 1);
  for (let im = Math.max(iMulai, iAktif); im <= iLaporan; im++) {
    const t = Math.floor(im / 12);
    const b = (im % 12) + 1;
    const hari = hariDalamBulan(t, b);
    const hariAwal = im === iAktif ? u.aktivasi.getUTCDate() : 1;
    // Hari kerja: penuh, kecuali bulan aktivasi atau sesekali ada hari mesin tidak beroperasi
    const libur = rand() < 0.07 ? randInt(1, 10) : 0;
    const hariKerja = Math.max(1, hari - hariAwal + 1 - libur);
    const mati = u.mati !== null && im >= u.mati;
    const musim = 1 + 0.08 * Math.sin((2 * Math.PI * (b - 1)) / 12);
    const lambda = mati ? 0 : u.dasar * musim * (1 + 0.12 * normal());
    // Harian hanya untuk bulan lalu dan bulan laporan (bahan sheet "Data AO")
    if (im >= iLalu) {
      const harian = Array.from({ length: 31 }, () => 0);
      const hariLibur = new Set<number>();
      while (hariLibur.size < libur) hariLibur.add(randInt(hariAwal, hari));
      for (let h = hariAwal; h <= hari; h++) if (!hariLibur.has(h)) harian[h - 1] = poisson(Math.max(0, lambda));
      const total = harian.reduce((a, x) => a + x, 0);
      u.bulan.set(im, { total, hariKerja, harian });
    } else {
      u.bulan.set(im, { total: Math.round(Math.max(0, lambda) * hariKerja), hariKerja, harian: null });
    }
  }
}

const rata = (m: Bulanan | undefined): number | null => (m ? m.total / m.hariKerja : null);

/**
 * Sel rumus dengan nilai cache. exceljs tidak menulis nilai cache 0 (dibaca kembali sebagai kosong),
 * jadi hasil 0 ditulis sebagai angka 0 biasa tanpa rumus. Dicatat di docs/data_dummy.md.
 */
const rumus = (formula: string, result: number): ExcelJS.CellValue => (result === 0 ? 0 : { formula, result });

// ---------- penulisan workbook ----------
const workbookBaru = (): ExcelJS.Workbook => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "laporan-atm-etl (dummy)";
  wb.lastModifiedBy = "laporan-atm-etl (dummy)";
  wb.created = TGL_METADATA;
  wb.modified = TGL_METADATA;
  return wb;
};

// Urutan baris diacak (deterministik) agar tidak sama dengan urutan ID, seperti berkas asli
const acak = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};

const BLOK_TANGGAL: [number, number][] = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 9],
  [10, 11],
  [12, 14],
  [15, 17],
  [18, 20],
  [21, 23],
  [24, 25],
  [26, 28],
  [29, 30],
  [31, 31],
];

/** Sheet "Data AO": pasangan kolom [nama ATM, jumlah] per blok tanggal, lalu Total (rumus SUM). */
const tulisDataAO = (wb: ExcelJS.Workbook, nama: string, im: number): void => {
  const ws = wb.addWorksheet(nama);
  BLOK_TANGGAL.forEach(([a, b], k) => {
    ws.getCell(1, 1 + 3 * k).value = a === b ? String(a) : `${a}-${b}`;
  });
  const kolTotal = 1 + 3 * BLOK_TANGGAL.length;
  ws.getCell(1, kolTotal).value = "Total";
  const aktif = units.filter((u) => u.bulan.has(im));
  acak(aktif).forEach((u, n) => {
    const r = n + 2;
    const m = u.bulan.get(im) as Bulanan;
    const harian = m.harian as number[];
    const selJumlah: string[] = [];
    BLOK_TANGGAL.forEach(([a, b], k) => {
      ws.getCell(r, 1 + 3 * k).value = u.namaAtm;
      let s = 0;
      for (let h = a; h <= b; h++) s += harian[h - 1] ?? 0;
      const c = ws.getCell(r, 2 + 3 * k);
      c.value = s;
      selJumlah.push(c.address);
    });
    ws.getCell(r, kolTotal).value = u.namaAtm;
    ws.getCell(r, kolTotal + 1).value = rumus(`SUM(${selJumlah.join(",")})`, m.total);
  });
};

/** Sheet "olahan ulang": riwayat rata-rata per bulan, blok per tahun diakhiri kolom Average. */
const tulisOlahanUlang = (wb: ExcelJS.Workbook): void => {
  const ws = wb.addWorksheet("olahan ulang");
  ws.getCell("A1").value = 1;
  ws.getCell("B1").value = "Nama Lokasi";
  ws.getCell("C1").value = "Batch";
  ws.getCell("D1").value = "Tgl mulai operasi";
  // Susun kolom: tiap tahun Jan..Des (tahun berjalan s.d. bulan laporan) lalu Average
  const kolom: { im: number | null; tahun: number; dari?: number; sampai?: number }[] = [];
  for (let t = RIWAYAT_MULAI.tahun; t <= TAHUN; t++) {
    const awal = kolom.length;
    const bMaks = t === TAHUN ? BULAN_LAPORAN : 12;
    for (let b = 1; b <= bMaks; b++) kolom.push({ im: indeksBulan(t, b), tahun: t });
    kolom.push({ im: null, tahun: t, dari: awal, sampai: kolom.length - 1 });
  }
  kolom.forEach((k, j) => {
    const c = 5 + j;
    ws.getCell(1, c).value = k.im === null ? "Average" : NAMA_BULAN_EN[k.im % 12];
    ws.getCell(2, c).value = k.tahun;
  });
  acak(units.filter((u) => u.bulan.size > 0 && indeksBulan(u.aktivasi.getUTCFullYear(), u.aktivasi.getUTCMonth() + 1) <= iLalu)).forEach(
    (u, n) => {
      const r = n + 4;
      ws.getCell(r, 1).value = u.id;
      ws.getCell(r, 2).value = u.namaAtm;
      ws.getCell(r, 3).value = `Ke-${u.aktivasi.getUTCFullYear() - 2014}`;
      ws.getCell(r, 4).value = u.aktivasi;
      ws.getCell(r, 4).numFmt = "dd/mm/yyyy";
      kolom.forEach((k, j) => {
        const c = 5 + j;
        if (k.im !== null) {
          // Riwayat diisi s.d. bulan lalu; bulan laporan dihitung dari "Data AO"
          const v = k.im <= iLalu ? rata(u.bulan.get(k.im)) : null;
          if (v !== null) ws.getCell(r, c).value = v;
        } else {
          const nilai = kolom
            .slice(k.dari, (k.sampai ?? 0) + 1)
            .map((x) => (x.im !== null && x.im <= iLalu ? rata(u.bulan.get(x.im)) : null))
            .filter((x): x is number => x !== null);
          const a = ws.getCell(r, 5 + (k.dari ?? 0)).address;
          const z = ws.getCell(r, 5 + (k.sampai ?? 0)).address;
          ws.getCell(r, c).value = {
            formula: `AVERAGE(${a}:${z})`,
            result: nilai.length ? nilai.reduce((s, x) => s + x, 0) / nilai.length : { error: "#DIV/0!" },
          } as ExcelJS.CellFormulaValue;
        }
      });
    },
  );
};

const HEADER_MASTER = [
  "NO",
  "NO UPA",
  "TGL UPA",
  "KODE DC",
  "CABANG",
  "KODE TOKO",
  "NAMA TOKO",
  "STATUS",
  "JENIS BANK",
  "NAMA KANTOR BANK",
  "POSISI ATM",
  "TGL KIRIM MESIN",
  "TIPE MESIN ATM",
  "TGL AKTIF MESIN",
  "NO PKS",
  "PERIODE SEWA AWAL",
  "PERIODE SEWA AKHIR",
  "HARGA SEWA NEONBOX RP",
  "HARGA SEWA PER BLN RP",
  "TOTAL HARGA SEWA RP",
  "KETERANGAN PPN",
  "TGL KIRIM PKS",
  "TGL PKS KEMBALI",
  "NO MEMO PENAGIHAN",
  "TGL KIRIM MEMO PENAGIHAN",
  "TOKO LAMA",
  "ALASAN RELOKASI",
  "TGL RELOKASI",
  "NO ADDENDUM",
  "ID ATM",
  "NO INVOICE",
  "TGL INVOICE",
  "NO BBT",
  "TGL BBT",
  "NILAI BBT RP",
];

/** Master ATM: judul di baris 1, header di baris 5, data mulai baris 6 (seperti aslinya). Hanya Ritel A. */
const tulisMaster = (wb: ExcelJS.Workbook): void => {
  const ws = wb.addWorksheet("Daftar ATM Aktif & Out");
  ws.getCell("A1").value = `LAPORAN ATM AKTIF & OUT ${NAMA_BULAN_PANJANG[BULAN_LAPORAN - 1]} ${TAHUN}`;
  HEADER_MASTER.forEach((h, j) => {
    ws.getCell(5, j + 1).value = h;
  });
  const kodeDc = new Map<string, string>();
  units
    .filter((u) => u.ritel === "RA" && u.aktivasi <= tgl(TAHUN, BULAN_LAPORAN, hariDalamBulan(TAHUN, BULAN_LAPORAN)))
    .sort((a, b) => a.wilayah.cabang.localeCompare(b.wilayah.cabang) || a.kodeToko.localeCompare(b.kodeToko))
    .forEach((u, n) => {
      if (!kodeDc.has(u.wilayah.cabang)) kodeDc.set(u.wilayah.cabang, `D${String(kodeDc.size + 1).padStart(3, "0")}`);
      const out = u.mati !== null && u.mati <= iLaporan;
      const baris: Record<string, ExcelJS.CellValue> = {
        NO: n + 1,
        "NO UPA": `UPA/${String(1000 + n)}`,
        "KODE DC": kodeDc.get(u.wilayah.cabang) ?? null,
        CABANG: u.wilayah.cabang,
        "KODE TOKO": u.kodeToko,
        "NAMA TOKO": u.namaLokasi,
        STATUS: out ? "OUT" : "AKTIF",
        "JENIS BANK": "PT X",
        "POSISI ATM": pilih(["LANTAI 1", "LANTAI 1", "LANTAI 2", "TARIK TUNAI"]),
        "TGL AKTIF MESIN": u.aktivasi,
        "ID ATM": u.id,
      };
      HEADER_MASTER.forEach((h, j) => {
        const v = baris[h];
        if (v !== undefined && v !== null) ws.getCell(6 + n, j + 1).value = v;
      });
      ws.getCell(6 + n, HEADER_MASTER.indexOf("TGL AKTIF MESIN") + 1).numFmt = "dd/mm/yyyy";
    });
};

/** Laporan jadi (sheet ALL) untuk bulan tertentu tahun laporan, struktur mengikuti contoh jadi. */
const tulisLaporanJadi = (wb: ExcelJS.Workbook, BULAN_LALU: number): void => {
  const iLalu = indeksBulan(TAHUN, BULAN_LALU);
  const ws = wb.addWorksheet("ALL");
  const bulanTahun = Array.from({ length: BULAN_LALU }, (_, k) => k + 1); // Jan..bulan itu
  const nm = (b: number): string => NAMA_BULAN_ID[b - 1] as string;
  const lalu = nm(BULAN_LALU);
  const sebelum = nm(BULAN_LALU - 1);
  const header = [
    "No ",
    "STORE",
    "ID",
    `AVG JAN-${lalu}`,
    "Q AVG",
    "KODE",
    "NAMA LOKASI",
    "CABANG",
    "TGL AKTIVASI",
    "USIA",
    "PROPINSI",
    "KAB/KOTA",
    "WORKING DAYS",
    "TOTAL TXN",
    ...bulanTahun.map((b) => `AVG ${nm(b)}`),
    `${lalu} VS ${sebelum}`,
    "% GROWTH",
    ...bulanTahun.map((b) => `Q ${nm(b)}`),
  ];
  header.forEach((h, j) => {
    ws.getCell(1, j + 1).value = h;
  });
  const col = (h: string): number => header.indexOf(h) + 1;
  const huruf = (c: number): string => ws.getColumn(c).letter;
  const tanggalAcuan = tgl(TAHUN, BULAN_LALU, hariDalamBulan(TAHUN, BULAN_LALU));
  const kodeStore: Record<KodeRitel, string> = { RA: "RA", RB: "RB", RC: "RC" };

  units
    .filter((u) => u.bulan.has(iLalu))
    .sort((a, b) => a.ritel.localeCompare(b.ritel) || a.id - b.id)
    .forEach((u, n) => {
      const r = n + 3; // data mulai baris 3 seperti contoh jadi
      const mLalu = u.bulan.get(iLalu) as Bulanan;
      const avg = bulanTahun.map((b) => rata(u.bulan.get(indeksBulan(TAHUN, b))));
      const set = (h: string, v: ExcelJS.CellValue): void => {
        ws.getCell(r, col(h)).value = v;
      };
      set("No ", n + 1);
      set("STORE", kodeStore[u.ritel]);
      set("ID", u.id);
      set("KODE", u.kodeToko);
      set("NAMA LOKASI", u.namaLokasi);
      set("CABANG", u.wilayah.cabang);
      set("TGL AKTIVASI", u.aktivasi);
      ws.getCell(r, col("TGL AKTIVASI")).numFmt = "dd/mm/yyyy";
      // Contoh jadi memakai DATEDIF(..., TODAY()); di dummy ditulis nilai terhadap tanggal acuan akhir bulan
      set("USIA", datedifM(u.aktivasi, tanggalAcuan));
      set("PROPINSI", u.wilayah.prov);
      set("KAB/KOTA", u.wilayah.kab);
      set("WORKING DAYS", mLalu.hariKerja);
      set("TOTAL TXN", mLalu.total);
      bulanTahun.forEach((b, k) => {
        const v = avg[k] ?? null;
        if (b === BULAN_LALU) {
          const sN = `${huruf(col("TOTAL TXN"))}${r}`;
          const sM = `${huruf(col("WORKING DAYS"))}${r}`;
          set(`AVG ${nm(b)}`, rumus(`SUM(${sN}/${sM})`, v ?? 0));
        } else if (v !== null) set(`AVG ${nm(b)}`, v);
        if (v !== null) {
          const sel = `${huruf(col(`AVG ${nm(b)}`))}${r}`;
          set(`Q ${nm(b)}`, b === BULAN_LALU ? { formula: rumusKuadran(sel), result: labelKuadran(v) } : labelKuadran(v));
        }
      });
      const ada = avg.filter((x): x is number => x !== null);
      const rataSemua = ada.reduce((s, x) => s + x, 0) / ada.length;
      const sAwal = `${huruf(col(`AVG ${nm(1)}`))}${r}`;
      const sAkhir = `${huruf(col(`AVG ${lalu}`))}${r}`;
      const sSebelum = `${huruf(col(`AVG ${sebelum}`))}${r}`;
      set(`AVG JAN-${lalu}`, rumus(`AVERAGE(${sAwal}:${sAkhir})`, rataSemua));
      const sAvg = `${huruf(col(`AVG JAN-${lalu}`))}${r}`;
      set("Q AVG", { formula: rumusKuadran(sAvg), result: labelKuadran(rataSemua) });
      const vLalu = avg[BULAN_LALU - 1] ?? 0;
      const vSebelum = avg[BULAN_LALU - 2] ?? null;
      set(`${lalu} VS ${sebelum}`, rumus(`${sAkhir}-${sSebelum}`, vLalu - (vSebelum ?? 0)));
      set(
        "% GROWTH",
        vSebelum
          ? rumus(`(${sAkhir}-${sSebelum})/${sSebelum}`, (vLalu - vSebelum) / vSebelum)
          : ({ formula: `(${sAkhir}-${sSebelum})/${sSebelum}`, result: { error: "#DIV/0!" } } as ExcelJS.CellFormulaValue),
      );
    });
};

// ---------- jalankan ----------
mkdirSync(OUT, { recursive: true });

const wbTrx = workbookBaru();
tulisOlahanUlang(wbTrx);
tulisDataAO(wbTrx, `Data AO July 31 (${TAHUN})`, iLalu);
tulisDataAO(wbTrx, `Data AO Aug 31 (${TAHUN})`, iLaporan);
await wbTrx.xlsx.writeFile(join(OUT, `dummy_transaksi_${TAHUN}-${String(BULAN_LAPORAN).padStart(2, "0")}.xlsx`));

const wbMaster = workbookBaru();
tulisMaster(wbMaster);
await wbMaster.xlsx.writeFile(join(OUT, "dummy_master_atm.xlsx"));

const wbLapor = workbookBaru();
tulisLaporanJadi(wbLapor, BULAN_LALU);
await wbLapor.xlsx.writeFile(join(OUT, `dummy_laporan_${TAHUN}-${String(BULAN_LALU).padStart(2, "0")}.xlsx`));

// Laporan jadi dua bulan lalu: sumber riwayat bila sistem menyusun laporan bulan lalu, sehingga hasilnya
// bisa direkonsiliasi sel per sel dengan laporan jadi bulan lalu (BACKLOG S4-05).
const wbLapor2 = workbookBaru();
tulisLaporanJadi(wbLapor2, BULAN_LALU - 1);
await wbLapor2.xlsx.writeFile(join(OUT, `dummy_laporan_${TAHUN}-${String(BULAN_LALU - 1).padStart(2, "0")}.xlsx`));

// Ringkasan isi (bahan pengecekan dan dokumentasi)
const hitungKuadran = (im: number): Record<string, number> => {
  const h: Record<string, number> = {};
  for (const u of units) {
    const v = rata(u.bulan.get(im));
    if (v !== null) h[labelKuadran(v)] = (h[labelKuadran(v)] ?? 0) + 1;
  }
  return h;
};
const ringkasan = {
  seed: SEED,
  jumlah_unit: units.length,
  per_ritel: Object.fromEntries(RITEL.map((r) => [r.nama, units.filter((u) => u.ritel === r.kode).length])),
  unit_baru_bulan_lalu: units.filter((u) => u.aktivasi.getUTCFullYear() === TAHUN && u.aktivasi.getUTCMonth() + 1 === BULAN_LALU).length,
  unit_baru_bulan_laporan: units.filter((u) => u.aktivasi.getUTCFullYear() === TAHUN && u.aktivasi.getUTCMonth() + 1 === BULAN_LAPORAN)
    .length,
  unit_mati_bulan_laporan: units.filter((u) => u.mati !== null && u.mati <= iLaporan).length,
  unit_hari_kerja_kurang_bulan_laporan: units.filter((u) => {
    const m = u.bulan.get(iLaporan);
    return m !== undefined && m.hariKerja < hariDalamBulan(TAHUN, BULAN_LAPORAN);
  }).length,
  sebaran_kuadran_bulan_lalu: hitungKuadran(iLalu),
  sebaran_kuadran_bulan_laporan: hitungKuadran(iLaporan),
};
writeFileSync(join(OUT, "dummy_ringkasan.json"), `${JSON.stringify(ringkasan, null, 2)}\n`);
console.log(JSON.stringify(ringkasan, null, 2));
