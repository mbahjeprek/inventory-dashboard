import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, FileUp, LandPlot, Scissors, Search, Sprout, UserCheck, Users } from "lucide-react";
import { api, ApiError, type TkBlok, type TkData, type TkSimpanHasil } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { can } from "../lib/access";
import { StatCard } from "../components/StatCard";
import { ExportButtons } from "../components/ExportButtons";
import { ActivityLogButton } from "../components/ActivityLogButton";
import { Panel, Tip } from "../components/KoperasiDashboard";
import { chartOf, type SectionReport } from "../lib/printTable";
import { readBkm, type TkBkmParse } from "../lib/tkBkmExcel";

// Tenaga Kerja & Areal of one estate of PT WJA / KNS (WJA Lubakan, WJA Tagul, KNS Malapiak, KNS Tagang - never mixed) since
// it began, from its BKM (Buku Kerja Mandor) uploaded per
// month: who was on the BKM and present each day / month, what they did (pruning, slashing, mandor ...), and the area -
// the afdeling's Data Blok (Ha, pokok, tahun tanam) and how much of it was worked (pokok pruned, Ha slashed).
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const bulanPendek = (p: string) => `${BULAN[Number(p.slice(5, 7)) - 1]} ${p.slice(2, 4)}`;
const bulanLabel = (p: string) => `${BULAN_PANJANG[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const tglLabel = (s: string | null | undefined) => (s ? `${Number(s.slice(8, 10))} ${BULAN[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : "-");
const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : Math.round(n).toLocaleString("id-ID"));
const n2 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : n.toLocaleString("id-ID", { maximumFractionDigits: 2 }));
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "-");
const lamaBulan = (dari: string, sampai: string) => (Number(sampai.slice(0, 4)) - Number(dari.slice(0, 4))) * 12 + Number(sampai.slice(5, 7)) - Number(dari.slice(5, 7)) + 1;
const errText = (e: unknown, def: string) => (e instanceof ApiError && e.message ? e.message : e instanceof Error && e.message ? e.message : def);

// The work of a day grouped for the charts.
const KELOMPOK = [
  { key: "Pruning", color: "#2f9e5b", match: (p: string) => p === "PRUNING" },
  { key: "Perawatan / slashing", color: "#86b84a", match: (p: string) => /SLASH|PERAWATAN|SEMPROT|SPRAY|PUPUK|BRUSH|DONGKEL|PIRINGAN/.test(p) },
  { key: "Panen", color: "#d98a1c", match: (p: string) => p === "PANEN" },
  { key: "Mandor", color: "#16448a", match: (p: string) => p === "MANDOR" },
  { key: "Umum & lainnya", color: "#8a9bb0", match: () => true },
];
const kelompokOf = (p: string) => KELOMPOK.find((k) => k.match(p))!.key;

const C = { orang: "#2a78d6", hadir: "#16448a", rata: "#d98a1c", mangkir: "#d64545", izin: "#e8b34a", sakit: "#9b6bd6", pokok: "#2f9e5b", luas: "#86b84a", persen: "#16448a" };
const GRID = "#e8edf3";
const TICK = { fontSize: 11, fill: "#5b6b7c" };
const input = "text-sm rounded-md border border-[var(--border)] px-2.5 py-1.5 bg-white";
const btn = "inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border";
const btnBiru = `${btn} bg-[var(--accent-blue)] border-[var(--accent-blue)] text-white hover:opacity-90 disabled:opacity-50`;
const btnPutih = `${btn} bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[#f1f5f9] disabled:opacity-50`;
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
  const sampaiBulan = perBulan.slice(0, iPilih + 1);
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

  const lastUpload = data?.upload[0];
  const bulanRef = useRef<HTMLDivElement>(null);
  const hariRef = useRef<HTMLDivElement>(null);
  const kerjaRef = useRef<HTMLDivElement>(null);
  const arealRef = useRef<HTMLDivElement>(null);
  const judulAfd = ` ${kebun}`;

  const buildReport = async (): Promise<SectionReport> => {
    const right = "right" as const;
    const bulanCols = perBulan.map((b) => ({ label: bulanPendek(b.bulan), align: right }));
    return {
      title: `Tenaga Kerja & Areal ${estate}${judulAfd}`,
      subtitle: [awal ? `Dari BKM sejak ${tglLabel(awal)} sampai ${tglLabel(perHari.at(-1)?.tanggal)}` : ""].filter(Boolean),
      landscape: true,
      sections: [
        {
          heading: "Pekerja per bulan",
          chart: chartOf(bulanRef.current, [
            { label: "Orang di BKM", color: C.orang },
            { label: "Hadir min. 1x", color: C.hadir },
            { label: "Rata-rata hadir / hari", color: C.rata },
          ]),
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
        {
          heading: "HK per pekerjaan",
          chart: chartOf(kerjaRef.current, KELOMPOK.map((k) => ({ label: k.key, color: k.color }))),
          columns: [{ label: "Pekerjaan" }, ...bulanCols],
          rows: matriksKerja.map(([nama, m]) => [nama, ...perBulan.map((b) => m.get(b.bulan) ?? "")]),
        },
        {
          heading: "Orang per jabatan",
          columns: [{ label: "Jabatan" }, ...bulanCols],
          rows: matriksJabatan.map(([nama, m]) => [nama, ...perBulan.map((b) => m.get(b.bulan) ?? "")]),
        },
        {
          heading: `Areal: ${n2(areal.ha)} Ha, ${blok.length} blok, ${n0(areal.pokok)} pokok`,
          chart: chartOf(arealRef.current, [
            { label: "Pokok pruning", color: C.pokok },
            { label: "Ha slashing", color: C.luas },
            { label: "Areal sudah pruning (Ha)", color: C.persen },
          ]),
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Tenaga Kerja & Areal {estate}
            {judulAfd}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Jumlah pekerja dan areal sejak awal berkegiatan, dari BKM harian
            {lastUpload && (
              <>
                {" "}
                · upload terakhir {lastUpload.bulan.split(", ").map(bulanLabel).join(", ")} ({lastUpload.oleh || "-"},{" "}
                {new Date(lastUpload.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })})
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bolehUbah && (
            <>
              <input ref={fileRef} type="file" accept=".xlsx,.xlsm" multiple className="hidden" onChange={(e) => pilihFile(e.target.files)} />
              <button className={btnBiru} disabled={!!membaca || busy} onClick={() => fileRef.current?.click()}>
                <FileUp size={15} /> Upload BKM
              </button>
            </>
          )}
          {ada && <ExportButtons total={perBulan.length} buildReport={buildReport} fileName={`tenaga-kerja-areal-${estate.toLowerCase()}-${kebun.toLowerCase()}`} />}
          <ActivityLogButton module="TK" estate={estate} />
        </div>
      </div>

      {error && <p className="text-sm text-[var(--accent-red)]">{error}</p>}

      {data && (bolehUbah || data.sumber.length > 0) && (
        <Panel
          title="Google Sheet BKM"
          note={`Data dari Google Sheet diperbarui sendiri saat halaman dibuka (paling cepat tiap 30 menit), atau tekan Refresh. Sheet harus dibagikan "Siapa saja yang memiliki link - Viewer".${segar ? " Memeriksa Google Sheet..." : ""}`}
        >
          {data.sumber.length > 0 && (
            <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md mb-3">
              {data.sumber.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                  <div className="flex-1 min-w-60">
                    <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--accent-blue)] hover:underline">
                      {s.judul || "Google Sheet"}
                    </a>
                    {s.bulan && <span className="text-[var(--text-secondary)]"> · {s.bulan.split(", ").map(bulanLabel).join(", ")}</span>}
                    <div className={`text-xs ${s.sync_ok === false ? "text-[var(--accent-red)]" : "text-[var(--text-muted)]"}`}>
                      {s.terakhir_sync
                        ? `${s.sync_ok === false ? "Gagal" : "Diperbarui"} ${new Date(s.terakhir_sync).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${s.sync_oleh ? ` (${s.sync_oleh})` : ""} - ${s.hasil}`
                        : "Belum pernah diperbarui"}
                    </div>
                  </div>
                  <button className={btnPutih} disabled={sumberBusy !== null} onClick={() => refreshSumber(s.id)}>
                    {sumberBusy === s.id ? "Memperbarui..." : "Refresh"}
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
      )}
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
        <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border)] rounded-lg p-6 text-center">
          <Users className="mx-auto text-[var(--text-muted)]" size={28} />
          <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">Belum ada data BKM {estate} {kebun}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {bolehUbah ? `Upload file BKM ${estate} ${kebun} per bulan (mis. BKM ${estate}-${kebun.toUpperCase()} NOVEMBER 2026.xlsx) dengan tombol di atas; beberapa file bisa sekaligus.` : "Data diisi oleh akun yang punya hak Ubah Tenaga Kerja & Areal."}
          </p>
        </div>
      )}

      {ada && terakhir && (
        <>
          <div className="flex flex-wrap items-center gap-2 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg px-3 py-2">
            <span className="text-sm font-medium text-[var(--text-primary)]">Tampilkan bulan</span>
            <div className="inline-flex flex-wrap rounded-md border border-[var(--border)] overflow-hidden text-sm bg-white">
              {perBulan.map((b) => (
                <button
                  key={b.bulan}
                  onClick={() => setBulanPilih(b.bulan)}
                  className={`px-3 py-1.5 ${b.bulan === terakhir.bulan ? "bg-[var(--accent-blue)] text-white" : "text-[var(--text-secondary)] hover:bg-[#f1f5f9]"}`}
                >
                  {bulanPendek(b.bulan)}
                </button>
              ))}
            </div>
            <span className="text-xs text-[var(--text-muted)]">
              Kartu dan kehadiran harian mengikuti bulan ini (areal &amp; HK dihitung sejak awal sampai akhir bulan ini); grafik dan rekap per bulan tetap menampilkan semua bulan.
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <StatCard
              label={`Pekerja ${bulanLabel(terakhir.bulan)}`}
              value={terakhir.orang}
              icon={Users}
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  Orang di BKM · hadir min. 1x {terakhir.orang_hadir} · baru {terakhir.baru}
                  {sebelum ? ` · tidak ada lagi sejak ${bulanLabel(sebelum.bulan)} ${sebelum.berhenti}` : ""}
                </span>
              }
            />
            <StatCard
              label={`Rata-rata hadir / hari ${bulanLabel(terakhir.bulan)}`}
              value={terakhir.hari ? n2(Math.round((terakhir.hk / terakhir.hari) * 10) / 10) : "-"}
              icon={UserCheck}
              tone="green"
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  {terakhir.hk} HK dalam {terakhir.hari} hari · kehadiran {pct(terakhir.hk, terakhir.hk + terakhir.mangkir + terakhir.izin + terakhir.sakit)} · mangkir {terakhir.mangkir}
                </span>
              }
            />
            <StatCard
              label="Mulai berkegiatan (BKM pertama)"
              value={tglLabel(awal)}
              icon={CalendarClock}
              tone="amber"
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  {lamaBulan(perBulan[0].bulan, terakhir.bulan)} bulan sampai {bulanLabel(terakhir.bulan)} · {orangSampai} orang pernah bekerja · {n0(sampaiBulan.reduce((s, b) => s + b.hk, 0))} HK
                </span>
              }
            />
            <StatCard
              label="Areal (Data Blok)"
              value={blok.length ? `${n2(areal.ha)} Ha` : "Belum ada"}
              icon={LandPlot}
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  {blok.length} blok · {n0(areal.pokok)} pokok
                  {areal.perKebun.map(([k, h]) => ` · ${k} ${n2(h)} Ha`).join("")}
                </span>
              }
            />
            <StatCard
              label={`Areal sudah pruning s/d ${bulanLabel(terakhir.bulan)}`}
              value={akhirKum ? `${n2(Math.round(akhirKum.haPruning * 100) / 100)} Ha` : "-"}
              icon={Scissors}
              tone="green"
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  {pct(akhirKum?.haPruning ?? 0, areal.ha)} areal · {n0(akhirKum?.pokokKum)} pokok ({pct(akhirKum?.pokokKum ?? 0, areal.pokok)}) · {blokPruningSampai} blok · {bulanLabel(terakhir.bulan)} {n0(terakhir.pokok)} pokok
                </span>
              }
            />
            <StatCard
              label={`Slashing / perawatan s/d ${bulanLabel(terakhir.bulan)}`}
              value={`${n2(Math.round((akhirKum?.luasKum ?? 0) * 100) / 100)} Ha`}
              icon={Sprout}
              tone="green"
              footer={<span className="text-xs text-[var(--text-secondary)]">Kumulatif sejak awal · bulan {bulanLabel(terakhir.bulan)} sendiri {n2(Math.round(terakhir.luas * 100) / 100)} Ha</span>}
            />
          </div>

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel title="Pekerja per bulan" note="Orang yang ada di BKM, yang hadir minimal sekali, dan rata-rata hadir per hari kerja">
              <div ref={bulanRef} className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={perBulan.map((b) => ({ ...b, rata: b.hari ? Math.round((b.hk / b.hari) * 10) / 10 : 0 }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} />
                    <YAxis allowDecimals={false} tick={TICK} width={36} />
                    <Tooltip
                      content={({ active, payload }) => {
                        const b = active && (payload?.[0]?.payload as (typeof perBulan)[number] & { rata: number });
                        if (!b) return null;
                        return (
                          <Tip
                            lines={[
                              <b key="b">{bulanLabel(b.bulan)}</b>,
                              <div key="o">Orang di BKM {b.orang} · hadir min. 1x {b.orang_hadir}</div>,
                              <div key="r">
                                Rata-rata hadir {n2(b.rata)} / hari ({b.hk} HK, {b.hari} hari)
                              </div>,
                              <div key="n">
                                Baru {b.baru} · berhenti {b.berhenti}
                              </div>,
                            ]}
                          />
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="orang" name="Orang di BKM" fill={C.orang} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="orang_hadir" name="Hadir min. 1x" fill={C.hadir} radius={[3, 3, 0, 0]} />
                    <Line dataKey="rata" name="Rata-rata hadir / hari" stroke={C.rata} strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <Panel title={`Kehadiran harian ${bulanH ? bulanLabel(bulanH) : ""}`} note={puncak ? `Tertinggi ${puncak.hadir} orang hadir (${tglLabel(puncak.tanggal)})` : undefined}>
              <div className="flex flex-wrap gap-1 mb-2">
                {perBulan.map((b) => (
                  <button
                    key={b.bulan}
                    onClick={() => setBulanPilih(b.bulan)}
                    className={`text-xs px-2 py-0.5 rounded border ${b.bulan === bulanH ? "bg-[var(--accent-blue)] border-[var(--accent-blue)] text-white" : "bg-white border-[var(--border)] text-[var(--text-secondary)]"}`}
                  >
                    {bulanPendek(b.bulan)}
                  </button>
                ))}
              </div>
              <div ref={hariRef} className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hariIni} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="tanggal" tickFormatter={(t: string) => String(Number(t.slice(8, 10)))} tick={TICK} interval={0} />
                    <YAxis allowDecimals={false} tick={TICK} width={32} />
                    <Tooltip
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
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="hadir" name="Hadir" stackId="a" fill={C.hadir} />
                    <Bar dataKey="mangkir" name="Mangkir" stackId="a" fill={C.mangkir} />
                    <Bar dataKey="izin" name="Izin" stackId="a" fill={C.izin} />
                    <Bar dataKey="sakit" name="Sakit" stackId="a" fill={C.sakit} radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <Panel title="HK per pekerjaan" note="Hari kerja hadir per bulan, menurut pekerjaan di BKM">
              <div ref={kerjaRef} className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={kerjaBulan} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} />
                    <YAxis allowDecimals={false} tick={TICK} width={40} />
                    <Tooltip formatter={(v) => `${n0(Number(v))} HK`} labelFormatter={(l) => bulanLabel(String(l))} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {KELOMPOK.map((k, i) => (
                      <Bar key={k.key} dataKey={k.key} stackId="k" fill={k.color} radius={i === KELOMPOK.length - 1 ? [3, 3, 0, 0] : undefined} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <Panel title="Areal dikerjakan" note={`Pokok pruning dan Ha slashing per bulan; garis = areal yang sudah pernah di-pruning (Ha, dari ${n2(areal.ha)} Ha)`}>
              <div ref={arealRef} className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={kumulatif} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} />
                    <YAxis yAxisId="p" tick={TICK} width={48} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
                    <YAxis yAxisId="h" orientation="right" tick={TICK} width={44} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
                    <Tooltip
                      content={({ active, payload }) => {
                        const k = active && (payload?.[0]?.payload as (typeof kumulatif)[number]);
                        if (!k) return null;
                        return (
                          <Tip
                            lines={[
                              <b key="b">{bulanLabel(k.bulan)}</b>,
                              <div key="p">Pruning {n0(k.pokok)} pokok (kumulatif {n0(k.pokokKum)})</div>,
                              <div key="l">
                                Slashing {n2(k.luas)} Ha (kumulatif {n2(k.luasKum)} Ha)
                              </div>,
                              <div key="a">
                                Areal sudah pruning {n2(k.haPruning)} Ha ({pct(k.haPruning, areal.ha)})
                              </div>,
                            ]}
                          />
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="p" dataKey="pokok" name="Pokok pruning" fill={C.pokok} radius={[3, 3, 0, 0]} />
                    <Line yAxisId="h" dataKey="luas" name="Ha slashing" stroke={C.luas} strokeWidth={2} dot={{ r: 3 }} />
                    <Line yAxisId="h" dataKey="haPruning" name="Areal sudah pruning (Ha)" stroke={C.persen} strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <Panel title="Rekap per bulan">
            <Tabel
              head={["Bulan", "Orang di BKM", "Hadir min. 1x", "Baru", "Berhenti", "Hari kerja", "HK hadir", "Rata hadir/hari", "Kehadiran", "Mangkir", "Izin", "Sakit", "Pokok pruning", "Ha slashing", "Lembur (jam)", ...(bolehUbah ? [""] : [])]}
              kanan={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]}
            >
              {[...perBulan].reverse().map((b) => (
                <tr key={b.bulan} className="border-t border-[var(--border)]">
                  <td className={`${td} whitespace-nowrap`}>{bulanLabel(b.bulan)}</td>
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

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel title="HK per pekerjaan per bulan">
              <Tabel head={["Pekerjaan", ...perBulan.map((b) => bulanPendek(b.bulan))]} kanan={perBulan.map((_, i) => i + 1)}>
                {matriksKerja.map(([nama, m]) => (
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
          </div>
        </>
      )}

      {(blok.length > 0 || perBlok.size > 0) && (
        <Panel title="Areal per blok" note={`${blok.length} blok di Data Blok · ${perBlok.size} blok pernah dikerjakan`}>
          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mb-2">
            <input type="checkbox" checked={hanyaDikerjakan} onChange={(e) => setHanyaDikerjakan(e.target.checked)} /> Hanya blok yang pernah dikerjakan
          </label>
          <Tabel
            head={["Divisi", "Blok", "Kebun", "TT", "Ha", "Pokok", "SPH", "Pokok pruning", "% pruning", "Ha slashing", "HK", "Terakhir dikerjakan"]}
            kanan={[4, 5, 6, 7, 8, 9, 10]}
          >
            {blokList.map((b) => (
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
                <td className={tdR}>{b.kerja?.pokok && b.pokok ? pct(b.kerja.pokok, b.pokok) : "-"}</td>
                <td className={tdR}>{b.kerja?.luas ? n2(Math.round(b.kerja.luas * 100) / 100) : "-"}</td>
                <td className={tdR}>{b.kerja ? b.kerja.hk_pruning + b.kerja.hk_rawat || "-" : "-"}</td>
                <td className={`${td} whitespace-nowrap`}>{b.kerja ? tglLabel(b.kerja.akhir) : "-"}</td>
              </tr>
            ))}
          </Tabel>
        </Panel>
      )}

      {(data?.karyawan.length ?? 0) > 0 && (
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
    </div>
  );
}
