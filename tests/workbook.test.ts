import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { bukaBukuKerja, lembarDariLarik } from "../src/workbook.ts";

const dir = mkdtempSync(join(tmpdir(), "uji-wb-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const buatBerkas = async (): Promise<string> => {
  const wb = new ExcelJS.Workbook();
  const a = wb.addWorksheet("Data");
  a.getCell("A1").value = "Nama";
  a.getCell("B1").value = "Total";
  a.getCell("A2").value = "X";
  a.getCell("B2").value = { formula: "1-1", result: 0 };
  a.getCell("A3").value = { richText: [{ text: "Ri" }, { text: "ch" }] };
  a.getCell("B3").value = { formula: "2+3", result: 5 };
  a.getCell("C3").value = new Date(Date.UTC(2026, 7, 31));
  a.getCell("C3").numFmt = "dd/mm/yyyy";
  a.getCell("D3").value = { formula: "1/0", result: { error: "#DIV/0!" } } as ExcelJS.CellFormulaValue;
  wb.addWorksheet("Lain").getCell("A1").value = "abaikan";
  const f = join(dir, "uji.xlsx");
  await wb.xlsx.writeFile(f);
  return f;
};

describe("pembaca workbook", async () => {
  const f = await buatBerkas();
  for (const mode of ["biasa", "streaming"] as const) {
    test(`mode ${mode}: nilai cache rumus (termasuk 0), rich text, tanggal, error`, async () => {
      const wb = await bukaBukuKerja(f, { mode, simpanRumus: true, pilihLembar: (n) => n === "Data" });
      expect(wb.mode).toBe(mode);
      expect(wb.namaLembar).toEqual(["Data", "Lain"]);
      expect(wb.lembar.has("Lain")).toBe(false);
      const l = wb.lembar.get("Data");
      if (!l) throw new Error("sheet hilang");
      expect(l.sel(2, 2)).toBe(0);
      expect(l.rumus(2, 2)).toBe("1-1");
      expect(l.sel(3, 1)).toBe("Rich");
      expect(l.sel(3, 2)).toBe(5);
      expect(l.sel(3, 3)).toEqual(new Date(Date.UTC(2026, 7, 31)));
      // streaming: exceljs kehilangan kode error rumus, dibaca sebagai #ERROR (tetap bukan angka)
      expect(l.sel(3, 4)).toBe(mode === "biasa" ? "#DIV/0!" : "#ERROR");
      expect(l.sel(9, 9)).toBeNull();
      expect([l.jumlahBaris, l.jumlahKolom]).toEqual([3, 4]);
    });
  }
  test("mode otomatis memilih streaming bila berkas melewati ambang", async () => {
    expect((await bukaBukuKerja(f, { ambangStreaming: 1 })).mode).toBe("streaming");
    expect((await bukaBukuKerja(f)).mode).toBe("biasa");
  });
  test("lembar dari larik", () => {
    const l = lembarDariLarik("x", [["a", null], [], [null, null, 3]]);
    expect([l.jumlahBaris, l.jumlahKolom]).toEqual([3, 3]);
  });
});
