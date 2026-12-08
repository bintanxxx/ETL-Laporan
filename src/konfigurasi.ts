/**
 * Skema zod untuk seluruh konfigurasi: parameter bisnis (config/params.yaml), profil sumber
 * (config/profiles/*.yaml) dan katalog analisis (config/katalog_analisis.yaml).
 * Konfigurasi yang tidak sah ditolak saat dimuat dengan pesan yang menyebut letak kesalahannya.
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

/** Format pesan galat zod: satu baris per masalah, dengan jalur kunci. */
export const pesanZod = (e: z.ZodError): string =>
  e.issues.map((i) => `${i.path.length ? i.path.join(".") : "(akar)"}: ${i.message}`).join("; ");

const muatYaml = <T>(berkas: string, skema: z.ZodType<T>, jenis: string): T => {
  let mentah: unknown;
  try {
    mentah = parse(readFileSync(berkas, "utf8"));
  } catch (e) {
    throw new Error(`${jenis} ${berkas} tidak bisa dibaca: ${e instanceof Error ? e.message : String(e)}`);
  }
  const r = skema.safeParse(mentah);
  if (!r.success) throw new Error(`${jenis} ${berkas} tidak sah: ${pesanZod(r.error)}`);
  return r.data;
};

// ---------------------------------------------------------------- params.yaml
const tanggalIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "harus YYYY-MM-DD");
const batas = z.number().nonnegative().nullable();

const SkemaKuadran = z.object({ label: z.string().min(1), min: batas, max: batas });

/** Rentang kuadran harus urut naik, bersambung (max = min berikutnya), tanpa celah atau tumpang tindih. */
const kuadranBersambung = (ks: z.infer<typeof SkemaKuadran>[], ctx: z.RefinementCtx): void => {
  ks.forEach((k, i) => {
    if (k.min !== null && k.max !== null && k.min >= k.max)
      ctx.addIssue({ code: "custom", path: [i], message: `min (${k.min}) harus < max (${k.max})` });
    if (i === 0 && k.min !== null) ctx.addIssue({ code: "custom", path: [i, "min"], message: "kuadran pertama harus min: null" });
    if (i === ks.length - 1 && k.max !== null)
      ctx.addIssue({ code: "custom", path: [i, "max"], message: "kuadran terakhir harus max: null" });
    const lanjut = ks[i + 1];
    if (lanjut && k.max !== lanjut.min)
      ctx.addIssue({
        code: "custom",
        path: [i, "max"],
        message: `max (${k.max}) harus sama dengan min kuadran berikutnya (${lanjut.min})`,
      });
  });
  const label = ks.map((k) => k.label);
  if (new Set(label).size !== label.length) ctx.addIssue({ code: "custom", message: "label kuadran ganda" });
};

const SkemaKelompokUsia = z.object({ label: z.string().min(1), max: z.number().int().positive().nullable() });

export const SkemaParams = z
  .object({
    kuadran_berlaku_mulai: tanggalIso,
    kuadran: z.array(SkemaKuadran).min(1).superRefine(kuadranBersambung),
    /** Versi ambang lama/baru (opsional). Tiap versi: tanggal berlaku + daftar kuadran. */
    kuadran_versi_lain: z
      .array(z.object({ berlaku_mulai: tanggalIso, kuadran: z.array(SkemaKuadran).min(1).superRefine(kuadranBersambung) }))
      .default([]),
    ritel: z
      .array(z.object({ kode: z.string().regex(/^[A-Z0-9]+$/, "kode huruf besar"), nama: z.string().min(1) }))
      .min(1)
      .refine((rs) => new Set(rs.map((r) => r.kode)).size === rs.length, "kode ritel ganda"),
    hari_kerja: z.object({ metode: z.enum(["kalender_sejak_aktivasi"]) }),
    hari_kerja_nol: z.object({ kuadran: z.enum(["kosong"]) }).default({ kuadran: "kosong" }),
    unit_baru: z.object({ growth: z.enum(["kosong", "div0"]) }),
    usia: z.object({ acuan: z.enum(["akhir_bulan"]) }).default({ acuan: "akhir_bulan" }),
    laporan: z
      .object({
        mode: z.enum(["rumus", "nilai"]),
        sheet_per_ritel: z.boolean(),
        sheet_khusus_ritel: z.string().nullable(),
      })
      .default({ mode: "rumus", sheet_per_ritel: true, sheet_khusus_ritel: null }),
    master: z.object({ ritel_kode: z.string().nullable() }).default({ ritel_kode: null }),
    riwayat: z
      .object({ sumber: z.array(z.enum(["laporan_lalu", "olahan_ulang"])).min(1) })
      .default({ sumber: ["laporan_lalu", "olahan_ulang"] }),
    kelompok_usia: z
      .array(SkemaKelompokUsia)
      .min(1)
      .superRefine((ks, ctx) => {
        ks.forEach((k, i) => {
          const sebelum = ks[i - 1];
          if (sebelum && (sebelum.max === null || (k.max !== null && k.max <= sebelum.max)))
            ctx.addIssue({ code: "custom", path: [i, "max"], message: "batas kelompok usia harus naik" });
        });
        if (ks[ks.length - 1]?.max !== null) ctx.addIssue({ code: "custom", message: "kelompok usia terakhir harus max: null" });
      }),
    wilayah: z
      .object({ referensi: z.string().min(1), skor_minimum: z.number().min(0).max(1) })
      .default({ referensi: "config/referensi/wilayah.csv", skor_minimum: 0.85 }),
  })
  .superRefine((p, ctx) => {
    const ritel = new Set(p.ritel.map((r) => r.kode));
    if (p.master.ritel_kode !== null && !ritel.has(p.master.ritel_kode))
      ctx.addIssue({ code: "custom", path: ["master", "ritel_kode"], message: "harus kode ritel yang ada di params.ritel" });
    if (p.laporan.sheet_khusus_ritel !== null && !ritel.has(p.laporan.sheet_khusus_ritel))
      ctx.addIssue({ code: "custom", path: ["laporan", "sheet_khusus_ritel"], message: "harus kode ritel yang ada di params.ritel" });
    const tgl = [p.kuadran_berlaku_mulai, ...p.kuadran_versi_lain.map((v) => v.berlaku_mulai)];
    if (new Set(tgl).size !== tgl.length) ctx.addIssue({ code: "custom", path: ["kuadran_versi_lain"], message: "tanggal berlaku ganda" });
  });

export type Params = z.infer<typeof SkemaParams>;
export type Kuadran = z.infer<typeof SkemaKuadran>;

export const muatParams = (berkas = "config/params.yaml"): Params => muatYaml(berkas, SkemaParams, "Parameter");

/** Seluruh versi ambang kuadran, urut tanggal berlaku naik. */
export const versiKuadran = (p: Params): { berlaku_mulai: string; kuadran: Kuadran[] }[] =>
  [{ berlaku_mulai: p.kuadran_berlaku_mulai, kuadran: p.kuadran }, ...p.kuadran_versi_lain].sort((a, b) =>
    a.berlaku_mulai.localeCompare(b.berlaku_mulai),
  );

/** Ambang kuadran yang berlaku pada tanggal acuan (YYYY-MM-DD): versi dengan berlaku_mulai terbesar <= acuan. */
export const kuadranBerlaku = (p: Params, acuan: string): Kuadran[] => {
  let pilih: Kuadran[] | null = null;
  for (const v of versiKuadran(p)) if (v.berlaku_mulai <= acuan) pilih = v.kuadran;
  if (!pilih) throw new Error(`Tidak ada ambang kuadran yang berlaku pada ${acuan}`);
  return pilih;
};

// ---------------------------------------------------------------- profil sumber
const SkemaKolomProfil = z
  .object({
    nama: z.string().regex(/^[a-z][a-z0-9_]*$/, "huruf kecil + garis bawah"),
    alias: z.array(z.coerce.string()).default([]),
    posisi: z.number().int().positive().nullable().default(null),
    relatif: z.object({ kolom: z.string(), geser: z.number().int() }).nullable().default(null),
    tipe: z.enum(["teks", "angka", "tanggal"]),
    wajib: z.boolean().default(false),
  })
  .refine((k) => k.alias.length > 0 || k.relatif !== null, "kolom butuh alias atau relatif");

export const SkemaProfil = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    versi: z.number().int().positive(),
    sheet: z
      .object({ nama: z.array(z.string()).default([]), pola: z.string().nullable().default(null) })
      .refine((s) => s.nama.length > 0 || s.pola !== null, "sheet.nama atau sheet.pola wajib"),
    header: z.object({ baris: z.number().int().positive(), cari_sampai: z.number().int().positive() }),
    data_offset: z.number().int().positive(),
    kolom: z.array(SkemaKolomProfil).min(1),
    /** Seri kolom berulang (misalnya AVG per bulan). Kunci = grup tangkapan pertama pola; bila label_offset > 0,
     *  teks sel label_offset baris di bawah header ditambahkan ke kunci (misalnya tahun). */
    seri: z
      .array(z.object({ nama: z.string().regex(/^[a-z][a-z0-9_]*$/), pola: z.string(), label_offset: z.number().int().min(0).default(0) }))
      .default([]),
    abaikan_pola: z.array(z.string()).default([]),
    /** Kolom yang nilainya harus unik di sheet (cek duplikat lintas baris). */
    kunci: z.array(z.string()).default([]),
    toleransi: z
      .object({ otomatis: z.number().min(0).max(1), konfirmasi: z.number().min(0).max(1) })
      .refine((t) => t.konfirmasi <= t.otomatis, "toleransi.konfirmasi harus <= toleransi.otomatis"),
  })
  .superRefine((p, ctx) => {
    const nama = p.kolom.map((k) => k.nama);
    if (new Set(nama).size !== nama.length) ctx.addIssue({ code: "custom", path: ["kolom"], message: "nama kolom ganda" });
    for (const k of p.kunci)
      if (!nama.includes(k)) ctx.addIssue({ code: "custom", path: ["kunci"], message: `kolom kunci "${k}" tidak ada` });
    p.kolom.forEach((k, i) => {
      if (k.relatif && !nama.includes(k.relatif.kolom))
        ctx.addIssue({ code: "custom", path: ["kolom", i, "relatif", "kolom"], message: `kolom dasar "${k.relatif.kolom}" tidak ada` });
    });
    const pola = [p.sheet.pola, ...p.seri.map((s) => s.pola), ...p.abaikan_pola].filter((x): x is string => x !== null);
    for (const x of pola) {
      try {
        new RegExp(x.replace(/\{\w+\}/g, "x"));
      } catch {
        ctx.addIssue({ code: "custom", message: `pola regex tidak sah: ${x}` });
      }
    }
    if (p.header.cari_sampai < p.header.baris)
      ctx.addIssue({ code: "custom", path: ["header", "cari_sampai"], message: "harus >= header.baris" });
  });

export type Profil = z.infer<typeof SkemaProfil>;
export type KolomProfil = Profil["kolom"][number];
export type TipeKolom = KolomProfil["tipe"];

export const muatProfil = (berkas: string): Profil => muatYaml(berkas, SkemaProfil, "Profil");

// ---------------------------------------------------------------- katalog analisis
export const SkemaKatalog = z.object({
  ukuran: z.record(z.string().regex(/^[a-z_]+$/), z.string().min(1)),
  kelompok: z.record(z.string().regex(/^[a-z_]+$/), z.string().min(1)),
  filter: z.array(z.string().regex(/^[a-z_]+$/)),
});
export type Katalog = z.infer<typeof SkemaKatalog>;

export const muatKatalog = (berkas = "config/katalog_analisis.yaml"): Katalog => muatYaml(berkas, SkemaKatalog, "Katalog");
