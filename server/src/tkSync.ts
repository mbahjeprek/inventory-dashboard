import { parse as parseCsv } from "csv-parse/sync";
import { queryMany, queryOne, execute, withTransaction } from "./db.js";
import { BKM_KOSONG, BkmError, parseBkmTables, type Cell } from "./tkBkm.js";

// Tenaga Kerja & Areal: saving a BKM (from an uploaded Excel file or a Google Sheet) and syncing a Google Sheet.
// See schema.sql tk_bkm / tk_pekerja / tk_blok / tk_upload / tk_sumber.

// The estates of each PT, as the BKM's Estate column writes them (afdeling in tk_*); each has its own page and is never
// mixed with the other. Mirrors TK_KEBUN in src/lib/access.ts.
export const TK_KEBUN: Record<string, string[]> = { WJA: ["Lubakan", "Tagul"], KNS: ["Malapiak", "Tagang"] };
export const tkKebun = (estate: string, v: unknown) => TK_KEBUN[estate]?.find((k) => k.toLowerCase() === String(v ?? "").trim().toLowerCase()) ?? "";
export const PERIODE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TGL_RE = /^\d{4}-\d{2}-\d{2}$/;
export const tkTeks = (v: unknown, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const tkAngka = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 10000) / 10000 : 0);
const tkAngkaNull = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// A refusal with the HTTP status to answer.
export class TkError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type SimpanHasil = { bulan: string[]; n_bkm: number; diganti: number; n_karyawan: number; n_blok: number; terbaru: boolean };

// Saves a BKM of one estate: replaces its BKM rows of the months in it. Its Data Karyawan / Data Blok update the estate's
// lists when it is the newest month (an older month only brings its BKM rows). upload: log it in tk_upload (a file
// upload; a sheet sync keeps its status in tk_sumber instead).
export async function simpanBkm(p: {
  estate: string;
  afdeling: string;
  nama_file: string;
  bkm: unknown;
  karyawan: unknown;
  blok: unknown;
  user: { id: number | null; nama: string };
  upload: boolean;
}): Promise<SimpanHasil> {
  const { estate, afdeling } = p;
  const raw = Array.isArray(p.bkm) ? p.bkm : [];
  if (!raw.length) throw new TkError(400, "Tidak ada baris BKM");
  if (raw.length > 20000) throw new TkError(400, "Terlalu banyak baris BKM (maks. 20.000)");
  const bkm = raw
    .filter((r: any) => TGL_RE.test(String(r?.tanggal ?? "")) && tkTeks(r?.nik, 40))
    .map((r: any) => ({
      tanggal: String(r.tanggal),
      nik: tkTeks(r.nik, 40),
      nama: tkTeks(r.nama),
      divisi: tkTeks(r.divisi, 60),
      jabatan: tkTeks(r.jabatan, 80),
      kode_hari: tkTeks(r.kode_hari, 30),
      absensi: tkTeks(r.absensi, 40).toUpperCase(),
      pekerjaan: tkTeks(r.pekerjaan, 60).toUpperCase(),
      blok: tkTeks(r.blok, 20).toUpperCase(),
      pokok: tkAngka(r.pokok),
      blok2: tkTeks(r.blok2, 20).toUpperCase(),
      pokok2: tkAngka(r.pokok2),
      luas_ha: tkAngka(r.luas_ha),
      janjang: tkAngka(r.janjang),
      kg: tkAngka(r.kg),
      lembur_jam: tkAngka(r.lembur_jam),
      keterangan: tkTeks(r.keterangan, 200),
    }));
  if (!bkm.length) throw new TkError(400, "Tidak ada baris BKM dengan tanggal dan NIK");
  const bulan = [...new Set(bkm.map((b) => b.tanggal.slice(0, 7)))].sort();
  const karyawan = (Array.isArray(p.karyawan) ? p.karyawan : []).slice(0, 5000).filter((k: any) => tkTeks(k?.nik, 40) && tkTeks(k?.nama));
  const blok = (Array.isArray(p.blok) ? p.blok : []).slice(0, 5000).filter((b: any) => tkTeks(b?.blok, 20));
  return withTransaction(async (client) => {
    const last = await queryOne<{ m: string | null }>(
      "SELECT to_char(max(tanggal), 'YYYY-MM') AS m FROM tk_bkm WHERE estate = @estate AND afdeling = @afdeling",
      { estate, afdeling },
      client
    );
    const terbaru = !last?.m || bulan[bulan.length - 1] >= last.m;
    const hapus = await queryMany(
      "DELETE FROM tk_bkm WHERE estate = @estate AND afdeling = @afdeling AND to_char(tanggal, 'YYYY-MM') = ANY(@bulan::text[]) RETURNING id",
      { estate, afdeling, bulan },
      client
    );
    // A BKM whose Status Pekerjaan / Div columns came out empty (its Data Karyawan lookup broken): taken from the
    // estate's employee list, and the day's job with it when no work column was filled.
    if (bkm.some((b) => !b.jabatan || !b.divisi)) {
      const kar = new Map(
        (
          await queryMany<{ nik: string; jabatan: string | null; lokasi: string | null }>(
            "SELECT upper(nik) nik, jabatan, lokasi FROM tk_pekerja WHERE estate = @estate AND afdeling = @afdeling",
            { estate, afdeling },
            client
          )
        ).map((k) => [k.nik, k])
      );
      for (const b of bkm) {
        const k = kar.get(b.nik.toUpperCase());
        if (!k) continue;
        if (!b.divisi) b.divisi = tkTeks(k.lokasi, 60);
        if (!b.jabatan && k.jabatan) {
          b.jabatan = tkTeks(k.jabatan, 80);
          if (b.pekerjaan === "LAINNYA") b.pekerjaan = /^mandor/i.test(b.jabatan) ? "MANDOR" : b.jabatan.toUpperCase().slice(0, 60);
        }
      }
    }
    await execute(
      `INSERT INTO tk_bkm (estate, afdeling, tanggal, nik, nama, divisi, jabatan, kode_hari, absensi, pekerjaan, blok, pokok, blok2, pokok2, luas_ha, janjang, kg, lembur_jam, keterangan)
       SELECT @estate, @afdeling, x.tanggal::date, x.nik, x.nama, x.divisi, x.jabatan, x.kode_hari, x.absensi, x.pekerjaan, x.blok, x.pokok, x.blok2, x.pokok2,
              x.luas_ha, x.janjang, x.kg, x.lembur_jam, x.keterangan
       FROM json_to_recordset(@rows::json) AS x(tanggal text, nik text, nama text, divisi text, jabatan text, kode_hari text, absensi text, pekerjaan text,
            blok text, pokok float8, blok2 text, pokok2 float8, luas_ha float8, janjang float8, kg float8, lembur_jam float8, keterangan text)`,
      { estate, afdeling, rows: JSON.stringify(bkm) },
      client
    );
    let nKaryawan = 0;
    let nBlok = 0;
    if (terbaru && karyawan.length) {
      const rows = karyawan.map((k: any) => ({
        nik: tkTeks(k.nik, 40),
        nama: tkTeks(k.nama),
        jabatan: tkTeks(k.jabatan, 80),
        divisi: tkTeks(k.divisi, 60),
        gender: tkTeks(k.gender, 1),
        tmk: TGL_RE.test(String(k.tmk ?? "")) ? String(k.tmk) : null,
        tgl_keluar: TGL_RE.test(String(k.tgl_keluar ?? "")) ? String(k.tgl_keluar) : null,
        status: tkTeks(k.status, 20).toUpperCase(),
      }));
      await execute(
        `INSERT INTO tk_pekerja (estate, afdeling, nik, nama, jabatan, lokasi, gender, tmk, tgl_keluar, status, periode_awal, periode_akhir)
         SELECT @estate, @afdeling, x.nik, x.nama, x.jabatan, x.divisi, x.gender, x.tmk::date, x.tgl_keluar::date, x.status, @bulan, @bulan
         FROM json_to_recordset(@rows::json) AS x(nik text, nama text, jabatan text, divisi text, gender text, tmk text, tgl_keluar text, status text)
         ON CONFLICT (estate, upper(nik)) DO UPDATE SET afdeling = EXCLUDED.afdeling, nama = EXCLUDED.nama, jabatan = EXCLUDED.jabatan, lokasi = EXCLUDED.lokasi,
           gender = EXCLUDED.gender, tmk = EXCLUDED.tmk, tgl_keluar = EXCLUDED.tgl_keluar, status = EXCLUDED.status,
           periode_awal = LEAST(tk_pekerja.periode_awal, EXCLUDED.periode_awal), periode_akhir = GREATEST(tk_pekerja.periode_akhir, EXCLUDED.periode_akhir), updated_at = now()`,
        { estate, afdeling, bulan: bulan[bulan.length - 1], rows: JSON.stringify(rows) },
        client
      );
      nKaryawan = rows.length;
    }
    if (terbaru && blok.length) {
      await execute("DELETE FROM tk_blok WHERE estate = @estate AND afdeling = @afdeling", { estate, afdeling }, client);
      const rows = [
        ...new Map(
          blok.map((b: any) => [
            tkTeks(b.blok, 20).toUpperCase(),
            {
              kebun: tkTeks(b.kebun, 30),
              divisi: tkTeks(b.divisi, 30),
              blok: tkTeks(b.blok, 20).toUpperCase(),
              tahun_tanam: tkAngkaNull(b.tahun_tanam),
              ha: tkAngkaNull(b.ha),
              pokok: tkAngkaNull(b.pokok),
              sph: tkAngkaNull(b.sph),
              berat_ha: tkAngkaNull(b.berat_ha),
              sedang_ha: tkAngkaNull(b.sedang_ha),
              ringan_ha: tkAngkaNull(b.ringan_ha),
            },
          ])
        ).values(),
      ];
      await execute(
        `INSERT INTO tk_blok (estate, afdeling, kebun, divisi, blok, tahun_tanam, ha, pokok, sph, berat_ha, sedang_ha, ringan_ha)
         SELECT @estate, @afdeling, x.kebun, x.divisi, x.blok, x.tahun_tanam::int, x.ha, x.pokok, x.sph, x.berat_ha, x.sedang_ha, x.ringan_ha
         FROM json_to_recordset(@rows::json) AS x(kebun text, divisi text, blok text, tahun_tanam float8, ha float8, pokok float8, sph float8, berat_ha float8, sedang_ha float8, ringan_ha float8)`,
        { estate, afdeling, rows: JSON.stringify(rows) },
        client
      );
      nBlok = rows.length;
    }
    if (p.upload)
      await execute(
        `INSERT INTO tk_upload (estate, afdeling, bulan, nama_file, n_bkm, n_karyawan, n_blok, user_id, oleh)
         VALUES (@estate, @afdeling, @bulan, @nama_file, @n_bkm, @n_karyawan, @n_blok, @uid, @oleh)`,
        { estate, afdeling, bulan: bulan.join(", "), nama_file: tkTeks(p.nama_file, 200), n_bkm: bkm.length, n_karyawan: nKaryawan, n_blok: nBlok, uid: p.user.id, oleh: p.user.nama },
        client
      );
    return { bulan, n_bkm: bkm.length, diganti: hapus.length, n_karyawan: nKaryawan, n_blok: nBlok, terbaru };
  });
}

// ---- Google Sheet ----
// The BKM kept in a Google Sheet, shared "anyone with the link can view": its tabs are found by name on the sheet's
// htmlview page (name + gid), and the three the dashboard takes are read as CSV (a few seconds; exporting the whole
// workbook as xlsx takes a minute for a 20+ MB BKM).
export const sheetIdOf = (url: string) => url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1] ?? (/^[a-zA-Z0-9_-]{30,}$/.test(url.trim()) ? url.trim() : "");

async function ambil(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(25000) });
  } catch {
    throw new TkError(502, "Google Sheet tidak bisa dihubungi (timeout), coba lagi");
  }
  const text = await res.text();
  // Not shared by link: Google answers with its sign-in page.
  if (!res.ok || /accounts\.google\.com|ServiceLogin/.test(res.url) || /<title>[^<]*(Sign in|Masuk)/i.test(text))
    throw new TkError(400, "Google Sheet tidak bisa dibaca: bagikan sheet-nya 'Siapa saja yang memiliki link - Viewer'");
  return text;
}

export async function tabsOf(sheetId: string): Promise<{ title: string; tabs: { name: string; gid: string }[] }> {
  const html = await ambil(`https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`);
  const tabs: { name: string; gid: string }[] = [];
  for (const m of html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*?gid=(\d+)/g)) {
    let name = m[1];
    try {
      name = JSON.parse(`"${m[1]}"`);
    } catch {
      // keep as is
    }
    tabs.push({ name: name.trim(), gid: m[2] });
  }
  const title = (html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").replace(/\s*-\s*Google (Sheets|Spreadsheets?|Drive).*$/i, "").trim();
  return { title, tabs };
}

export async function bacaSheet(sheetId: string, afdeling = "") {
  const { title, tabs } = await tabsOf(sheetId);
  const cari = (re: RegExp) => tabs.find((t) => re.test(t.name));
  const tBkm = cari(/^BKM\b/i);
  if (!tBkm) throw new TkError(400, `Tab "BKM ..." tidak ditemukan di Google Sheet ini (tab: ${tabs.map((t) => t.name).join(", ") || "-"})`);
  const tKar = cari(/^data\s*karyawan$/i);
  const tBlok = cari(/^data\s*blok$/i);
  const csv = async (t: { gid: string } | undefined): Promise<Cell[][]> =>
    t ? (parseCsv(await ambil(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${t.gid}`), { relax_column_count: true, relax_quotes: true }) as string[][]) : [];
  const [bkm, karyawan, blok] = await Promise.all([csv(tBkm), csv(tKar), csv(tBlok)]);
  // A Google Sheet CSV writes slash dates m/d/yyyy.
  return { title, tabs: [tBkm, tKar, tBlok].filter(Boolean).map((t) => t!.name), parse: parseBkmTables({ bkm, karyawan, blok }, true, afdeling) };
}

export type TkSumber = { id: number; estate: string; afdeling: string; sheet_id: string; url: string; judul: string };

// Reads a source's sheet and saves it; the outcome (or the error) is kept on the source. Throws a TkError on failure.
export async function syncSumber(s: TkSumber, user: { id: number | null; nama: string }): Promise<SimpanHasil & { judul: string }> {
  try {
    const { title, parse } = await bacaSheet(s.sheet_id, s.afdeling);
    if (parse.afdeling.toLowerCase() !== s.afdeling.toLowerCase())
      throw new TkError(400, `Google Sheet ini BKM ${parse.afdeling || "(Estate kosong)"}, bukan ${s.estate} ${s.afdeling}`);
    const hasil = await simpanBkm({ estate: s.estate, afdeling: s.afdeling, nama_file: title, bkm: parse.bkm, karyawan: parse.karyawan, blok: parse.blok, user, upload: false });
    const ringkas =
      `${hasil.n_bkm} baris BKM ${hasil.bulan.join(", ")}${hasil.terbaru ? `; ${hasil.n_karyawan} karyawan; ${hasil.n_blok} blok` : " (bulan lama: hanya BKM)"}` +
      (parse.lewati ? `; ${parse.lewati.toLocaleString("id-ID")} baris dilewati (NIK atau Tanggal BKM kosong / tidak terbaca)` : "") +
      (parse.masaDepan ? `; ${parse.masaDepan.n} baris dilewati karena Tanggal BKM lewat dari hari ini, mis. ${parse.masaDepan.contoh} - cek tahunnya di sheet` : "") +
      (parse.afdelingKosong ? `; kolom Estate di BKM kosong (Data Karyawan rusak?) - dianggap ${s.afdeling}, jabatan dari data karyawan` : "");
    await execute(
      `UPDATE tk_sumber SET judul = @judul, bulan = @bulan, terakhir_sync = now(), sync_ok = true, hasil = @hasil, sync_oleh = @oleh WHERE id = @id`,
      { id: s.id, judul: title || s.judul, bulan: hasil.bulan.join(", "), hasil: ringkas, oleh: user.nama }
    );
    return { ...hasil, judul: title };
  } catch (e) {
    // What's wrong in the sheet itself is said as is (a month not filled in yet syncs by itself once it is).
    const isi = e instanceof BkmError;
    const msg =
      e instanceof TkError ? e.message : isi ? e.message + (e.message.startsWith(BKM_KOSONG) ? " - tersinkron otomatis setelah diisi" : "") : "Sinkron gagal: data di Google Sheet tidak bisa diproses";
    if (!(e instanceof TkError) && !isi) console.error("tk sync failed", e);
    await execute(`UPDATE tk_sumber SET terakhir_sync = now(), sync_ok = false, hasil = @hasil, sync_oleh = @oleh WHERE id = @id`, { id: s.id, hasil: msg, oleh: user.nama }).catch(() => {});
    throw e instanceof TkError ? e : new TkError(500, msg);
  }
}
