import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tahanTinggiHalaman } from "../components/InventoryTabs";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, BarChart3, Monitor, Briefcase, CalendarCheck, Database, FileUp, LandPlot, LayoutDashboard, RefreshCw, Scissors, Search, Sprout, UserCheck, Users } from "lucide-react";
import { api, ApiError, type TkBlok, type TkData, type TkSimpanHasil, type TkSumber } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { can } from "../lib/access";
import { ExportButtons } from "../components/ExportButtons";
import { ActivityLogButton } from "../components/ActivityLogButton";
import { Panel, Tip } from "../components/KoperasiDashboard";
import { chartOf, printTable, type ReportSection, type SectionReport } from "../lib/printTable";
import { readBkm, type TkBkmParse } from "../lib/tkBkmExcel";
import { cetakTampilan } from "../lib/cetakTampilan";
import { labelNilai } from "../components/TkLabel";
import { bulanLabel, bulanPendek, C, GRID, KELOMPOK, kelompokOf, mulaiData, n0, n2, pct, tanpaNol, TICK, tglLabel } from "../lib/tkGrafik";

// Tenaga Kerja & Areal of one estate of PT WJA / KNS (WJA Lubakan, WJA Tagul, KNS Malapiak, KNS Tagang - never mixed) since
// it began, from its BKM (Buku Kerja Mandor) uploaded per
// month: who was on the BKM and present each day / month, what they did (pruning, slashing, mandor ...), and the area -
// the afdeling's Data Blok (Ha, pokok, tahun tanam) and how much of it was worked (pokok pruned, Ha slashed).
const errText = (e: unknown, def: string) => (e instanceof ApiError && e.message ? e.message : e instanceof Error && e.message ? e.message : def);


// Width the charts are drawn at for a printout / PDF (A4 landscape).
const CETAK_W = 1000;
const input = "text-sm rounded-md border border-[var(--border)] px-2.5 py-1.5 bg-white";
const btn = "inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border";
const btnBiru = `${btn} bg-[var(--primary)] border-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50`;
const btnPutih = `${btn} bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50`;
const th = "px-2 py-1.5 font-medium whitespace-nowrap";

function Tabel({ head, children, kanan = [] }: { head: string[]; children: ReactNode; kanan?: number[] }) {
  return (
    <div className="overflow-x-auto max-h-[520px]">
      <table className="w-full text-sm">
        <thead className="text-xs text-[var(--text-secondary)] bg-[#f6f8fb] sticky top-0 z-10">
          <tr>
            {head.map((h, i) => (
              <th key={i} className={`${th} ${kanan.includes(i) ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}
const td = "px-2 py-1.5";
const tdR = "px-2 py-1.5 text-right";

// Rows name x month (HK per pekerjaan, orang per jabatan), the biggest of the last month first.
function matriks(rows: { bulan: string; nama: string; n: number }[], last: string): [string, Map<string, number>][] {
  const m = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const x = m.get(r.nama) ?? new Map<string, number>();
    x.set(r.bulan, (x.get(r.bulan) ?? 0) + r.n);
    m.set(r.nama, x);
  }
  const total = (x: Map<string, number>) => [...x.values()].reduce((s, v) => s + v, 0);
  return [...m.entries()].sort((a, b) => (b[1].get(last) ?? 0) - (a[1].get(last) ?? 0) || total(b[1]) - total(a[1]));
}

type FileSiap = { nama: string; parse: TkBkmParse };

export function TenagaKerjaPage({ estate, kebun }: { estate: "KNS" | "WJA"; kebun: string }) {
  const { user } = useAuth();
  const bolehUbah = can(user, "tk.edit");
  // The estate of this page: the server only gives / takes its rows (afdeling = the BKM's Estate column).
  const afdeling = kebun;
  const [data, setData] = useState<TkData | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [pesan, setPesan] = useState("");

  useEffect(() => {
    setError("");
    api
      .tk(estate, afdeling)
      .then(setData)
      .catch((e) => setError(errText(e, "Data gagal dimuat, coba muat ulang")));
  }, [estate, afdeling, reload]);
  const muatUlang = () => setReload((n) => n + 1);

  // ---- Linked Google Sheets: refreshed by themselves when the page is opened (the server skips a sheet synced in the
  // last 30 minutes), then the figures are loaded again if one brought something. ----
  const [segar, setSegar] = useState(false);
  useEffect(() => {
    let batal = false;
    setSegar(true);
    api
      .tkRefresh(estate, afdeling)
      .then((r) => {
        if (!batal && r.dicek > 0) setReload((n) => n + 1);
      })
      .catch(() => {})
      .finally(() => !batal && setSegar(false));
    return () => {
      batal = true;
    };
  }, [estate, afdeling]);
  const [linkBaru, setLinkBaru] = useState("");
  const [sumberBusy, setSumberBusy] = useState<number | "baru" | null>(null);
  const [sumberErr, setSumberErr] = useState("");
  const ringkasHasil = (r: TkSimpanHasil) =>
    `${r.judul ? `${r.judul}: ` : ""}${r.n_bkm} baris BKM ${r.bulan.map(bulanLabel).join(", ")}${r.diganti ? ` (mengganti ${r.diganti})` : ""}${r.terbaru ? `, ${r.n_karyawan} karyawan, ${r.n_blok} blok` : ""}`;
  const hubungkan = async () => {
    setSumberBusy("baru");
    setSumberErr("");
    setPesan("");
    try {
      const r = await api.tkSumberTambah(estate, afdeling, linkBaru);
      setLinkBaru("");
      setPesan(`Google Sheet terhubung - ${ringkasHasil(r)}.`);
      muatUlang();
    } catch (e) {
      setSumberErr(errText(e, "Gagal menghubungkan"));
    } finally {
      setSumberBusy(null);
    }
  };
  const refreshSumber = async (id: number) => {
    setSumberBusy(id);
    setSumberErr("");
    setPesan("");
    try {
      const r = await api.tkSumberSync(estate, id);
      setPesan(`Diperbarui dari Google Sheet - ${ringkasHasil(r)}.`);
    } catch (e) {
      setSumberErr(errText(e, "Refresh gagal"));
    } finally {
      setSumberBusy(null);
      muatUlang();
    }
  };
  const lepasSumber = async (id: number, nama: string) => {
    if (!confirm(`Lepas Google Sheet "${nama}"? Data yang sudah masuk tetap ada; sheet ini tidak di-refresh lagi.`)) return;
    try {
      await api.tkSumberHapus(estate, id);
      muatUlang();
    } catch (e) {
      setSumberErr(errText(e, "Gagal melepas"));
    }
  };

  const perBulan = useMemo(() => data?.perBulan ?? [], [data]);
  const perHari = useMemo(() => data?.perHari ?? [], [data]);
  const blok = useMemo(() => data?.blok ?? [], [data]);
  const ada = perBulan.length > 0;
  // The month the cards and the daily chart show (picked at the top; the newest by default). The cumulative figures
  // (areal pruned, slashing, HK, people) run from the start to its end.
  const [bulanPilih, setBulanPilih] = useState("");
  const iCari = perBulan.findIndex((b) => b.bulan === bulanPilih);
  const iPilih = iCari >= 0 ? iCari : perBulan.length - 1;
  const terakhir = perBulan[iPilih];
  const sebelum = iPilih > 0 ? perBulan[iPilih - 1] : undefined;
  // The tab shown under the cards.
  const [tab, setTab] = useState<"ringkasan" | "harian" | "kehadiran" | "pekerjaan" | "areal" | "karyawan" | "sumber">("ringkasan");
  const awal = perHari.find((h) => h.hadir > 0)?.tanggal ?? perHari[0]?.tanggal;

  // ---- Area: Data Blok and what was worked on it, cumulative per month ----
  const blokKey = (afd: string, b: string) => `${afd}|${b.toUpperCase()}`;
  const blokMap = useMemo(() => new Map(blok.map((b) => [blokKey(b.afdeling, b.blok), b])), [blok]);
  const areal = useMemo(() => {
    const ha = blok.reduce((s, b) => s + (b.ha ?? 0), 0);
    const pokok = blok.reduce((s, b) => s + (b.pokok ?? 0), 0);
    const perKebun = new Map<string, number>();
    for (const b of blok) perKebun.set(b.kebun || "-", (perKebun.get(b.kebun || "-") ?? 0) + (b.ha ?? 0));
    return { ha, pokok, perKebun: [...perKebun.entries()] };
  }, [blok]);
  // Per blok: the totals since the start; per month: pokok pruned / Ha slashed and the share of the area pruned so far.
  const { perBlok, kumulatif } = useMemo(() => {
    const rows = data?.perBlokBulan ?? [];
    const pb = new Map<string, { afdeling: string; blok: string; pokok: number; luas: number; hk_pruning: number; hk_rawat: number; janjang: number; awal: string; akhir: string }>();
    const kum: { bulan: string; pokok: number; luas: number; haPruning: number; pokokKum: number; luasKum: number }[] = [];
    const sudah = new Map<string, number>();
    let pokokKum = 0;
    let luasKum = 0;
    for (const bln of perBulan.map((b) => b.bulan)) {
      let pokok = 0;
      let luas = 0;
      for (const r of rows.filter((x) => x.bulan === bln)) {
        const k = blokKey(r.afdeling, r.blok);
        const x = pb.get(k) ?? { afdeling: r.afdeling, blok: r.blok, pokok: 0, luas: 0, hk_pruning: 0, hk_rawat: 0, janjang: 0, awal: r.awal, akhir: r.akhir };
        x.pokok += r.pokok;
        x.luas += r.luas;
        x.hk_pruning += r.hk_pruning;
        x.hk_rawat += r.hk_rawat;
        x.janjang += r.janjang;
        x.awal = x.awal < r.awal ? x.awal : r.awal;
        x.akhir = x.akhir > r.akhir ? x.akhir : r.akhir;
        pb.set(k, x);
        pokok += r.pokok;
        luas += r.luas;
        sudah.set(k, (sudah.get(k) ?? 0) + r.pokok);
      }
      pokokKum += pokok;
      luasKum += luas;
      // Ha pruned = each blok's Ha x the share of its pokok pruned (at most all of it).
      let haPruning = 0;
      for (const [k, p] of sudah) {
        const b = blokMap.get(k);
        if (b?.ha && b.pokok) haPruning += b.ha * Math.min(1, p / b.pokok);
      }
      kum.push({ bulan: bln, pokok, luas, haPruning, pokokKum, luasKum });
    }
    return { perBlok: pb, kumulatif: kum };
  }, [data, perBulan, blokMap]);
  const akhirKum = kumulatif.find((k) => k.bulan === terakhir?.bulan) ?? kumulatif.at(-1);
  // Bloks pruned / people who worked up to the picked month.
  const blokPruningSampai = new Set((data?.perBlokBulan ?? []).filter((r) => r.pokok > 0 && r.bulan <= (terakhir?.bulan ?? "")).map((r) => `${r.afdeling}|${r.blok}`)).size;
  const orangSampai = (data?.karyawan ?? []).filter((k) => k.pertama && k.pertama.slice(0, 7) <= (terakhir?.bulan ?? "")).length;

  // ---- Work per month by kelompok, and the matrix pekerjaan x month ----
  const kerjaBulan = useMemo(() => {
    const out = perBulan.map((b) => ({ bulan: b.bulan, ...Object.fromEntries(KELOMPOK.map((k) => [k.key, 0])) }) as Record<string, number | string>);
    for (const r of data?.perBulanKerja ?? []) {
      const row = out.find((o) => o.bulan === r.bulan);
      if (row) row[kelompokOf(r.pekerjaan)] = (row[kelompokOf(r.pekerjaan)] as number) + r.hk;
    }
    return out;
  }, [data, perBulan]);
  const lastBulan = perBulan.at(-1)?.bulan ?? "";
  const matriksKerja = useMemo(() => matriks((data?.perBulanKerja ?? []).map((r) => ({ bulan: r.bulan, nama: r.pekerjaan || "-", n: r.hk })), lastBulan), [data, lastBulan]);
  const matriksJabatan = useMemo(() => matriks((data?.perBulanJabatan ?? []).map((r) => ({ bulan: r.bulan, nama: r.jabatan || "(kosong)", n: r.orang })), lastBulan), [data, lastBulan]);

  // ---- Daily chart of one month ----
  const bulanH = terakhir?.bulan ?? "";
  const hariIni = perHari.filter((h) => h.tanggal.startsWith(bulanH));
  // Kerja harian: the picked month, or every day since the start.
  const [rentangHarian, setRentangHarian] = useState<"bulan" | "semua">("bulan");
  const harian = useMemo(() => {
    const hari = rentangHarian === "bulan" ? perHari.filter((h) => h.tanggal.startsWith(bulanH)) : perHari;
    const per = new Map<string, Record<string, number>>();
    for (const r of data?.perHariKerja ?? []) {
      const m = per.get(r.tanggal) ?? {};
      const g = kelompokOf(r.pekerjaan);
      m[g] = (m[g] ?? 0) + r.orang;
      per.set(r.tanggal, m);
    }
    return hari.map((h) => ({
      tanggal: h.tanggal,
      ...Object.fromEntries(KELOMPOK.map((k) => [k.key, per.get(h.tanggal)?.[k.key] ?? 0])),
      pokok: h.pokok,
      haPruning: Math.round((h.ha_pruning ?? 0) * 100) / 100,
      luas: Math.round(h.luas * 100) / 100,
      janjang: h.janjang,
    })) as ({ tanggal: string; pokok: number; haPruning: number; luas: number; janjang: number } & Record<string, number | string>)[];
  }, [perHari, data, rentangHarian, bulanH]);
  // Job groups that worked at all in the range (each keeps its own colour).
  const kelompokHarian = KELOMPOK.filter((k) => harian.some((h) => Number(h[k.key]) > 0));
  // The charts: days somebody worked (a Sunday / holiday is no point), each chart from its first day with data.
  const hariKerjaH = harian.filter((h) => KELOMPOK.some((k) => Number(h[k.key]) > 0));
  const dataOrangH = mulaiData(hariKerjaH, kelompokHarian.map((k) => k.key));
  // One array per chart (the chart and its values must share it, see TkLabel).
  const dataMetrikPerH = Object.fromEntries(["pokok", "haPruning", "luas", "janjang"].map((k) => [k, tanpaNol(mulaiData(hariKerjaH, [k]), k)]));
  const dataMetrikH = (key: string) => dataMetrikPerH[key];
  const METRIK = [
    { key: "pokok", label: "Jumlah pokok pruning", satuan: "pokok", color: KELOMPOK[0].color, dec: 0 },
    { key: "haPruning", label: "Luas pruning", satuan: "Ha", color: KELOMPOK[0].color, dec: 2 },
    { key: "luas", label: "Luas slashing / perawatan", satuan: "Ha", color: KELOMPOK[1].color, dec: 2 },
    { key: "janjang", label: "Panen", satuan: "janjang", color: KELOMPOK[2].color, dec: 0 },
  ] as const;
  const metrikAda = METRIK.filter((m) => m.key !== "janjang" || harian.some((h) => h.janjang > 0));
  const tglSumbu = (t: string) => (rentangHarian === "bulan" ? String(Number(t.slice(8, 10))) : `${Number(t.slice(8, 10))}/${Number(t.slice(5, 7))}`);
  const judulRentang = rentangHarian === "bulan" ? (bulanH ? bulanLabel(bulanH) : "") : "sejak awal";
  const puncak = hariIni.reduce((m, h) => (h.hadir > (m?.hadir ?? -1) ? h : m), undefined as (typeof hariIni)[number] | undefined);

  // ---- Upload BKM (several files at once, saved oldest month first) ----
  const fileRef = useRef<HTMLInputElement>(null);
  const [siap, setSiap] = useState<FileSiap[]>([]);
  const [membaca, setMembaca] = useState("");
  const [busy, setBusy] = useState(false);
  const [upErr, setUpErr] = useState("");
  const cocok = (afd: string) => afd.trim().toLowerCase() === kebun.toLowerCase();
  const pilihFile = async (files: FileList | null) => {
    if (!files?.length) return;
    setUpErr("");
    setPesan("");
    const hasil: FileSiap[] = [];
    try {
      for (const f of Array.from(files)) {
        setMembaca(`Membaca ${f.name}...`);
        try {
          hasil.push({ nama: f.name, parse: await readBkm(f) });
        } catch (e) {
          throw new Error(`${f.name}: ${errText(e, "tidak bisa dibaca")}`);
        }
      }
      setSiap(hasil.sort((a, b) => (a.parse.bulan.at(-1) ?? "").localeCompare(b.parse.bulan.at(-1) ?? "")));
    } catch (e) {
      setUpErr(errText(e, "File tidak bisa dibaca"));
    } finally {
      setMembaca("");
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const simpanSemua = async () => {
    setBusy(true);
    setUpErr("");
    const catatan: string[] = [];
    try {
      for (const f of siap) {
        setMembaca(`Menyimpan ${f.nama}...`);
        const p = f.parse;
        const r = await api.tkBkm(estate, { afdeling: kebun, nama_file: f.nama, bkm: p.bkm, karyawan: p.karyawan, blok: p.blok });
        catatan.push(`${p.afdeling} ${r.bulan.map(bulanLabel).join(", ")}: ${r.n_bkm} baris BKM${r.diganti ? ` (mengganti ${r.diganti})` : ""}`);
      }
      setSiap([]);
      setPesan(`Tersimpan - ${catatan.join("; ")}.`);
      muatUlang();
    } catch (e) {
      setUpErr(`${catatan.length ? `Tersimpan: ${catatan.join("; ")}. ` : ""}Gagal: ${errText(e, "tidak bisa menyimpan")}`);
      muatUlang();
    } finally {
      setBusy(false);
      setMembaca("");
    }
  };
  const hapusBulan = async (afd: string, bln: string) => {
    if (!confirm(`Hapus semua baris BKM ${afd} ${bulanLabel(bln)}? Data Karyawan dan Data Blok tetap.`)) return;
    try {
      const r = await api.tkBkmHapus(estate, afd, bln);
      setPesan(`${r.n} baris BKM ${afd} ${bulanLabel(bln)} dihapus.`);
      muatUlang();
    } catch (e) {
      setUpErr(errText(e, "Gagal menghapus"));
    }
  };

  // ---- Lists ----
  const [cari, setCari] = useState("");
  const [hanyaDikerjakan, setHanyaDikerjakan] = useState(false);
  const karyawan = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return (data?.karyawan ?? []).filter((k) => !q || [k.nik, k.nama, k.jabatan, k.divisi].some((x) => (x ?? "").toLowerCase().includes(q)));
  }, [data, cari]);
  const blokList = useMemo(() => {
    const dikerjakan = new Set(perBlok.keys());
    const list: (TkBlok & { kerja?: ReturnType<typeof perBlok.get> })[] = blok.map((b) => ({ ...b, kerja: perBlok.get(blokKey(b.afdeling, b.blok)) }));
    // Worked bloks not in Data Blok (typo / another afdeling's) are listed too.
    for (const [k, x] of perBlok)
      if (!blokMap.has(k)) list.push({ afdeling: x.afdeling, kebun: "", divisi: "", blok: x.blok, tahun_tanam: null, ha: null, pokok: null, sph: null, berat_ha: null, sedang_ha: null, ringan_ha: null, kerja: x });
    return list.filter((b) => !hanyaDikerjakan || dikerjakan.has(blokKey(b.afdeling, b.blok)));
  }, [blok, perBlok, blokMap, hanyaDikerjakan]);

  const pokokRef = useRef<HTMLDivElement>(null);
  const bulanRef = useRef<HTMLDivElement>(null);
  const hariRef = useRef<HTMLDivElement>(null);
  const kerjaRef = useRef<HTMLDivElement>(null);
  const arealRef = useRef<HTMLDivElement>(null);

  // A printout needs every chart, but only the open tab's are on screen: for a moment all of them are drawn off
  // screen at the print width without animation, captured, and removed.
  const [cetak, setCetak] = useState(false);
  const cetakRef = useRef<Record<string, HTMLDivElement | null>>({});
  const slotCetak = (k: string) => (el: HTMLDivElement | null) => {
    cetakRef.current[k] = el;
  };
  const siapkanGrafik = async () => {
    setCetak(true);
    try {
      const kunci = ["pekerja", "areal", "kerja", "pokok", ...(hariIni.length ? ["hari"] : []), ...(harian.length ? ["harianOrang", ...metrikAda.map((m) => `m_${m.key}`)] : [])];
      const siap = () => kunci.every((k) => cetakRef.current[k]?.querySelector("svg.recharts-surface"));
      for (let i = 0; i < 60 && !siap(); i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 120));
      const g = cetakRef.current;
      return {
        pekerja: chartOf(g.pekerja, [
          { label: "Orang di BKM", color: C.orang },
          { label: "Rata-rata hadir / hari", color: C.rata },
        ]),
        hari: chartOf(g.hari, [
          { label: "Hadir", color: C.hadir },
          { label: "Mangkir", color: C.mangkir },
          { label: "Izin", color: C.izin },
          { label: "Sakit", color: C.sakit },
        ]),
        kerja: chartOf(g.kerja, KELOMPOK.map((k) => ({ label: k.key, color: k.color }))),
        pokok: chartOf(g.pokok, [{ label: "Pokok pruning", color: C.pruning }]),
        harianOrang: chartOf(g.harianOrang, kelompokHarian.map((k) => ({ label: k.key, color: k.color }))),
        metrik: metrikAda.map((m) => ({ m, chart: chartOf(g[`m_${m.key}`], [{ label: `${m.label} (${m.satuan})`, color: m.color }]) })),
        areal: chartOf(g.areal, [
          { label: "Areal sudah pruning (Ha)", color: C.pruning },
          { label: "Slashing kumulatif (Ha)", color: C.slashing },
        ]),
      };
    } finally {
      setCetak(false);
    }
  };
  const judulCetak = `Tenaga Kerja & Areal PT ${estate} Estate ${kebun}`;
  const subCetak = () => [awal ? `Dari BKM sejak ${tglLabel(awal)} sampai ${tglLabel(perHari.at(-1)?.tanggal)}` : ""].filter(Boolean);
  const harianSections = (g: Awaited<ReturnType<typeof siapkanGrafik>>): ReportSection[] =>
    harian.length
      ? [
          {
            heading: `Jumlah pekerja per hari menurut pekerjaan · ${judulRentang}`,
            chart: g.harianOrang,
            note: "Cara baca: satu garis = satu jenis pekerjaan. Tinggi garis = jumlah orang yang mengerjakan pekerjaan itu pada tanggal tersebut.",
            columns: [],
            rows: [],
          },
          ...g.metrik.map(({ m, chart }) => ({
            heading: `${m.label} per hari (${m.satuan}) · ${judulRentang}`,
            chart,
            note: `Cara baca: satu titik = hasil satu hari; hanya hari yang ada pekerjaan ini yang digambar. ${totalMetrik(m).teks}.`,
            columns: [],
            rows: [],
          })),
        ]
      : [];
  const hariSection = (chart: ReportSection["chart"]): ReportSection => ({
    heading: `Kehadiran harian ${bulanH ? bulanLabel(bulanH) : ""}`,
    chart,
    note: puncak ? `Tertinggi ${puncak.hadir} orang hadir (${tglLabel(puncak.tanggal)})` : undefined,
    columns: [],
    rows: [],
  });

  // The charts alone, one under another, with the picked month's headline figures on top - for a PDF.
  const [grafikBusy, setGrafikBusy] = useState(false);
  // The page as it looks (the open tab), on paper.
  const halaman = useRef<HTMLDivElement>(null);
  const [layarBusy, setLayarBusy] = useState(false);
  const cetakLayar = async () => {
    setLayarBusy(true);
    try {
      await cetakTampilan(halaman.current);
    } finally {
      setLayarBusy(false);
    }
  };
  const cetakGrafik = async () => {
    setGrafikBusy(true);
    try {
      const g = await siapkanGrafik();
      const ringkas = terakhir
        ? [
            `${bulanLabel(terakhir.bulan)}: ${terakhir.orang} orang di BKM · rata-rata hadir ${n2(Math.round(rataHadir(terakhir) * 10) / 10)} / hari · kehadiran ${pct(terakhir.hk, terakhir.hk + terakhir.mangkir + terakhir.izin + terakhir.sakit)}`,
            `Areal ${n2(areal.ha)} Ha (${blok.length} blok, ${n0(areal.pokok)} pokok) · sudah pruning ${n2(Math.round((akhirKum?.haPruning ?? 0) * 100) / 100)} Ha (${pct(akhirKum?.haPruning ?? 0, areal.ha)})`,
          ]
        : [];
      printTable({
        title: `Grafik ${judulCetak}`,
        subtitle: [...subCetak(), ...ringkas],
        landscape: true,
        sections: [
          { heading: "Pekerja per bulan", chart: g.pekerja, note: "Orang yang ada di BKM dan rata-rata hadir per hari kerja", columns: [], rows: [] },
          ...(g.hari ? [hariSection(g.hari)] : []),
          ...harianSections(g),
          { heading: "HK per pekerjaan", chart: g.kerja, note: "Hari kerja hadir per bulan, menurut pekerjaan di BKM", columns: [], rows: [] },
          { heading: "Pokok pruning per bulan", chart: g.pokok, note: `Total pokok di Data Blok ${n0(areal.pokok)}`, columns: [], rows: [] },
          { heading: "Areal dikerjakan (kumulatif)", chart: g.areal, note: `Ha, dari ${n2(areal.ha)} Ha`, columns: [], rows: [] },
        ],
      });
    } finally {
      setGrafikBusy(false);
    }
  };

  const buildReport = async (): Promise<SectionReport> => {
    const g = await siapkanGrafik();
    const right = "right" as const;
    const bulanCols = perBulan.map((b) => ({ label: bulanPendek(b.bulan), align: right }));
    return {
      title: judulCetak,
      subtitle: subCetak(),
      landscape: true,
      sections: [
        {
          heading: "Pekerja per bulan",
          chart: g.pekerja,
          columns: [
            { label: "Bulan" },
            { label: "Orang di BKM", align: right },
            { label: "Hadir min. 1x", align: right },
            { label: "Baru", align: right },
            { label: "Berhenti", align: right },
            { label: "Hari kerja", align: right },
            { label: "HK hadir", align: right },
            { label: "Rata hadir / hari", align: right },
            { label: "Mangkir", align: right },
            { label: "Izin", align: right },
            { label: "Sakit", align: right },
            { label: "Lembur (jam)", align: right },
          ],
          rows: perBulan.map((b) => [bulanLabel(b.bulan), b.orang, b.orang_hadir, b.baru, b.berhenti, b.hari, b.hk, b.hari ? Math.round((b.hk / b.hari) * 10) / 10 : "", b.mangkir, b.izin, b.sakit, b.lembur]),
        },
        ...(g.hari
          ? [
              {
                ...hariSection(g.hari),
                columns: [{ label: "Tanggal" }, { label: "Orang di BKM", align: right }, { label: "Hadir", align: right }, { label: "Mangkir", align: right }, { label: "Izin", align: right }, { label: "Sakit", align: right }],
                rows: hariIni.map((h) => [tglLabel(h.tanggal), h.orang, h.hadir, h.mangkir, h.izin, h.sakit]),
              },
            ]
          : []),
        {
          heading: "HK per pekerjaan",
          chart: g.kerja,
          columns: [{ label: "Pekerjaan" }, ...bulanCols],
          rows: matriksKerja.map(([nama, m]) => [nama, ...perBulan.map((b) => m.get(b.bulan) ?? "")]),
        },
        {
          heading: "Orang per jabatan",
          columns: [{ label: "Jabatan" }, ...bulanCols],
          rows: matriksJabatan.map(([nama, m]) => [nama, ...perBulan.map((b) => m.get(b.bulan) ?? "")]),
        },
        ...harianSections(g),
        { heading: "Pokok pruning per bulan", chart: g.pokok, columns: [], rows: [] },
        {
          heading: `Areal: ${n2(areal.ha)} Ha, ${blok.length} blok, ${n0(areal.pokok)} pokok`,
          chart: g.areal,
          columns: [{ label: "Bulan" }, { label: "Pokok pruning", align: right }, { label: "Ha slashing", align: right }, { label: "Pokok pruning kumulatif", align: right }, { label: "Areal sudah pruning (Ha)", align: right }, { label: "% areal", align: right }],
          rows: kumulatif.map((k) => [bulanLabel(k.bulan), k.pokok, Math.round(k.luas * 100) / 100, k.pokokKum, Math.round(k.haPruning * 100) / 100, areal.ha ? Math.round((k.haPruning / areal.ha) * 1000) / 10 : ""]),
        },
        {
          heading: "Per blok",
          columns: [
            { label: "Divisi" },
            { label: "Blok" },
            { label: "Kebun" },
            { label: "TT" },
            { label: "Ha", align: right },
            { label: "Pokok", align: right },
            { label: "Pokok pruning", align: right },
            { label: "% pruning", align: right },
            { label: "Ha slashing", align: right },
            { label: "HK", align: right },
            { label: "Terakhir" },
          ],
          rows: blokList.map((b) => [
            b.divisi,
            b.blok,
            b.kebun,
            b.tahun_tanam ?? "",
            b.ha ?? "",
            b.pokok ?? "",
            b.kerja?.pokok ?? "",
            b.kerja && b.pokok ? Math.round((b.kerja.pokok / b.pokok) * 1000) / 10 : "",
            b.kerja ? Math.round(b.kerja.luas * 100) / 100 : "",
            b.kerja ? b.kerja.hk_pruning + b.kerja.hk_rawat : "",
            b.kerja ? tglLabel(b.kerja.akhir) : "",
          ]),
        },
        {
          heading: "Karyawan",
          columns: [{ label: "NIK" }, { label: "Nama" }, { label: "Jabatan" }, { label: "Divisi" }, { label: "L/P" }, { label: "Status" }, { label: "HK hadir", align: right }, { label: "Mangkir", align: right }, { label: "Pertama di BKM" }, { label: "Terakhir di BKM" }],
          rows: karyawan.map((k) => [k.nik, k.nama, k.jabatan, k.divisi, k.gender, k.status || (k.di_data ? "" : "tidak ada di Data Karyawan"), k.hk, k.mangkir, tglLabel(k.pertama), tglLabel(k.terakhir)]),
        },
      ],
    };
  };

  const jamLalu = (iso: string | null) => {
    if (!iso) return "belum pernah";
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    return m < 1 ? "baru saja" : m < 60 ? `${m} menit lalu` : m < 60 * 24 ? `${Math.round(m / 60)} jam lalu` : new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  };
  const sumberUtama = data?.sumber.at(-1);
  // A linked sheet's state: synced, waiting for its BKM to be filled in (amber, not an error), or failed (red, with why).
  const statusSumber = (s: TkSumber) => (s.sync_ok !== false ? "ok" : /^BKM masih kosong/.test(s.hasil ?? "") ? "kosong" : "gagal");
  const kehadiran = (b: { hk: number; mangkir: number; izin: number; sakit: number }) => (b.hk + b.mangkir + b.izin + b.sakit ? b.hk / (b.hk + b.mangkir + b.izin + b.sakit) : 0);
  const rataHadir = (b: { hk: number; hari: number }) => (b.hari ? b.hk / b.hari : 0);
  const persenPruning = akhirKum && areal.ha ? akhirKum.haPruning / areal.ha : 0;

  const TABS = [
    { key: "ringkasan", label: "Ringkasan", icon: LayoutDashboard },
    { key: "harian", label: "Kerja Harian", icon: Activity },
    { key: "kehadiran", label: "Kehadiran", icon: UserCheck },
    { key: "pekerjaan", label: "Pekerjaan", icon: Briefcase },
    { key: "areal", label: "Areal & Blok", icon: LandPlot },
    { key: "karyawan", label: "Karyawan", icon: Users },
    { key: "sumber", label: "Sumber data", icon: Database },
  ] as const;

  // Charts: one axis each, thin marks with a 2px surface gap between stacked fills, a legend for 2+ series.
  const dataPekerjaBulan = mulaiData(
    perBulan.map((b) => ({ ...b, rata: Math.round(rataHadir(b) * 10) / 10 })),
    ["orang", "rata"]
  );
  const dataArealKum = mulaiData(
    kumulatif.map((k) => ({ ...k, haPruning: Math.round(k.haPruning * 100) / 100, luasKum: Math.round(k.luasKum * 100) / 100 })),
    ["haPruning", "luasKum"]
  );
  const dataKerjaBulan = mulaiData(kerjaBulan, KELOMPOK.map((k) => k.key));
  const dataPokokBulan = mulaiData(kumulatif, ["pokok"]);
  const grafikPekerja = (p = false) => (
    <div ref={p ? slotCetak("pekerja") : bulanRef} className="h-72" style={p ? { width: CETAK_W } : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={dataPekerjaBulan} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={TICK} width={40} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: "rgba(31,107,69,0.06)" }}
            content={({ active, payload }) => {
              const b = active && (payload?.[0]?.payload as (typeof perBulan)[number] & { rata: number });
              if (!b) return null;
              return (
                <Tip
                  lines={[
                    <b key="b">{bulanLabel(b.bulan)}</b>,
                    <div key="o">Orang di BKM {b.orang} · hadir min. 1x {b.orang_hadir}</div>,
                    <div key="r">
                      Rata-rata hadir {n2(b.rata)} / hari ({n0(b.hk)} HK, {b.hari} hari)
                    </div>,
                    <div key="n">
                      Baru {b.baru} · berhenti {b.berhenti}
                    </div>,
                  ]}
                />
              );
            }}
          />
          <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
          <Line isAnimationActive={!p} dataKey="orang" name="Orang di BKM" label={labelNilai(dataPekerjaBulan, "orang", 0, "auto", true)} stroke={C.orang} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.orang, stroke: "#fff", strokeWidth: 2 }} />
          <Line isAnimationActive={!p} dataKey="rata" name="Rata-rata hadir / hari" label={labelNilai(dataPekerjaBulan, "rata", 1, "auto", true)} stroke={C.rata} strokeWidth={2} dot={{ r: 4, fill: C.rata, stroke: "#fff", strokeWidth: 2 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
  const grafikAreal = (p = false) => (
    <div ref={p ? slotCetak("areal") : arealRef} className="h-72" style={p ? { width: CETAK_W } : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={dataArealKum} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} />
          <YAxis tick={TICK} width={44} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
          <Tooltip
            content={({ active, payload }) => {
              const k = active && (payload?.[0]?.payload as (typeof kumulatif)[number]);
              if (!k) return null;
              return (
                <Tip
                  lines={[
                    <b key="b">s/d {bulanLabel(k.bulan)}</b>,
                    <div key="a">
                      Areal sudah pruning {n2(k.haPruning)} Ha ({pct(k.haPruning, areal.ha)})
                    </div>,
                    <div key="l">Slashing kumulatif {n2(k.luasKum)} Ha</div>,
                  ]}
                />
              );
            }}
          />
          <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
          <Line isAnimationActive={!p} dataKey="haPruning" name="Areal sudah pruning (Ha)" label={labelNilai(dataArealKum, "haPruning", 2, "auto", true)} stroke={C.pruning} strokeWidth={2} dot={{ r: 4, fill: C.pruning, stroke: "#fff", strokeWidth: 2 }} />
          <Line isAnimationActive={!p} dataKey="luasKum" name="Slashing kumulatif (Ha)" label={labelNilai(dataArealKum, "luasKum", 2, "auto", true)} stroke={C.slashing} strokeWidth={2} dot={{ r: 4, fill: C.slashing, stroke: "#fff", strokeWidth: 2 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );

  const grafikHarianOrang = (p = false) => (
    <div ref={p ? slotCetak("harianOrang") : undefined} className="h-80" style={p ? { width: CETAK_W } : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={dataOrangH} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="tanggal" tickFormatter={tglSumbu} tick={TICK} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis allowDecimals={false} tick={TICK} width={36} axisLine={false} tickLine={false} />
          <Tooltip
            content={({ active, payload }) => {
              const h = active && (payload?.[0]?.payload as (typeof harian)[number]);
              if (!h) return null;
              return (
                <Tip
                  lines={[
                    <b key="t">{tglLabel(h.tanggal)}</b>,
                    ...kelompokHarian.map((k) => (
                      <div key={k.key} className="flex items-center gap-1.5">
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: k.color }} />
                        {k.key}: <b>{Number(h[k.key])}</b> orang
                      </div>
                    )),
                  ]}
                />
              );
            }}
          />
          <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
          {kelompokHarian.map((k) => (
            <Line
              key={k.key}
              isAnimationActive={!p}
              type="linear"
              dataKey={k.key}
              name={k.key}
              label={labelNilai(dataOrangH, k.key, 0, "auto", true)}
              stroke={k.color}
              strokeWidth={2}
              dot={harian.length <= 31 ? { r: 3, fill: k.color, stroke: "#fff", strokeWidth: 1.5 } : false}
              activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
  const grafikMetrik = (m: (typeof METRIK)[number], p = false) => (
    <div ref={p ? slotCetak(`m_${m.key}`) : undefined} className="h-52" style={p ? { width: CETAK_W } : undefined}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={dataMetrikH(m.key)} margin={{ top: 20, right: 16, left: -4, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="tanggal" tickFormatter={tglSumbu} tick={TICK} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis tick={TICK} width={48} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: m.dec })} />
          <Tooltip
            formatter={(v) => [`${Number(v).toLocaleString("id-ID", { maximumFractionDigits: m.dec })} ${m.satuan}`, m.label]}
            labelFormatter={(l) => tglLabel(String(l))}
          />
          <Line
            isAnimationActive={!p}
            type="linear"
            dataKey={m.key}
            name={m.label}
            label={labelNilai(dataMetrikH(m.key), m.key, m.dec)}
            stroke={m.color}
            strokeWidth={2}
            connectNulls
            dot={dataMetrikH(m.key).length <= 31 ? { r: 3, fill: m.color, stroke: "#fff", strokeWidth: 1.5 } : false}
            activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
  const totalMetrik = (m: (typeof METRIK)[number]) => {
    const tot = harian.reduce((a, h) => a + Number(h[m.key] ?? 0), 0);
    const hariKerja = harian.filter((h) => Number(h[m.key]) > 0).length;
    const f = (x: number) => x.toLocaleString("id-ID", { maximumFractionDigits: m.dec });
    // The highest and the lowest day (of the days with this work), for a printout without a value at every point.
    const ada = harian.filter((h) => Number(h[m.key]) > 0);
    const tinggi = ada.reduce<(typeof ada)[number] | undefined>((x, h) => (!x || Number(h[m.key]) > Number(x[m.key]) ? h : x), undefined);
    const rendah = ada.reduce<(typeof ada)[number] | undefined>((x, h) => (!x || Number(h[m.key]) < Number(x[m.key]) ? h : x), undefined);
    const tglPendek = (t: string) => tglLabel(t).replace(/ \d{4}$/, "");
    const ujung = tinggi && rendah ? ` · tertinggi ${f(Number(tinggi[m.key]))} (${tglPendek(tinggi.tanggal)}) · terendah ${f(Number(rendah[m.key]))} (${tglPendek(rendah.tanggal)})` : "";
    return { tot, teks: `Total ${f(tot)} ${m.satuan}${hariKerja ? ` · rata-rata ${f(tot / hariKerja)} / hari kerja (${hariKerja} hari)` : ""}${ujung}` };
  };
  const grafikHari = (p = false) => (
    <div ref={p ? slotCetak("hari") : hariRef} className="h-72" style={p ? { width: CETAK_W } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hariIni} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="tanggal" tickFormatter={(t: string) => String(Number(t.slice(8, 10)))} tick={TICK} interval={0} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={TICK} width={36} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(31,107,69,0.06)" }}
                    content={({ active, payload }) => {
                      const h = active && (payload?.[0]?.payload as (typeof hariIni)[number]);
                      if (!h) return null;
                      return (
                        <Tip
                          lines={[
                            <b key="t">{tglLabel(h.tanggal)}</b>,
                            <div key="h">
                              Hadir {h.hadir} dari {h.orang} di BKM
                            </div>,
                            <div key="a">
                              Mangkir {h.mangkir} · izin {h.izin} · sakit {h.sakit}
                              {h.lain ? ` · lain ${h.lain}` : ""}
                            </div>,
                            <div key="k">
                              Pruning {h.hk_pruning} HK ({n0(h.pokok)} pokok) · slashing {h.hk_rawat} HK ({n2(h.luas)} Ha)
                            </div>,
                          ]}
                        />
                      );
                    }}
                  />
                  <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
                  <Bar isAnimationActive={!p} dataKey="hadir" name="Hadir" stackId="a" fill={C.hadir} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                  <Bar isAnimationActive={!p} dataKey="mangkir" name="Mangkir" stackId="a" fill={C.mangkir} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                  <Bar isAnimationActive={!p} dataKey="izin" name="Izin" stackId="a" fill={C.izin} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                  <Bar isAnimationActive={!p} dataKey="sakit" name="Sakit" stackId="a" fill={C.sakit} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
  );
  const grafikKerja = (p = false) => (
    <div ref={p ? slotCetak("kerja") : kerjaRef} className="h-80" style={p ? { width: CETAK_W } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dataKerjaBulan} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={TICK} width={44} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
                  <Tooltip cursor={{ fill: "rgba(31,107,69,0.06)" }} formatter={(v) => `${n0(Number(v))} HK`} labelFormatter={(l) => bulanLabel(String(l))} />
                  <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
                  {KELOMPOK.filter((k) => kerjaBulan.some((r) => Number(r[k.key]) > 0)).map((k) => (
                    <Line isAnimationActive={!p} key={k.key} type="linear" dataKey={k.key} name={k.key} label={labelNilai(dataKerjaBulan, k.key, 0, "auto", true)} stroke={k.color} strokeWidth={2} connectNulls dot={{ r: 4, fill: k.color, stroke: "#fff", strokeWidth: 2 }} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
  );
  const grafikPokok = (p = false) => (
    <div ref={p ? slotCetak("pokok") : pokokRef} className="h-64" style={p ? { width: CETAK_W } : undefined}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={dataPokokBulan} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} />
                      <YAxis tick={TICK} width={52} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
                      <Tooltip cursor={{ fill: "rgba(31,107,69,0.06)" }} formatter={(v) => `${n0(Number(v))} pokok`} labelFormatter={(l) => bulanLabel(String(l))} />
                      <Line isAnimationActive={!p} dataKey="pokok" name="Pokok pruning" label={labelNilai(dataPokokBulan, "pokok")} stroke={C.pruning} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.pruning, stroke: "#fff", strokeWidth: 2 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
  );

  return (
    <div ref={halaman} className="space-y-4">
      {cetak && (
        <div aria-hidden style={{ position: "fixed", left: -20000, top: 0, width: CETAK_W, pointerEvents: "none" }}>
          {grafikPekerja(true)}
          {hariIni.length > 0 && grafikHari(true)}
          {harian.length > 0 && grafikHarianOrang(true)}
          {harian.length > 0 && metrikAda.map((m) => <div key={m.key}>{grafikMetrik(m, true)}</div>)}
          {grafikKerja(true)}
          {grafikPokok(true)}
          {grafikAreal(true)}
        </div>
      )}
      {/* ---- Header band ---- */}
      <div className="rounded-xl overflow-hidden shadow-sm" style={{ background: "linear-gradient(120deg, #17573a 0%, #1f6b45 55%, #2b8457 100%)" }}>
        <div className="px-5 pt-4 pb-3 text-white flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-white/70 font-semibold">Tenaga Kerja &amp; Areal · PT {estate}</div>
            <h1 className="text-2xl font-bold leading-tight mt-0.5">Estate {kebun}</h1>
            <p className="text-sm text-white/80 mt-0.5">
              {awal ? (
                <>
                  Sejak {tglLabel(awal)} · data BKM sampai {tglLabel(perHari.at(-1)?.tanggal)}
                </>
              ) : (
                "Belum ada data BKM"
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {sumberUtama && (
              <button
                onClick={() => refreshSumber(sumberUtama.id)}
                disabled={sumberBusy !== null}
                title={`${sumberUtama.judul || "Google Sheet"}: ${sumberUtama.hasil ?? ""}`}
                className="inline-flex items-center gap-2 text-xs px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 border border-white/25 disabled:opacity-60 max-w-full"
              >
                <span
                  className={`shrink-0 w-2 h-2 rounded-full ${{ ok: "bg-[#8ff0b8]", kosong: "bg-[#ffd166]", gagal: "bg-[#ffb4a8]" }[statusSumber(sumberUtama)]} ${segar || sumberBusy !== null ? "animate-pulse" : ""}`}
                />
                <span className="truncate max-w-[26rem]">
                  {segar || sumberBusy !== null
                    ? "Memperbarui dari Google Sheet..."
                    : statusSumber(sumberUtama) === "ok"
                      ? `Google Sheet · ${jamLalu(sumberUtama.terakhir_sync)}`
                      : statusSumber(sumberUtama) === "kosong"
                        ? `${sumberUtama.judul || "Sheet terbaru"}: BKM belum diisi · dicek ${jamLalu(sumberUtama.terakhir_sync)}`
                        : `Sinkron gagal: ${sumberUtama.hasil}`}
                </span>
                <RefreshCw size={13} className={sumberBusy !== null ? "animate-spin" : ""} />
              </button>
            )}
            {bolehUbah && (
              <>
                <input ref={fileRef} type="file" accept=".xlsx,.xlsm" multiple className="hidden" onChange={(e) => pilihFile(e.target.files)} />
                <button
                  className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-white text-[#17573a] font-medium hover:bg-white/90 disabled:opacity-60"
                  disabled={!!membaca || busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <FileUp size={15} /> Upload BKM
                </button>
              </>
            )}
            {ada && (
              <button
                onClick={cetakLayar}
                disabled={layarBusy}
                title="Cetak halaman ini persis seperti tampilannya di layar (tab yang sedang dibuka) - pilih 'Simpan sebagai PDF' di jendela cetak"
                className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-white/15 text-white border border-white/40 font-semibold hover:bg-white/25 disabled:opacity-60"
              >
                <Monitor size={15} /> {layarBusy ? "Menyiapkan..." : "Cetak Tampilan"}
              </button>
            )}
            {ada && (
              <button
                onClick={cetakGrafik}
                disabled={grafikBusy}
                title="Semua grafik dalam satu cetakan - pilih 'Simpan sebagai PDF' di jendela cetak"
                className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[#f5c542] text-[#1f3d12] font-semibold hover:bg-[#f8d25c] shadow disabled:opacity-60"
              >
                <BarChart3 size={15} /> {grafikBusy ? "Menyiapkan..." : "PDF Grafik"}
              </button>
            )}
            {ada && <ExportButtons total={perBulan.length} buildReport={buildReport} fileName={`tenaga-kerja-areal-${estate.toLowerCase()}-${kebun.toLowerCase()}`} />}
            <ActivityLogButton module="TK" estate={estate} />
          </div>
        </div>
        {ada && terakhir && (
          <div className="px-5 pb-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-white/70 mr-1">Bulan</span>
            {perBulan.map((b) => (
              <button
                key={b.bulan}
                onClick={() => setBulanPilih(b.bulan)}
                className={`text-sm px-3 py-1 rounded-full transition-colors ${
                  b.bulan === terakhir.bulan ? "bg-[#f5c542] text-[#1f3d12] font-semibold shadow" : "bg-white/10 text-white/85 hover:bg-white/20"
                }`}
              >
                {bulanPendek(b.bulan)}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-[var(--accent-red)]">{error}</p>}
      {membaca && <p className="text-sm text-[var(--text-secondary)]">{membaca} (file BKM besar, bisa sampai 1 menit)</p>}
      {pesan && <p className="text-sm text-[var(--accent-green)]">{pesan}</p>}
      {upErr && <p className="text-sm text-[var(--accent-red)]">{upErr}</p>}

      {siap.length > 0 && (
        <Panel title="Pratinjau upload BKM" note="Hanya sheet BKM, Data Karyawan dan Data Blok yang diambil (tanpa upah / KTP). Baris BKM bulan yang sama diganti.">
          <Tabel head={["File", "Afdeling", "Bulan", "Baris BKM", "Orang", "Hadir (HK)", "Data Karyawan", "Data Blok"]} kanan={[3, 4, 5, 6, 7]}>
            {siap.map((f) => (
              <tr key={f.nama} className="border-t border-[var(--border)]">
                <td className={td}>{f.nama}</td>
                <td className={td}>
                  {f.parse.afdeling || "-"}
                  {!cocok(f.parse.afdeling) && <span className="block text-[11px] text-[var(--accent-red)]">bukan BKM {kebun}: upload di menu {estate} {f.parse.afdeling || "yang sesuai"}</span>}
                </td>
                <td className={td}>{f.parse.bulan.map(bulanLabel).join(", ")}</td>
                <td className={tdR}>{n0(f.parse.bkm.length)}</td>
                <td className={tdR}>{n0(new Set(f.parse.bkm.map((b) => b.nik.toUpperCase())).size)}</td>
                <td className={tdR}>{n0(f.parse.bkm.filter((b) => b.absensi === "HADIR").length)}</td>
                <td className={tdR}>{f.parse.karyawan.length}</td>
                <td className={tdR}>
                  {f.parse.blok.length} blok · {n2(f.parse.blok.reduce((s, b) => s + (b.ha ?? 0), 0))} Ha
                </td>
              </tr>
            ))}
          </Tabel>
          <p className="text-xs text-[var(--text-muted)] mt-2">Data Karyawan dan Data Blok diambil dari file dengan bulan terbaru.</p>
          <div className="flex gap-2 mt-3">
            <button className={btnBiru} disabled={busy || siap.some((f) => !cocok(f.parse.afdeling))} onClick={simpanSemua}>
              {busy ? "Menyimpan..." : `Simpan ${siap.length} file`}
            </button>
            <button className={btnPutih} disabled={busy} onClick={() => setSiap([])}>
              Batal
            </button>
          </div>
        </Panel>
      )}

      {data && !ada && !blok.length && (
        <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border)] rounded-xl p-8 text-center">
          <Users className="mx-auto text-[var(--text-muted)]" size={32} />
          <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">Belum ada data BKM {estate} {kebun}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {bolehUbah ? `Hubungkan Google Sheet BKM di tab Sumber data, atau upload file BKM ${estate} ${kebun} per bulan.` : "Data diisi oleh akun yang punya hak Ubah Tenaga Kerja & Areal."}
          </p>
        </div>
      )}

      {ada && terakhir && (
        <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3 cetak-kolom-3">
          <Kpi
            label="Pekerja"
            sub={bulanLabel(terakhir.bulan)}
            icon={Users}
            value={n0(terakhir.orang)}
            satuan="orang"
            tone="biru"
            delta={sebelum ? { now: terakhir.orang, prev: sebelum.orang } : undefined}
            items={[[terakhir.orang_hadir, "hadir min. 1x"], [terakhir.baru, "baru"], ...(sebelum ? [[sebelum.berhenti, "berhenti"] as [number, string]] : [])]}
          />
          <Kpi
            label="Rata-rata hadir"
            sub="per hari kerja"
            icon={UserCheck}
            value={n2(Math.round(rataHadir(terakhir) * 10) / 10)}
            satuan="orang"
            tone="hijau"
            delta={sebelum ? { now: rataHadir(terakhir), prev: rataHadir(sebelum) } : undefined}
            items={[[n0(terakhir.hk), "HK"], [terakhir.hari, "hari kerja"]]}
          />
          <Kpi
            label="Kehadiran"
            sub="HK hadir / (hadir + absen)"
            icon={CalendarCheck}
            value={pct(terakhir.hk, terakhir.hk + terakhir.mangkir + terakhir.izin + terakhir.sakit)}
            tone="teal"
            delta={sebelum ? { now: kehadiran(terakhir), prev: kehadiran(sebelum), poin: true } : undefined}
            items={[[terakhir.mangkir, "mangkir"], [terakhir.izin, "izin"], [terakhir.sakit, "sakit"]]}
          />
          <Kpi
            label="Areal"
            sub="Data Blok"
            icon={LandPlot}
            tone="amber"
            value={blok.length ? n2(areal.ha) : "-"}
            satuan="Ha"
            items={[[blok.length, "blok"], [n0(areal.pokok), "pokok"], ...areal.perKebun.map(([k, h]) => [`${n2(h)} Ha`, k] as [string, string])]}
          />
          <Kpi
            label="Areal sudah pruning"
            sub={`s/d ${bulanLabel(terakhir.bulan)}`}
            icon={Scissors}
            value={n2(Math.round((akhirKum?.haPruning ?? 0) * 10) / 10)}
            satuan="Ha"
            tone="emerald"
            progress={persenPruning}
            items={[[pct(akhirKum?.haPruning ?? 0, areal.ha), "areal"], [blokPruningSampai, "blok"], [n0(akhirKum?.pokokKum), "pokok"]]}
          />
          <Kpi
            label="Slashing"
            sub={`kumulatif s/d ${bulanLabel(terakhir.bulan)}`}
            icon={Sprout}
            value={n2(Math.round((akhirKum?.luasKum ?? 0) * 10) / 10)}
            satuan="Ha"
            tone="oranye"
            items={[[`${n2(Math.round(terakhir.luas * 100) / 100)} Ha`, "bulan ini"], [tglLabel(awal), "mulai"], [orangSampai, "orang pernah bekerja"]]}
          />
        </div>
      )}

      {data && (ada || blok.length > 0 || bolehUbah) && (
        <div className="sticky top-0 z-20 -mx-1 px-1 py-1 bg-[var(--bg-main,#f3f5f8)]/90 backdrop-blur">
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-[var(--bg-card)] border border-[var(--border)] p-1 shadow-sm">
            {TABS.filter((t) => t.key !== "sumber" || bolehUbah || (data?.sumber.length ?? 0) > 0).map((t) => (
              <button
                key={t.key}
                onClick={() => (tahanTinggiHalaman(), setTab(t.key))}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-lg text-sm transition-colors ${
                  tab === t.key ? "bg-[var(--bg-sidebar)] text-white font-semibold shadow-sm" : "text-[var(--text-secondary)] hover:bg-[#eef3f0] hover:text-[var(--text-primary)]"
                }`}
              >
                <t.icon size={15} /> {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ---- Ringkasan ---- */}
      {tab === "ringkasan" && ada && (
        <div className="grid gap-3 xl:grid-cols-2 cetak-kolom-2">
          <Panel title="Pekerja per bulan" note="Orang yang ada di BKM dan rata-rata hadir per hari kerja">
            {grafikPekerja()}
          </Panel>
          <Panel title="Areal dikerjakan (kumulatif)" note={`Areal yang sudah pernah di-pruning dan total slashing sejak awal, dari ${n2(areal.ha)} Ha`}>
            {grafikAreal()}
          </Panel>
        </div>
      )}

      {/* ---- Kerja harian ---- */}
      {tab === "harian" && ada && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-[var(--text-secondary)]">Tampilkan</span>
            {(
              [
                ["bulan", bulanH ? bulanLabel(bulanH) : "Bulan dipilih"],
                ["semua", "Semua tanggal sejak awal"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setRentangHarian(k)}
                className={`text-sm px-3 py-1 rounded-full border transition-colors ${
                  rentangHarian === k ? "bg-[var(--primary)] border-[var(--primary)] text-white font-semibold" : "bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {l}
              </button>
            ))}
            {rentangHarian === "bulan" && <span className="text-xs text-[var(--text-muted)]">ganti bulan di atas</span>}
          </div>
          <Panel title={`Jumlah pekerja per hari menurut pekerjaan · ${judulRentang}`} note="Orang yang hadir di BKM per tanggal, dikelompokkan menurut pekerjaannya hari itu">
            {grafikHarianOrang()}
          </Panel>
          <div className="grid gap-3 lg:grid-cols-2 cetak-kolom-2">
            {metrikAda.map((m) => (
              <Panel key={m.key} title={`${m.label} per hari (${m.satuan})`} note={totalMetrik(m).teks}>
                {grafikMetrik(m)}
              </Panel>
            ))}
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Luas pruning per hari = pokok yang di-pruning dibagi pokok bloknya di Data Blok, dikali luas blok. Baris BKM tanpa blok (atau blok yang tidak ada di Data Blok) tidak menambah luas pruning.
          </p>
        </>
      )}

      {/* ---- Kehadiran ---- */}
      {tab === "kehadiran" && ada && (
        <>
          <Panel title={`Kehadiran harian ${bulanH ? bulanLabel(bulanH) : ""}`} note={puncak ? `Tertinggi ${puncak.hadir} orang hadir (${tglLabel(puncak.tanggal)}) · ganti bulan di atas` : undefined}>
            {grafikHari()}
          </Panel>
          <Panel title="Rekap per bulan">
            <Tabel
              head={["Bulan", "Orang di BKM", "Hadir min. 1x", "Baru", "Berhenti", "Hari kerja", "HK hadir", "Rata hadir/hari", "Kehadiran", "Mangkir", "Izin", "Sakit", "Pokok pruning", "Ha slashing", "Lembur (jam)", ...(bolehUbah ? [""] : [])]}
              kanan={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]}
            >
              {[...perBulan].reverse().map((b) => (
                <tr key={b.bulan} className={`border-t border-[var(--border)] ${b.bulan === terakhir?.bulan ? "bg-[#fff8e1]" : ""}`}>
                  <td className={`${td} whitespace-nowrap font-medium`}>{bulanLabel(b.bulan)}</td>
                  <td className={`${tdR} font-semibold`}>{b.orang}</td>
                  <td className={tdR}>{b.orang_hadir}</td>
                  <td className={`${tdR} text-[var(--accent-green)]`}>{b.baru || "-"}</td>
                  <td className={`${tdR} text-[var(--accent-red)]`}>{b.berhenti || "-"}</td>
                  <td className={tdR}>{b.hari}</td>
                  <td className={tdR}>{n0(b.hk)}</td>
                  <td className={tdR}>{b.hari ? n2(Math.round((b.hk / b.hari) * 10) / 10) : "-"}</td>
                  <td className={tdR}>{pct(b.hk, b.hk + b.mangkir + b.izin + b.sakit)}</td>
                  <td className={tdR}>{b.mangkir || "-"}</td>
                  <td className={tdR}>{b.izin || "-"}</td>
                  <td className={tdR}>{b.sakit || "-"}</td>
                  <td className={tdR}>{n0(b.pokok)}</td>
                  <td className={tdR}>{n2(Math.round(b.luas * 100) / 100)}</td>
                  <td className={tdR}>{n0(b.lembur)}</td>
                  {bolehUbah && (
                    <td className={`${td} text-right`}>
                      <button className="text-xs text-[var(--accent-red)] hover:underline" onClick={() => hapusBulan(afdeling, b.bulan)}>
                        Hapus BKM
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </Tabel>
            <p className="text-[11px] text-[var(--text-muted)] mt-2">
              Baru = NIK yang pertama kali ada di BKM bulan itu; berhenti = NIK yang tidak ada lagi di BKM bulan berikutnya. Kehadiran = HK hadir dibanding hadir + mangkir + izin + sakit.
            </p>
          </Panel>
          <Panel title="Orang per jabatan per bulan">
            <Tabel head={["Jabatan", ...perBulan.map((b) => bulanPendek(b.bulan))]} kanan={perBulan.map((_, i) => i + 1)}>
              {matriksJabatan.map(([nama, m]) => (
                <tr key={nama} className="border-t border-[var(--border)]">
                  <td className={td}>{nama}</td>
                  {perBulan.map((b) => (
                    <td key={b.bulan} className={tdR}>
                      {m.get(b.bulan) ?? "-"}
                    </td>
                  ))}
                </tr>
              ))}
            </Tabel>
          </Panel>
        </>
      )}

      {/* ---- Pekerjaan ---- */}
      {tab === "pekerjaan" && ada && (
        <>
          <Panel title="HK per pekerjaan" note="Hari kerja hadir per bulan, menurut pekerjaan di BKM">
            {grafikKerja()}
          </Panel>
          <Panel title="HK per pekerjaan per bulan">
            <Tabel head={["Pekerjaan", ...perBulan.map((b) => bulanPendek(b.bulan))]} kanan={perBulan.map((_, i) => i + 1)}>
              {matriksKerja.map(([nama, m]) => (
                <tr key={nama} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: KELOMPOK.find((k) => k.key === kelompokOf(nama))!.color }} />
                    {nama}
                  </td>
                  {perBulan.map((b) => (
                    <td key={b.bulan} className={tdR}>
                      {m.get(b.bulan) ?? "-"}
                    </td>
                  ))}
                </tr>
              ))}
            </Tabel>
          </Panel>
        </>
      )}

      {/* ---- Areal & Blok ---- */}
      {tab === "areal" && (
        <>
          {ada && (
            <div className="grid gap-3 xl:grid-cols-2 cetak-kolom-2">
              <Panel title="Pokok pruning per bulan" note={`Jumlah pokok yang di-pruning; total pokok di Data Blok ${n0(areal.pokok)}`}>
                {grafikPokok()}
              </Panel>
              <Panel title="Areal dikerjakan (kumulatif)" note={`Ha, dari ${n2(areal.ha)} Ha`}>
                {grafikAreal()}
              </Panel>
            </div>
          )}
          {(blok.length > 0 || perBlok.size > 0) && (
            <Panel title="Areal per blok" note={`${blok.length} blok di Data Blok · ${perBlok.size} blok pernah dikerjakan · progres pruning = pokok di-pruning / pokok blok`}>
              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mb-2">
                <input type="checkbox" checked={hanyaDikerjakan} onChange={(e) => setHanyaDikerjakan(e.target.checked)} /> Hanya blok yang pernah dikerjakan
              </label>
              <Tabel head={["Divisi", "Blok", "Kebun", "TT", "Ha", "Pokok", "SPH", "Pokok pruning", "Progres pruning", "Ha slashing", "HK", "Terakhir dikerjakan"]} kanan={[4, 5, 6, 7, 9, 10]}>
                {blokList.map((b) => {
                  const p = b.kerja?.pokok && b.pokok ? Math.min(1, b.kerja.pokok / b.pokok) : 0;
                  return (
                    <tr key={blokKey(b.afdeling, b.blok)} className="border-t border-[var(--border)]">
                      <td className={td}>{b.divisi || "-"}</td>
                      <td className={`${td} font-medium`}>
                        {b.blok}
                        {!blokMap.has(blokKey(b.afdeling, b.blok)) && <span className="block text-[11px] font-normal text-[var(--accent-amber)]">tidak ada di Data Blok</span>}
                      </td>
                      <td className={td}>{b.kebun || "-"}</td>
                      <td className={td}>{b.tahun_tanam ?? "-"}</td>
                      <td className={tdR}>{n2(b.ha)}</td>
                      <td className={tdR}>{n0(b.pokok)}</td>
                      <td className={tdR}>{n0(b.sph)}</td>
                      <td className={tdR}>{b.kerja?.pokok ? n0(b.kerja.pokok) : "-"}</td>
                      <td className={`${td} min-w-36`}>
                        {b.kerja?.pokok && b.pokok ? (
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[var(--border-soft)] overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${p * 100}%`, background: C.pruning }} />
                            </div>
                            <span className="text-xs tabular-nums text-[var(--text-secondary)] w-12 text-right">{pct(b.kerja.pokok, b.pokok)}</span>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">-</span>
                        )}
                      </td>
                      <td className={tdR}>{b.kerja?.luas ? n2(Math.round(b.kerja.luas * 100) / 100) : "-"}</td>
                      <td className={tdR}>{b.kerja ? b.kerja.hk_pruning + b.kerja.hk_rawat || "-" : "-"}</td>
                      <td className={`${td} whitespace-nowrap`}>{b.kerja ? tglLabel(b.kerja.akhir) : "-"}</td>
                    </tr>
                  );
                })}
              </Tabel>
            </Panel>
          )}
        </>
      )}

      {/* ---- Karyawan ---- */}
      {tab === "karyawan" && (data?.karyawan.length ?? 0) > 0 && (
        <Panel title="Karyawan" note={`${karyawan.length} dari ${data!.karyawan.length} orang (Data Karyawan dan yang ada di BKM)`}>
          <div className="relative mb-3 w-fit">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari NIK, nama, jabatan, divisi..." className={`${input} pl-8 w-72`} />
          </div>
          <Tabel head={["NIK", "Nama", "Jabatan", "Divisi", "L/P", "Status", "HK hadir", "Mangkir", "Pertama di BKM", "Terakhir di BKM"]} kanan={[6, 7]}>
            {karyawan.map((k) => (
              <tr key={k.nik} className="border-t border-[var(--border)] align-top">
                <td className={`${td} whitespace-nowrap`}>{k.nik}</td>
                <td className={td}>{k.nama}</td>
                <td className={td}>{k.jabatan || "-"}</td>
                <td className={td}>{k.divisi || "-"}</td>
                <td className={td}>{k.gender || "-"}</td>
                <td className={td}>
                  {k.status || "-"}
                  {!k.di_data && <span className="block text-[11px] text-[var(--accent-amber)]">tidak ada di Data Karyawan</span>}
                </td>
                <td className={tdR}>{k.hk || "-"}</td>
                <td className={tdR}>{k.mangkir || "-"}</td>
                <td className={`${td} whitespace-nowrap`}>{tglLabel(k.pertama)}</td>
                <td className={`${td} whitespace-nowrap`}>{tglLabel(k.terakhir)}</td>
              </tr>
            ))}
          </Tabel>
        </Panel>
      )}

      {/* ---- Sumber data ---- */}
      {tab === "sumber" && data && (
        <>
          <Panel
            title="Google Sheet BKM"
            note={`Diperbarui sendiri saat halaman dibuka (paling cepat tiap 30 menit), atau tekan Refresh. Sheet harus dibagikan "Siapa saja yang memiliki link - Viewer".${segar ? " Memeriksa Google Sheet..." : ""}`}
          >
            {data.sumber.length > 0 && (
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md mb-3">
                {data.sumber.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <span className={`w-2 h-2 rounded-full ${{ ok: "bg-[var(--accent-green)]", kosong: "bg-[#eda100]", gagal: "bg-[var(--accent-red)]" }[statusSumber(s)]}`} />
                    <div className="flex-1 min-w-60">
                      <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--accent-blue)] hover:underline">
                        {s.judul || "Google Sheet"}
                      </a>
                      {s.bulan && <span className="text-[var(--text-secondary)]"> · {s.bulan.split(", ").map(bulanLabel).join(", ")}</span>}
                      {s.terakhir_sync ? (
                        <div className="text-xs mt-0.5">
                          <span className="text-[var(--text-muted)]">
                            {{ ok: "Diperbarui", kosong: "Dicek", gagal: "Gagal" }[statusSumber(s)]}{" "}
                            {new Date(s.terakhir_sync).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                            {s.sync_oleh ? ` (${s.sync_oleh})` : ""}
                          </span>
                          <div
                            className={
                              statusSumber(s) === "ok"
                                ? "text-[var(--text-secondary)]"
                                : `mt-1 px-2 py-1 rounded-md font-medium ${statusSumber(s) === "kosong" ? "bg-[#fdf1e2] text-[#8a4a06]" : "bg-[#fdecea] text-[#b42318]"}`
                            }
                          >
                            {statusSumber(s) === "gagal" ? "Alasan: " : ""}
                            {s.hasil}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--text-muted)]">Belum pernah diperbarui</div>
                      )}
                    </div>
                    <button className={btnPutih} disabled={sumberBusy !== null} onClick={() => refreshSumber(s.id)}>
                      <RefreshCw size={14} className={sumberBusy === s.id ? "animate-spin" : ""} /> {sumberBusy === s.id ? "Memperbarui..." : "Refresh"}
                    </button>
                    {bolehUbah && (
                      <button className="text-xs text-[var(--accent-red)] hover:underline" onClick={() => lepasSumber(s.id, s.judul || s.url)}>
                        Lepas
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {bolehUbah && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={linkBaru}
                  onChange={(e) => setLinkBaru(e.target.value)}
                  placeholder={`Link Google Sheet BKM ${estate} ${kebun} (https://docs.google.com/spreadsheets/d/...)`}
                  className={`${input} flex-1 min-w-72`}
                />
                <button className={btnBiru} disabled={!linkBaru.trim() || sumberBusy !== null} onClick={hubungkan}>
                  {sumberBusy === "baru" ? "Membaca sheet..." : "Hubungkan"}
                </button>
              </div>
            )}
            {sumberErr && <p className="text-sm text-[var(--accent-red)] mt-2">{sumberErr}</p>}
          </Panel>
          {data.upload.length > 0 && (
            <Panel title="Riwayat upload file BKM">
              <Tabel head={["Waktu", "Bulan", "File", "Baris BKM", "Karyawan", "Blok", "Oleh"]} kanan={[3, 4, 5]}>
                {data.upload.map((u, i) => (
                  <tr key={i} className="border-t border-[var(--border)]">
                    <td className={`${td} whitespace-nowrap`}>{new Date(u.created_at).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className={td}>{u.bulan.split(", ").map(bulanLabel).join(", ")}</td>
                    <td className={td}>{u.nama_file}</td>
                    <td className={tdR}>{n0(u.n_bkm)}</td>
                    <td className={tdR}>{u.n_karyawan || "-"}</td>
                    <td className={tdR}>{u.n_blok || "-"}</td>
                    <td className={td}>{u.oleh || "-"}</td>
                  </tr>
                ))}
              </Tabel>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

// A headline figure in its own strong colour: label, big value, the change from the month before (▲ / ▼, percentage
// points for a rate), an optional progress bar (share of the area), and the details as chips with the number in bold.
const KPI_TONE = {
  biru: { main: "#1e5bb5", soft: "#e8f0fc" },
  hijau: { main: "#15803d", soft: "#e7f6ec" },
  teal: { main: "#0f766e", soft: "#e3f4f2" },
  amber: { main: "#b45309", soft: "#fdf1e2" },
  emerald: { main: "#047857", soft: "#e2f5ee" },
  oranye: { main: "#c2410c", soft: "#fdece4" },
};
function Kpi({
  label,
  sub,
  icon: Icon,
  tone,
  value,
  satuan,
  delta,
  progress,
  items = [],
}: {
  label: string;
  sub?: string;
  icon: typeof Users;
  tone: keyof typeof KPI_TONE;
  value: string;
  satuan?: string;
  delta?: { now: number; prev: number; poin?: boolean };
  progress?: number;
  items?: [string | number, string][];
}) {
  const t = KPI_TONE[tone];
  let chip: ReactNode = null;
  if (delta && delta.prev > 0) {
    const d = delta.poin ? (delta.now - delta.prev) * 100 : ((delta.now - delta.prev) / delta.prev) * 100;
    const naik = d >= 0;
    chip = (
      <span className={`inline-flex items-center gap-0.5 text-xs font-bold px-2 py-0.5 rounded-full text-white ${naik ? "bg-[#16a34a]" : "bg-[#dc2626]"}`} title="dibanding bulan sebelumnya">
        {naik ? "▲" : "▼"} {Math.abs(d).toLocaleString("id-ID", { maximumFractionDigits: 1 })}
        {delta.poin ? " poin" : "%"}
      </span>
    );
  }
  return (
    <div className="bg-[var(--bg-card)] rounded-xl shadow-sm overflow-hidden border border-[var(--border)]" style={{ borderLeft: `5px solid ${t.main}` }}>
      <div className="px-4 pt-3 pb-2 flex items-center gap-3" style={{ background: t.soft }}>
        <span className="shrink-0 w-10 h-10 rounded-lg flex items-center justify-center text-white shadow-sm" style={{ background: t.main }}>
          <Icon size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: t.main }}>
            {label}
          </div>
          {sub && <div className="text-[11px] text-[var(--text-secondary)] truncate">{sub}</div>}
        </div>
      </div>
      <div className="px-4 pt-2 pb-3">
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <span className="text-[32px] leading-tight font-extrabold tabular-nums" style={{ color: t.main }}>
            {value}
          </span>
          {satuan && <span className="text-sm font-semibold text-[var(--text-secondary)]">{satuan}</span>}
          {chip}
        </div>
        {progress !== undefined && (
          <div className="mt-1.5 h-2 rounded-full overflow-hidden" style={{ background: t.soft }}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%`, background: t.main }} />
          </div>
        )}
        {items.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {items.map(([v, l], i) => (
              <span key={i} className="inline-flex items-baseline gap-1 text-xs px-2 py-1 rounded-md" style={{ background: t.soft }}>
                <b className="tabular-nums text-[13px]" style={{ color: t.main }}>
                  {v}
                </b>
                <span className="text-[var(--text-primary)]">{l}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
