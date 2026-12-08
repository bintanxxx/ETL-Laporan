/**
 * Pembaca workbook (S2-02). Menghasilkan grid nilai per sheet yang tidak bergantung pada exceljs:
 *   - nilai sel = nilai cache rumus (bukan rumusnya), rich text -> teks, error -> kode error;
 *   - teks rumus disimpan terpisah (untuk ekstraksi struktur dan rekonsiliasi);
 *   - mode biasa (seluruh workbook dimuat) atau streaming (WorkbookReader; hanya sheet terpilih yang
 *     disimpan) untuk berkas besar. Mode "otomatis" memilih streaming bila ukuran berkas >= ambang.
 * Profil sumber (src/profil.ts) bekerja di atas Lembar, sehingga mudah diuji tanpa berkas Excel.
 */
import { statSync } from "node:fs";
import { basename } from "node:path";
import ExcelJS from "exceljs";
import { type Nilai, nilaiSel } from "./excel.ts";

export type Lembar = {
  nama: string;
  /** Baris terakhir yang berisi (1-based). */
  jumlahBaris: number;
  /** Kolom terakhir yang berisi (1-based). */
  jumlahKolom: number;
  /** Nilai sel (1-based); null bila kosong. */
  sel: (r: number, c: number) => Nilai;
  /** Teks rumus sel (tanpa "="), null bila bukan rumus. */
  rumus: (r: number, c: number) => string | null;
};

export type BukuKerja = { berkas: string; namaLembar: string[]; lembar: Map<string, Lembar>; mode: "biasa" | "streaming" };

export type OpsiBaca = {
  mode?: "biasa" | "streaming" | "otomatis";
  /** Ambang ukuran berkas untuk mode otomatis (byte). */
  ambangStreaming?: number;
  /** Hanya sheet yang lolos predikat yang disimpan isinya (nama tetap dicatat semua). */
  pilihLembar?: (nama: string) => boolean;
  /** Simpan teks rumus (perlu untuk ekstraksi struktur; boros memori untuk berkas besar). */
  simpanRumus?: boolean;
};

export const AMBANG_STREAMING = 20 * 1024 * 1024;

/** Lembar dari larik baris (baris[0] = baris 1). Dipakai uji dan pembaca. */
export const lembarDariLarik = (nama: string, baris: Nilai[][], rumus?: Map<string, string>): Lembar => {
  const jumlahKolom = baris.reduce((m, r) => {
    for (let c = r.length - 1; c >= 0; c--) if (r[c] !== null && r[c] !== undefined) return Math.max(m, c + 1);
    return m;
  }, 0);
  let jumlahBaris = 0;
  baris.forEach((r, i) => {
    if (r.some((v) => v !== null && v !== undefined)) jumlahBaris = i + 1;
  });
  return {
    nama,
    jumlahBaris,
    jumlahKolom,
    sel: (r, c) => baris[r - 1]?.[c - 1] ?? null,
    rumus: (r, c) => rumus?.get(`${r}:${c}`) ?? null,
  };
};

const teksRumus = (v: ExcelJS.CellValue | undefined): string | null => {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("formula" in v && typeof v.formula === "string") return v.formula;
    if ("sharedFormula" in v && typeof v.sharedFormula === "string") return `(shared ${v.sharedFormula})`;
  }
  return null;
};

/**
 * Nilai sel dengan perbaikan bug exceljs: getter `cell.value` membuang hasil rumus yang falsy (0, false, "")
 * karena menyalin dengan `if (value)`, sedangkan `cell.result` tetap benar. Tanpa perbaikan ini total
 * transaksi unit mati (=SUM(...) bernilai 0) terbaca kosong.
 */
export const nilaiCell = (cell: ExcelJS.Cell): ExcelJS.CellValue => {
  const v = cell.value;
  if (!v || typeof v !== "object" || !("formula" in v || "sharedFormula" in v)) return v;
  const r = (cell as unknown as { result?: unknown }).result;
  // Pembaca streaming exceljs mem-parseFloat hasil rumus bertipe error (#DIV/0!, #N/A) -> NaN; kode error hilang.
  if (typeof r === "number" && Number.isNaN(r)) return { ...(v as object), result: { error: "#ERROR" } } as unknown as ExcelJS.CellValue;
  if (r !== undefined && (v as { result?: unknown }).result === undefined)
    return { ...(v as object), result: r } as unknown as ExcelJS.CellValue;
  return v;
};

type Pengumpul = { baris: Nilai[][]; rumus: Map<string, string> };
const kumpulkanSel = (k: Pengumpul, r: number, c: number, v: ExcelJS.CellValue, simpanRumus: boolean): void => {
  const n = nilaiSel(v);
  if (n !== null) {
    let row = k.baris[r - 1];
    if (!row) {
      row = [];
      k.baris[r - 1] = row;
    }
    row[c - 1] = n;
  }
  if (simpanRumus) {
    const f = teksRumus(v);
    if (f) k.rumus.set(`${r}:${c}`, f);
  }
};
const rapikan = (k: Pengumpul): Nilai[][] => Array.from(k.baris, (r) => (r ? Array.from(r, (v) => v ?? null) : []));

/** Buka workbook dan ubah sheet terpilih menjadi Lembar. */
export const bukaBukuKerja = async (berkas: string, opsi: OpsiBaca = {}): Promise<BukuKerja> => {
  const pilih = opsi.pilihLembar ?? (() => true);
  const simpanRumus = opsi.simpanRumus ?? false;
  let mode = opsi.mode ?? "otomatis";
  if (mode === "otomatis") mode = statSync(berkas).size >= (opsi.ambangStreaming ?? AMBANG_STREAMING) ? "streaming" : "biasa";
  const namaLembar: string[] = [];
  const lembar = new Map<string, Lembar>();

  if (mode === "biasa") {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(berkas);
    for (const ws of wb.worksheets) {
      namaLembar.push(ws.name);
      if (!pilih(ws.name)) continue;
      const k: Pengumpul = { baris: [], rumus: new Map() };
      ws.eachRow({ includeEmpty: false }, (row, r) => {
        row.eachCell({ includeEmpty: false }, (cell, c) => kumpulkanSel(k, r, c, nilaiCell(cell), simpanRumus));
      });
      lembar.set(ws.name, lembarDariLarik(ws.name, rapikan(k), k.rumus));
    }
    return { berkas: basename(berkas), namaLembar, lembar, mode };
  }

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(berkas, {
    sharedStrings: "cache",
    worksheets: "emit",
    styles: "cache", // perlu agar sel bertipe tanggal terbaca sebagai Date
    hyperlinks: "ignore",
  });
  for await (const wsr of reader) {
    const ws = wsr as unknown as { name: string; [Symbol.asyncIterator](): AsyncIterator<ExcelJS.Row> };
    namaLembar.push(ws.name);
    const simpan = pilih(ws.name);
    const k: Pengumpul = { baris: [], rumus: new Map() };
    for await (const row of ws) {
      if (!simpan) continue; // tetap diiterasi agar pembaca maju ke sheet berikutnya
      row.eachCell({ includeEmpty: false }, (cell, c) => kumpulkanSel(k, row.number, c, nilaiCell(cell), simpanRumus));
    }
    if (simpan) lembar.set(ws.name, lembarDariLarik(ws.name, rapikan(k), k.rumus));
  }
  return { berkas: basename(berkas), namaLembar, lembar, mode };
};
