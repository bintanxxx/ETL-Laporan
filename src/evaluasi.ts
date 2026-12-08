/** Recall deteksi: mencocokkan anomali dan drift hasil pipeline dengan manifest ground truth injektor. */
import { existsSync, readFileSync } from "node:fs";
import type { HasilRun } from "./pipeline.ts";

export type Mutasi = {
  id: string;
  kategori: "anomali" | "drift";
  berkas: string;
  sheet: string;
  baris: number | null;
  jenis: string;
  cocok_jenis: string[];
  kolom: string | null;
  keterangan: string;
};

export type HasilEvaluasi = { mutasi: (Mutasi & { terdeteksi: boolean; bukti: string | null })[]; recall: Record<string, number> };

export const muatManifest = (f: string): Mutasi[] | null => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Mutasi[]) : null);

export const evaluasi = (h: HasilRun, manifest: Mutasi[]): HasilEvaluasi => {
  const mutasi = manifest.map((m) => {
    let bukti: string | null = null;
    if (m.kategori === "anomali") {
      const a = h.anomali.find(
        (x) => x.berkas === m.berkas && x.sheet === m.sheet && x.baris === m.baris && m.cocok_jenis.includes(x.jenis),
      );
      if (a) bukti = `${a.jenis}: ${a.keterangan}`;
    } else {
      const d = h.drift.find((x) => x.berkas === m.berkas && m.cocok_jenis.includes(x.jenis) && (m.kolom === null || x.kolom === m.kolom));
      if (d) bukti = `${d.jenis}: ${d.detail}`;
    }
    return { ...m, terdeteksi: bukti !== null, bukti };
  });
  const r = (k: string | null): number => {
    const xs = mutasi.filter((m) => k === null || m.kategori === k);
    return xs.length ? xs.filter((m) => m.terdeteksi).length / xs.length : 0;
  };
  return { mutasi, recall: { anomali: r("anomali"), drift: r("drift"), total: r(null) } };
};
