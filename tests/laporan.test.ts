import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import ExcelJS from "exceljs";
import { dataDariHasil, tulisLaporan } from "../src/laporan.ts";
import { jalankan } from "../src/pipeline.ts";
import { rekonsiliasi, samaNilai } from "../src/rekonsiliasi.ts";
import { berkasDefault } from "../src/sumber.ts";
import { urutBaris } from "../src/urutan.ts";
import { lembarDariLarik } from "../src/workbook.ts";

const ada = existsSync("data/contoh");

const isiSel = async (buf: Buffer): Promise<string> => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: string[] = [];
  wb.eachSheet((ws) => {
    out.push(`#${ws.name}`);
    ws.eachRow((r, i) => r.eachCell((c, j) => out.push(`${i},${j}=${JSON.stringify(c.value)}`)));
  });
  return out.join("\n");
};

describe("urutan dan kesamaan nilai", () => {
  test("ritel kosong di akhir, lalu ID naik", () => {
    const x = [
      { ritel_kode: null, id_atm: 1 },
      { ritel_kode: "RB", id_atm: 2 },
      { ritel_kode: "RA", id_atm: 9 },
      { ritel_kode: "RA", id_atm: 3 },
    ].sort(urutBaris);
    expect(x.map((r) => `${r.ritel_kode}-${r.id_atm}`)).toEqual(["RA-3", "RA-9", "RB-2", "null-1"]);
  });
  test("samaNilai dengan toleransi", () => {
    expect(samaNilai(1, 1 + 1e-12)).toBe(true);
    expect(samaNilai(1, 1.01)).toBe(false);
    expect(samaNilai(null, 0)).toBe(false);
    expect(samaNilai(" a", "a ")).toBe(true);
  });
  test("rekonsiliasi berpasangan lewat kunci", () => {
    const a = lembarDariLarik("A", [
      ["ID", "X"],
      [1, 10],
      [2, 20],
    ]);
    const s = lembarDariLarik("A", [
      ["ID", "X"],
      [2, 20],
      [1, 11],
      [3, 0],
    ]);
    const r = rekonsiliasi(a, s, { kunci: "ID" });
    expect(r.baris_berpasangan).toBe(2);
    expect(r.hanya_sistem).toEqual(["3"]);
    expect(r.sel_cocok).toBeLessThan(r.sel_dibandingkan);
  });
});

describe.if(ada)("laporan Excel", () => {
  test("dua cetakan identik isinya (reproduksibilitas)", async () => {
    const m = { ...berkasDefault("data/contoh", 2026, 8), tahun: 2026, bulan: 8 };
    const h1 = await jalankan(m, { runId: "a" });
    const h2 = await jalankan(m, { runId: "b" });
    const b1 = await tulisLaporan(dataDariHasil(h1));
    const b2 = await tulisLaporan(dataDariHasil(h2));
    expect(await isiSel(b1)).toBe(await isiSel(b2));
  }, 60000);
});
