// BKM (Buku Kerja Mandor) of an estate afdeling, e.g. "BKM WJA-LUBAKAN NOVEMBER 2026.xlsx": the dashboard Tenaga Kerja
// & Areal takes only three sheets of it - "BKM WJA" (one row per worker per day: absensi, the work, blok, pokok pruning,
// Ha perawatan), "Data Karyawan" and "Data Blok". Columns are found by their header text. No upah / KTP is taken.
// Read with SheetJS limited to those sheets: the files are big (20+ MB, hidden check sheets of 10.000 rows).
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
export type TkBkmParse = { afdeling: string; bulan: string[]; bkm: TkBkmRow[]; karyawan: TkKaryawanRow[]; blok: TkBlokRow[]; lewati: number };

type Cell = string | number | boolean | null | undefined;
const teks = (v: Cell) => (v === null || v === undefined || typeof v === "boolean" ? "" : String(v)).replace(/\s+/g, " ").trim();
const angka = (v: Cell) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(teks(v).replace(",", "."))) && teks(v) !== "" ? Number(teks(v).replace(",", ".")) : 0);
const angkaAtauNull = (v: Cell) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const kunci = (s: Cell) => teks(s).toLowerCase().replace(/[^a-z0-9%()]+/g, " ").trim();

// An Excel date (serial number, or text dd/mm/yyyy / yyyy-mm-dd) -> "yyyy-mm-dd".
function tanggal(v: Cell): string | null {
  let y = 0, m = 0, d = 0;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else {
    const s = teks(v);
    let x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
    else if ((x = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) [y, m, d] = [Number(x[3]), Number(x[2]), Number(x[1])];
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

  // ---- BKM ----
  const bkmRows = rowsOf(sBkm);
  const hi = bkmRows.findIndex((r) => r.some((c) => kunci(c) === "tanggal bkm"));
  if (hi < 0) throw new Error('Kolom "Tanggal BKM" tidak ditemukan di sheet BKM');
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
  if (c.nik < 0 || c.tanggal < 0) throw new Error("Kolom NIK / Tanggal BKM tidak ditemukan di sheet BKM");
  // The jenis perawatan header is sometimes typed over (e.g. "MANUAL SLASHING"): it is the column after Tahun Tanam I.
  if (c.rJenis < 0 && col("Perawatan-Tahun Tanam I") >= 0) c.rJenis = col("Perawatan-Tahun Tanam I") + 1;
  if (c.rJenis2 < 0 && col("Perawatan-Tahun Tanam II") >= 0) c.rJenis2 = col("Perawatan-Tahun Tanam II") + 1;
  const v = (r: Cell[], i: number) => (i >= 0 ? r[i] : null);
  const afdelingHitung = new Map<string, number>();
  const bkm: TkBkmRow[] = [];
  let lewati = 0;
  for (const r of bkmRows.slice(hi + 1)) {
    const nik = teks(v(r, c.nik));
    const tgl = tanggal(v(r, c.tanggal));
    if (!nik || !tgl) {
      if (nik || tgl) lewati++;
      continue;
    }
    const est = teks(v(r, c.estate));
    if (est) afdelingHitung.set(est, (afdelingHitung.get(est) ?? 0) + 1);
    const absensi = teks(v(r, c.absensi)).toUpperCase();
    const jabatan = teks(v(r, c.jabatan));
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
      tanggal: tgl,
      nik,
      // "Kamsyah-WJA0022" -> "Kamsyah"
      nama: teks(v(r, c.nama)).replace(new RegExp(`\\s*-\\s*${nik.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), ""),
      divisi: teks(v(r, c.div)),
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
  if (!bkm.length) throw new Error("Tidak ada baris BKM (NIK dan Tanggal BKM) di file ini");
  const afdeling = [...afdelingHitung.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  const bulan = [...new Set(bkm.map((b) => b.tanggal.slice(0, 7)))].sort();
  const samaAfd = (s: Cell) => kunci(s) === kunci(afdeling);

  // ---- Data Karyawan (only the afdeling's own rows: the sheet may also hold other estates') ----
  const karyawan: TkKaryawanRow[] = [];
  const kRows = rowsOf(sKar);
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
        tmk: tanggal(v(r, k.masuk)),
        tgl_keluar: tanggal(v(r, k.keluar)),
        status: teks(v(r, k.status)).toUpperCase(),
      });
    }
  }

  // ---- Data Blok (the afdeling's rows) ----
  const blok: TkBlokRow[] = [];
  const bRows = rowsOf(sBlok);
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
  return { afdeling, bulan, bkm, karyawan, blok, lewati };
}
