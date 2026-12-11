// BKM (Buku Kerja Mandor) of an estate, e.g. "BKM WJA-LUBAKAN NOVEMBER 2026": the dashboard Tenaga Kerja & Areal takes
// only three sheets of it - "BKM WJA" (one row per worker per day: absensi, the work, blok, pokok pruning, Ha perawatan),
// "Data Karyawan" and "Data Blok". Columns are found by their header text. No upah / KTP is taken.
// Shared by the page (an Excel file read with SheetJS, src/lib/tkBkmExcel.ts) and the server (the BKM's Google Sheet
// read as CSV, tkSync.ts): both hand the three sheets' rows to parseBkmTables. No imports, so both can use it.
export type TkBkmRow = {
  tanggal: string;
  nik: string;
  nama: string;
  divisi: string;
  jabatan: string;
  kode_hari: string;
  absensi: string;
  pekerjaan: string;
  blok: string;
  pokok: number;
  blok2: string;
  pokok2: number;
  luas_ha: number;
  janjang: number;
  kg: number;
  lembur_jam: number;
  keterangan: string;
};
export type TkKaryawanRow = { nik: string; nama: string; jabatan: string; divisi: string; gender: string; tmk: string | null; tgl_keluar: string | null; status: string };
export type TkBlokRow = { kebun: string; divisi: string; blok: string; tahun_tanam: number | null; ha: number | null; pokok: number | null; sph: number | null; berat_ha: number | null; sedang_ha: number | null; ringan_ha: number | null };
export type TkBkmParse = { afdeling: string; bulan: string[]; bkm: TkBkmRow[]; karyawan: TkKaryawanRow[]; blok: TkBlokRow[]; lewati: number; afdelingKosong?: boolean; masaDepan?: { n: number; contoh: string } };

// What's wrong with the file's contents, in words for the person who fills it in (shown as is).
export class BkmError extends Error {}

export type Cell = string | number | boolean | null | undefined;
const teks = (v: Cell) => (v === null || v === undefined || typeof v === "boolean" ? "" : String(v)).replace(/\s+/g, " ").trim();
// A number, also as text: "2,575" (thousands, as a Google Sheet CSV writes it), "18.28", or "0,22" (Indonesian decimal).
function angkaAtauNull(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = teks(v).replace(/\s/g, "");
  if (!s || s === "-") return null;
  const n = Number(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const angka = (v: Cell) => angkaAtauNull(v) ?? 0;
const kunci = (s: Cell) => teks(s).toLowerCase().replace(/[^a-z0-9%()]+/g, " ").trim();

const NAMA_BULAN: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8, sep: 9, oct: 10, okt: 10, nov: 11, nop: 11, dec: 12, des: 12,
};
// A date -> "yyyy-mm-dd": an Excel serial number, or text yyyy-mm-dd, "01 Dec 26" / "1 September 2026", or a slash date -
// d/m/yyyy in an Excel file, m/d/yyyy in a Google Sheet CSV (mdy).
function tanggal(v: Cell, mdy = false): string | null {
  let y = 0, m = 0, d = 0;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else {
    const s = teks(v);
    let x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
    else if ((x = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) [y, m, d] = mdy ? [Number(x[3]), Number(x[1]), Number(x[2])] : [Number(x[3]), Number(x[2]), Number(x[1])];
    else if ((x = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})\.?[\s-]+(\d{2}|\d{4})$/))) {
      const b = NAMA_BULAN[x[2].toLowerCase().slice(0, 3)];
      if (b) [y, m, d] = [x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3]), b, Number(x[1])];
    }
  }
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
}

// What a worker did on a BKM row, for the counts per pekerjaan.
function pekerjaanDari(r: { absensi: string; pokok: number; blokPruning: string; jenisRawat: string; luas: number; mandorHk: number; emplasmen: number; lain: string; janjang: number; jabatan: string }): string {
  if (r.absensi !== "HADIR") return "";
  if (r.janjang > 0) return "PANEN";
  if (r.pokok > 0 || r.blokPruning) return "PRUNING";
  if (r.jenisRawat || r.luas > 0) return r.jenisRawat || "PERAWATAN";
  if (r.mandorHk > 0 || /^mandor/i.test(r.jabatan)) return "MANDOR";
  if (r.lain) return r.lain;
  if (r.emplasmen > 0) return "EMPLASMEN";
  // No work column filled (sipil, operator, motoris ...): the job of the day.
  return r.jabatan.toUpperCase() || "LAINNYA";
}

// Why no BKM row came through (none has both a NIK and a readable Tanggal BKM), from what the rows do hold.
export const BKM_KOSONG = "BKM masih kosong";
function kenapaKosong(rows: Cell[][], c: { nik: number; tanggal: number; nama: number }, tgl: (v: Cell) => string | null): string {
  const v = (r: Cell[], i: number) => (i >= 0 ? teks(r[i]) : "");
  let tanpaNik = 0;
  let tglKosong = 0;
  let tglSalah = 0;
  let contoh = "";
  for (const r of rows) {
    const nik = v(r, c.nik);
    const nama = v(r, c.nama);
    const rawTgl = v(r, c.tanggal);
    if (!nik && !nama && !rawTgl) continue;
    // A date the template fills in by formula with no worker on the row is not data.
    if (!nik && !nama) continue;
    if (!nik) tanpaNik++;
    else if (!rawTgl) tglKosong++;
    else if (!tgl(r[c.tanggal])) {
      tglSalah++;
      contoh ||= rawTgl;
    }
  }
  const n = (x: number) => x.toLocaleString("id-ID");
  if (!tanpaNik && !tglKosong && !tglSalah) return `${BKM_KOSONG}: belum ada baris karyawan (Nama / NIK) yang diisi di tab BKM`;
  const alasan = [
    tanpaNik && `${n(tanpaNik)} baris ada nama karyawan tapi NIK kosong`,
    tglKosong && `${n(tglKosong)} baris ada NIK tapi Tanggal BKM kosong`,
    tglSalah && `${n(tglSalah)} baris Tanggal BKM tidak terbaca sebagai tanggal (contoh: "${contoh.slice(0, 30)}")`,
  ].filter(Boolean);
  return `Belum ada baris BKM yang lengkap (NIK + Tanggal BKM): ${alasan.join("; ")}`;
}

// The three sheets' rows (header rows included): BKM, Data Karyawan, Data Blok. mdy: slash dates are m/d/yyyy (CSV).
// afdelingBawaan: the estate to take when the BKM's Estate column is empty (a linked sheet knows its estate).
export function parseBkmTables(t: { bkm: Cell[][]; karyawan: Cell[][]; blok: Cell[][] }, mdy = false, afdelingBawaan = ""): TkBkmParse {
  const tgl = (v: Cell) => tanggal(v, mdy);

  // ---- BKM ----
  const bkmRows = t.bkm;
  const hi = bkmRows.findIndex((r) => r.some((c) => kunci(c) === "tanggal bkm"));
  if (hi < 0)
    throw new BkmError(
      bkmRows.some((r) => r.some((c) => teks(c)))
        ? 'Baris judul kolom BKM tidak ditemukan: tidak ada kolom "Tanggal BKM" (judul kolom diubah / dihapus?)'
        : "Tab BKM kosong sama sekali"
    );
  const head = bkmRows[hi].map(kunci);
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = head.indexOf(kunci(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const c = {
    tanggal: col("Tanggal BKM"),
    kodeHari: col("Kode Hari"),
    absensi: col("Kode Absensi"),
    estate: col("Estate"),
    div: col("Div", "Divisi"),
    nama: col("Nama Karyawan"),
    jabatan: col("Status Pekerjaan"),
    nik: col("NIK", "NIK/NPP"),
    mandorHk: col("Mandor-HK"),
    pBlok: col("Pruning-Blok I"),
    pPokok1: col("Pruning-Jumlah Pokok blok I"),
    pBlok2: col("Pruning-Blok II"),
    pPokok2: col("Pruning-Jumlah Pokok blok II"),
    pPokok: col("Pruning-Jumlah Pokok"),
    rBlok: col("Perawatan-Blok I"),
    rJenis: col("Perawatan-Jenis Perawatan I"),
    rLuas: col("Perawatan-Luas (Ha) I"),
    rBlok2: col("Perawatan-Blok II"),
    rJenis2: col("Perawatan-Jenis Perawatan II"),
    rLuas2: col("Perawatan-Luas (Ha) II"),
    panenBlok: col("Panen-Blok I"),
    janjang: col("Panen-Jumlah Janjang"),
    kg: col("Panen-Jumlah KG"),
    emplasmen: col("Emplasment-Jam Kerja"),
    lain: col("Pekerjaan Lain"),
    lainBlok: col("Pekerjaan Lain-Blok"),
    lembur: col("Overtime-Jam Kerja"),
    ket: col("Keterangan"),
  };
  if (c.nik < 0) throw new BkmError('Kolom "NIK" tidak ditemukan di baris judul BKM (judul kolom diubah / dihapus?)');
  // The jenis perawatan header is sometimes typed over (e.g. "MANUAL SLASHING"): it is the column after Tahun Tanam I.
  if (c.rJenis < 0 && col("Perawatan-Tahun Tanam I") >= 0) c.rJenis = col("Perawatan-Tahun Tanam I") + 1;
  if (c.rJenis2 < 0 && col("Perawatan-Tahun Tanam II") >= 0) c.rJenis2 = col("Perawatan-Tahun Tanam II") + 1;
  const v = (r: Cell[], i: number) => (i >= 0 ? r[i] : null);
  // Some months' BKM have the NIK / Estate / Div / Status Pekerjaan columns left empty (lookup columns not filled
  // in), while the name still ends with the NIK ("Andreas Bili-TAG0031"): the NIK is taken from the name, and the
  // rest from Data Karyawan.
  const dariKaryawan = new Map<string, { estate: string; jabatan: string; divisi: string }>();
  {
    const kRows = t.karyawan;
    const ki = kRows.findIndex((r) => r.some((x) => kunci(x) === "nama karyawan") && r.some((x) => /^nik/.test(kunci(x))));
    if (ki >= 0) {
      const kh = kRows[ki].map(kunci);
      const kc = (re: RegExp) => kh.findIndex((h) => re.test(h));
      const [iNik, iEst, iJab, iDiv] = [kc(/^nik npp$|^nik$/), kc(/^estate$/), kc(/^jabatan$/), kc(/^divisi$/)];
      for (const r of kRows.slice(ki + 1)) {
        const nik = teks(v(r, iNik)).toUpperCase();
        if (nik && !dariKaryawan.has(nik)) dariKaryawan.set(nik, { estate: teks(v(r, iEst)), jabatan: teks(v(r, iJab)), divisi: teks(v(r, iDiv)) });
      }
    }
  }
  const nikDariNama = (nama: string) => nama.match(/-\s*([A-Za-z]{2,}\d{2,})\s*$/)?.[1].toUpperCase() ?? "";
  const afdelingHitung = new Map<string, number>();
  const bkm: TkBkmRow[] = [];
  let lewati = 0;
  // A Tanggal BKM after today is a typing slip (e.g. "05 Dec 45" for 2026): the row is left out and reported, or its
  // far month would count as the newest and the real newest month would no longer update Data Karyawan / Blok.
  const hariIni = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const masaDepan = { n: 0, contoh: "" };
  for (const r of bkmRows.slice(hi + 1)) {
    const nik = teks(v(r, c.nik)) || nikDariNama(teks(v(r, c.nama)));
    const tgl0 = tgl(v(r, c.tanggal));
    if (!nik || !tgl0) {
      if (nik || tgl0) lewati++;
      continue;
    }
    if (tgl0 > hariIni) {
      masaDepan.n++;
      masaDepan.contoh ||= `${tgl0.split("-").reverse().join("/")} (${teks(v(r, c.nama)) || nik})`;
      continue;
    }
    const kar = dariKaryawan.get(nik.toUpperCase());
    const est = teks(v(r, c.estate)) || kar?.estate || "";
    if (est) afdelingHitung.set(est, (afdelingHitung.get(est) ?? 0) + 1);
    const absensi = teks(v(r, c.absensi)).toUpperCase();
    const jabatan = teks(v(r, c.jabatan)) || kar?.jabatan || "";
    const pokok2 = angka(v(r, c.pPokok2));
    const pokokTotal = angka(v(r, c.pPokok));
    const pokok1 = angka(v(r, c.pPokok1)) || Math.max(0, pokokTotal - pokok2);
    const jenisRawat = teks(v(r, c.rJenis)).toUpperCase();
    const luas = angka(v(r, c.rLuas)) + angka(v(r, c.rLuas2));
    const lain = teks(v(r, c.lain)).toUpperCase();
    const janjang = angka(v(r, c.janjang));
    const pekerjaan = pekerjaanDari({ absensi, pokok: pokok1 + pokok2, blokPruning: teks(v(r, c.pBlok)), jenisRawat, luas, mandorHk: angka(v(r, c.mandorHk)), emplasmen: angka(v(r, c.emplasmen)), lain, janjang, jabatan });
    const blokKerja =
      pekerjaan === "PANEN" ? teks(v(r, c.panenBlok)) : pekerjaan === "PRUNING" ? teks(v(r, c.pBlok)) : jenisRawat || luas > 0 ? teks(v(r, c.rBlok)) : teks(v(r, c.lainBlok));
    bkm.push({
      tanggal: tgl0,
      nik,
      // "Kamsyah-WJA0022" -> "Kamsyah"
      nama: teks(v(r, c.nama)).replace(new RegExp(`\\s*-\\s*${nik.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), ""),
      divisi: teks(v(r, c.div)) || kar?.divisi || "",
      jabatan,
      kode_hari: teks(v(r, c.kodeHari)).toUpperCase(),
      absensi,
      pekerjaan,
      blok: blokKerja.toUpperCase(),
      pokok: pekerjaan === "PRUNING" ? pokok1 : 0,
      blok2: (pekerjaan === "PRUNING" ? teks(v(r, c.pBlok2)) : teks(v(r, c.rBlok2))).toUpperCase(),
      pokok2: pekerjaan === "PRUNING" ? pokok2 : 0,
      luas_ha: Math.round(luas * 10000) / 10000,
      janjang,
      kg: angka(v(r, c.kg)),
      lembur_jam: angka(v(r, c.lembur)),
      keterangan: teks(v(r, c.ket)).slice(0, 200),
    });
  }
  if (!bkm.length) throw new BkmError(kenapaKosong(bkmRows.slice(hi + 1), c, tgl));
  const afdelingKosong = !afdelingHitung.size;
  const afdeling = [...afdelingHitung.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? afdelingBawaan;
  const bulan = [...new Set(bkm.map((b) => b.tanggal.slice(0, 7)))].sort();
  const samaAfd = (s: Cell) => kunci(s) === kunci(afdeling);

  // ---- Data Karyawan (only the afdeling's own rows: the sheet may also hold other estates') ----
  const karyawan: TkKaryawanRow[] = [];
  const kRows = t.karyawan;
  const ki = kRows.findIndex((r) => r.some((x) => kunci(x) === "nama karyawan") && r.some((x) => /^nik/.test(kunci(x))));
  if (ki >= 0) {
    const kh = kRows[ki].map(kunci);
    // The first of each header (the sheet repeats some on its right side).
    const kc = (re: RegExp) => kh.findIndex((h) => re.test(h));
    const k = {
      nama: kc(/^nama karyawan$/),
      jabatan: kc(/^jabatan$/),
      estate: kc(/^estate$/),
      divisi: kc(/^divisi$/),
      nik: kc(/^nik npp$|^nik$/),
      masuk: kc(/^tanggal masuk$/),
      keluar: kc(/^tanggal keluar$/),
      status: kc(/^status$/),
      gender: kc(/^gender$/),
    };
    const seen = new Set<string>();
    for (const r of kRows.slice(ki + 1)) {
      const nik = teks(v(r, k.nik));
      const nama = teks(v(r, k.nama));
      if (!nik || !/\d/.test(nik) || !/[A-Za-z]/.test(nama) || !samaAfd(v(r, k.estate)) || seen.has(nik.toUpperCase())) continue;
      seen.add(nik.toUpperCase());
      const g = teks(v(r, k.gender)).toUpperCase();
      karyawan.push({
        nik,
        nama,
        jabatan: teks(v(r, k.jabatan)),
        divisi: teks(v(r, k.divisi)),
        gender: /^L|LAKI/.test(g) ? "L" : /^P|PEREM/.test(g) ? "P" : "",
        tmk: tgl(v(r, k.masuk)),
        tgl_keluar: tgl(v(r, k.keluar)),
        status: teks(v(r, k.status)).toUpperCase(),
      });
    }
  }

  // ---- Data Blok (the afdeling's rows) ----
  const blok: TkBlokRow[] = [];
  const bRows = t.blok;
  const bi = bRows.findIndex((r) => r.some((x) => kunci(x) === "blok") && r.some((x) => /^luas/.test(kunci(x))));
  if (bi >= 0) {
    const bh = bRows[bi].map(kunci);
    const sub = (bRows[bi + 1] ?? []).map(kunci);
    const bc = (re: RegExp) => bh.findIndex((h) => re.test(h));
    const b = {
      estate: bc(/^estate$/),
      kebun: bc(/^kebun$/),
      divisi: bc(/^divisi$/),
      blok: bc(/^blok$/),
      tt: bc(/^tahun tanam$/),
      ha: bc(/^luas/),
      pokok: bc(/^pokok$/),
      sph: bc(/^sph$/),
      berat: sub.indexOf("berat"),
      sedang: sub.indexOf("sedang"),
      ringan: sub.indexOf("ringan"),
    };
    const seen = new Set<string>();
    for (const r of bRows.slice(bi + 1)) {
      const kode = teks(v(r, b.blok)).toUpperCase();
      if (!kode || !samaAfd(v(r, b.estate)) || seen.has(kode)) continue;
      seen.add(kode);
      const tt = angkaAtauNull(v(r, b.tt));
      blok.push({
        kebun: teks(v(r, b.kebun)),
        divisi: teks(v(r, b.divisi)),
        blok: kode,
        tahun_tanam: tt ? Math.round(tt) : null,
        ha: angkaAtauNull(v(r, b.ha)),
        pokok: angkaAtauNull(v(r, b.pokok)),
        sph: angkaAtauNull(v(r, b.sph)),
        berat_ha: angkaAtauNull(v(r, b.berat)),
        sedang_ha: angkaAtauNull(v(r, b.sedang)),
        ringan_ha: angkaAtauNull(v(r, b.ringan)),
      });
    }
  }
  return { afdeling, bulan, bkm, karyawan, blok, lewati, afdelingKosong, masaDepan: masaDepan.n ? masaDepan : undefined };
}
