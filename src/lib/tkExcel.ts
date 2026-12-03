import type { TkImportRow } from "./api";

// Laporan Personalia (HR's monthly Excel, e.g. "LAPORAN PERSONALIA WJA 16 NOVEMBER 2026"): the employees of its
// sheet "Data TK" - one row per person under section rows (STAFF / NON STAFF (PKWTT) / NON STAFF (PKWT)), the
// columns found by their header text (NIK / NPP, NAMA KARYAWAN, JABATAN, TMK, LOKASI KERJA ...), so a moved or added
// column still reads. Only what the dashboard needs is taken: no KTP / KK / rekening / upah / alamat / keluarga.
export type TkUploadParse = { periode: string; rows: TkImportRow[]; tanpaTmk: number; sheet: string };

const BULAN: Record<string, number> = {
  JANUARI: 1, JANUARY: 1, JAN: 1, FEBRUARI: 2, FEBRUARY: 2, FEB: 2, MARET: 3, MARCH: 3, MAR: 3, APRIL: 4, APR: 4, MEI: 5, MAY: 5,
  JUNI: 6, JUNE: 6, JUN: 6, JULI: 7, JULY: 7, JUL: 7, AGUSTUS: 8, AUGUST: 8, AGU: 8, AGT: 8, AUG: 8, SEPTEMBER: 9, SEP: 9,
  OKTOBER: 10, OCTOBER: 10, OKT: 10, OCT: 10, NOVEMBER: 11, NOPEMBER: 11, NOV: 11, DESEMBER: 12, DECEMBER: 12, DES: 12, DEC: 12,
};

// exceljs cell value -> plain value (formula result, rich text, hyperlink text).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function plain(v: any): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date || typeof v !== "object") return v;
  if ("result" in v) return plain(v.result);
  if ("richText" in v) return (v.richText as { text: string }[]).map((t) => t.text).join("");
  if ("text" in v) return plain(v.text);
  if ("error" in v) return "";
  return "";
}
const teks = (v: unknown) => (v instanceof Date ? "" : String(v ?? "")).replace(/\s+/g, " ").trim();

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function tanggal(v: unknown): string | null {
  let y = 0, m = 0, d = 0;
  if (v instanceof Date) [y, m, d] = [v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate()];
  else if (typeof v === "number" && v > 20000 && v < 80000) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else {
    const s = teks(v);
    let x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
    else if ((x = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [y, m, d] = [Number(x[3]), Number(x[2]), Number(x[1])];
  }
  return y >= 1950 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? iso(y, m, d) : null;
}

export async function readLaporanPersonalia(file: File): Promise<TkUploadParse> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());

  // "PERIODE : NOVEMBER2026" in the top rows of any sheet.
  let periode = "";
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(8, ws.rowCount) && !periode; r++)
      ws.getRow(r).eachCell((c) => {
        const x = teks(plain(c.value)).toUpperCase().match(/PERIODE\s*:?\s*([A-Z]+)\s*(\d{4})/);
        if (x && BULAN[x[1]] && !periode) periode = `${x[2]}-${String(BULAN[x[1]]).padStart(2, "0")}`;
      });
    if (periode) break;
  }

  // The sheet with the NIK / NPP header ("Data TK" first).
  const sheets = [...wb.worksheets].sort((a, b) => Number(/data\s*tk/i.test(b.name)) - Number(/data\s*tk/i.test(a.name)));
  for (const ws of sheets) {
    let hr = 0;
    for (let r = 1; r <= Math.min(30, ws.rowCount) && !hr; r++)
      ws.getRow(r).eachCell((c) => {
        if (/^NIK\s*\/\s*NPP$|^NIK$|^NPP$/i.test(teks(plain(c.value)))) hr = r;
      });
    if (!hr) continue;

    // The header words of each column, over the header row and the three below it.
    const kepala = new Map<number, string[]>();
    for (let r = hr; r <= hr + 3; r++)
      ws.getRow(r).eachCell((c, col) => {
        const t = teks(plain(c.value));
        if (t && !/^\d+$/.test(t)) kepala.set(col, [...(kepala.get(col) ?? []), t]);
      });
    const kolom = (re: RegExp) => [...kepala.entries()].find(([, hs]) => hs.some((h) => re.test(h)))?.[0] ?? 0;
    const k = {
      no: kolom(/^NO\.?$/i),
      nik: kolom(/^NIK\s*\/\s*NPP$|^NIK$|^NPP$/i),
      nama: kolom(/^NAMA KARYAWAN|^NAMA$/i),
      jabatan: kolom(/^JABATAN$/i),
      tmk: kolom(/^TMK$/i),
      tmkAwal: kolom(/^TMK AWAL$/i),
      afdeling: kolom(/^ESTATE$/i),
      gol: kolom(/^GOL(ONGAN)?$/i),
      lokasi: kolom(/^LOKASI KERJA$/i),
      spk: kolom(/SPK/i),
      gender: kolom(/^GENDER$|^JENIS KELAMIN$/i),
      pendidikan: kolom(/^PENDIDIKAN$/i),
      lokal: kolom(/^LOKAL$/i),
      luar: kolom(/^LUAR$/i),
    };
    if (!k.nik || !k.nama) continue;

    const rows: TkImportRow[] = [];
    let seksi = "";
    let tanpaTmk = 0;
    for (let r = hr + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const v = (col: number) => (col ? plain(row.getCell(col).value) : "");
      const nik = teks(v(k.nik));
      const nama = teks(v(k.nama));
      // A section row: STAFF / NON STAFF (PKWTT) / NON STAFF (PKWT) in the NO column.
      const no = teks(v(k.no || k.nik - 1));
      if (!nik && /STAFF/i.test(no)) {
        seksi = no.toUpperCase();
        continue;
      }
      if (!/\d/.test(nik) || !/[A-Za-z]/.test(nama) || /^NIK/i.test(nik)) continue;
      const spk = teks(v(k.spk)).toUpperCase();
      const gol = teks(v(k.gol)).toUpperCase();
      const kategori = /NON\s*STAFF/.test(seksi) ? "NON STAFF" : /STAFF/.test(seksi) ? "STAFF" : /^[A-F]$/.test(gol) ? "STAFF" : "NON STAFF";
      // The STAFF section has no PKWTT / PKWT in its title; the laporan's Summary counts its staff without an SPK as PKWTT.
      const perjanjian = /PKWTT/.test(spk) ? "PKWTT" : /PKWT/.test(spk) ? "PKWT" : /PKWTT/.test(seksi) ? "PKWTT" : /PKWT/.test(seksi) ? "PKWT" : kategori === "STAFF" ? "PKWTT" : "";
      const g = teks(v(k.gender)).toUpperCase();
      const isi = (x: unknown) => !!teks(x) && teks(x) !== "0";
      const tmk = tanggal(v(k.tmk)) ?? tanggal(v(k.tmkAwal));
      if (!tmk) tanpaTmk++;
      rows.push({
        nik,
        nama,
        jabatan: teks(v(k.jabatan)),
        kategori,
        perjanjian,
        afdeling: teks(v(k.afdeling)),
        lokasi: teks(v(k.lokasi)),
        gol,
        gender: /^L|LAKI/.test(g) ? "L" : /^P|PEREM|WANITA/.test(g) ? "P" : "",
        pendidikan: teks(v(k.pendidikan)),
        asal: isi(v(k.lokal)) ? "LOKAL" : isi(v(k.luar)) ? "LUAR" : "",
        tmk,
      });
    }
    if (rows.length) return { periode, rows, tanpaTmk, sheet: ws.name };
  }
  throw new Error("Sheet data karyawan (kolom NIK / NPP dan NAMA KARYAWAN) tidak ditemukan di file ini");
}
