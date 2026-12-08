/** Utilitas sel Excel dan teks: nilai cache rumus, normalisasi header, kemiripan teks (ditulis sendiri). */
import type ExcelJS from "exceljs";

export type Nilai = string | number | boolean | Date | null;

/** Nilai sel apa adanya: rumus -> nilai cache, rich text -> teks, error -> kode error, kosong -> null. */
export const nilaiSel = (v: ExcelJS.CellValue | undefined): Nilai => {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v.trim() === "" ? null : v;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    if ("formula" in v || "sharedFormula" in v) {
      const r = (v as { result?: unknown }).result;
      if (r === undefined || r === null) return null;
      if (typeof r === "object" && r !== null && !(r instanceof Date) && "error" in r) return String((r as { error: unknown }).error);
      return nilaiSel(r as ExcelJS.CellValue);
    }
    if ("richText" in v) return v.richText.map((t) => t.text).join("") || null;
    if ("error" in v) return String(v.error);
    if ("text" in v) return String(v.text);
  }
  return null;
};

/** Normalisasi header: huruf besar, selain huruf/angka jadi spasi, spasi dirapatkan. */
export const norm = (s: string): string =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** Kemiripan Dice berbasis bigram (0..1) atas teks ternormalisasi tanpa spasi. */
export const kemiripan = (a: string, b: string): number => {
  const x = norm(a).replace(/ /g, "");
  const y = norm(b).replace(/ /g, "");
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const big = (s: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const bx = big(x);
  const by = big(y);
  let sama = 0;
  for (const [g, n] of bx) sama += Math.min(n, by.get(g) ?? 0);
  return (2 * sama) / (x.length - 1 + (y.length - 1));
};

export const teks = (v: Nilai): string | null => {
  if (v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s === "" ? null : s;
};

/** Angka atau null; undefined berarti ada isi tetapi bukan angka. */
export const angka = (v: Nilai): number | null | undefined => {
  if (v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") {
    const s = v.trim().replace(/\s/g, "");
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    return undefined;
  }
  return undefined;
};

/** Tanggal (UTC) atau null; undefined berarti ada isi tetapi bukan tanggal yang sah. */
export const tanggal = (v: Nilai): Date | null | undefined => {
  if (v === null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v;
  if (typeof v === "number" && v > 0 && v < 100000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
  if (typeof v === "string") {
    const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v.trim());
    if (m) {
      const [h, b, t] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const d = new Date(Date.UTC(t, b - 1, h));
      if (d.getUTCFullYear() === t && d.getUTCMonth() === b - 1 && d.getUTCDate() === h) return d;
    }
  }
  return undefined;
};
