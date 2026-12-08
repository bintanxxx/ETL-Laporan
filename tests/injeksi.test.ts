import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { evaluasi, muatManifest } from "../src/evaluasi.ts";
import { jalankan } from "../src/pipeline.ts";
import { berkasDefault } from "../src/sumber.ts";
import { bukaBukuKerja } from "../src/workbook.ts";

const ada = existsSync("data/contoh");

describe.if(ada)("injektor dan recall (S2-11)", () => {
  test("mutasi tercatat, titik anomali benar-benar berubah, recall 100%", async () => {
    const ke = mkdtempSync(join(tmpdir(), "injeksi-"));
    try {
      const p = Bun.spawnSync(["bun", "scripts/injeksi.ts", "--ke", ke]);
      expect(p.exitCode).toBe(0);
      const manifest = muatManifest(join(ke, "manifest.json"));
      expect(manifest?.length).toBeGreaterThanOrEqual(10);
      if (!manifest) return;
      const asal = berkasDefault("data/contoh", 2026, 8);
      const hasil = berkasDefault(ke, 2026, 8);
      const pasangan: [string, string][] = [
        [asal.transaksi, hasil.transaksi],
        [asal.laporanLalu, hasil.laporanLalu],
      ];
      if (asal.master && hasil.master) pasangan.push([asal.master, hasil.master]);
      for (const m of manifest.filter((x) => x.kategori === "anomali" && x.baris !== null)) {
        const pas = pasangan.find(([, b]) => basename(b) === m.berkas);
        expect(pas).toBeDefined();
        if (!pas) continue;
        const [a, b] = await Promise.all(pas.map((f) => bukaBukuKerja(f, { pilihLembar: (n) => n === m.sheet })));
        const la = a?.lembar.get(m.sheet);
        const lb = b?.lembar.get(m.sheet);
        expect(lb).toBeDefined();
        if (!la || !lb || m.baris === null) continue;
        const baris = (l: typeof la): string => JSON.stringify(Array.from({ length: l.jumlahKolom }, (_, i) => l.sel(m.baris ?? 0, i + 1)));
        expect(baris(lb)).not.toBe(baris(la));
      }
      const h = await jalankan({ ...hasil, tahun: 2026, bulan: 8 }, { runId: "uji-injeksi" });
      const e = evaluasi(h, manifest);
      expect(e.mutasi.filter((x) => !x.terdeteksi).map((x) => x.id)).toEqual([]);
      expect(e.recall.total).toBe(1);
    } finally {
      rmSync(ke, { recursive: true, force: true });
    }
  }, 120000);
});
