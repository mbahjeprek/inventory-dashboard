import { parseBkmTables, type Cell, type TkBkmParse } from "../../server/src/tkBkm";

export type { TkBkmParse, TkBkmRow, TkKaryawanRow, TkBlokRow } from "../../server/src/tkBkm";

// A BKM Excel file (e.g. "BKM WJA-LUBAKAN NOVEMBER 2026.xlsx") read in the browser with SheetJS, limited to the three
// sheets the dashboard takes (the files are big: 20+ MB, hidden check sheets of 10.000 rows), then parsed by
// parseBkmTables (server/src/tkBkm.ts) - the same as the Google Sheet sync on the server.
export async function readBkm(file: File | ArrayBuffer): Promise<TkBkmParse> {
  const XLSX = await import("xlsx");
  const buf = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const probe = XLSX.read(buf, { type: "array", bookSheets: true });
  const cari = (re: RegExp) => probe.SheetNames.find((n) => re.test(n.trim()));
  const sBkm = cari(/^BKM\b/i);
  const sKar = cari(/^data\s*karyawan$/i);
  const sBlok = cari(/^data\s*blok$/i);
  if (!sBkm) throw new Error('Sheet "BKM ..." tidak ditemukan: pastikan ini file BKM');
  const wb = XLSX.read(buf, { type: "array", sheets: [sBkm, sKar, sBlok].filter(Boolean) as string[], cellFormula: false, cellHTML: false, cellText: false, cellStyles: false });
  const rowsOf = (name: string | undefined) => (name && wb.Sheets[name] ? XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false }) : []);
  return parseBkmTables({ bkm: rowsOf(sBkm), karyawan: rowsOf(sKar), blok: rowsOf(sBlok) });
}
