import { useEffect, useMemo, useRef, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, FileUp, LandPlot, Search, UserMinus, UserPlus, Users } from "lucide-react";
import { api, ApiError, type TkData, type TkPekerja } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { can } from "../lib/access";
import { StatCard } from "../components/StatCard";
import { ExportButtons } from "../components/ExportButtons";
import { ActivityLogButton } from "../components/ActivityLogButton";
import { Panel, Tip } from "../components/KoperasiDashboard";
import { chartOf, type SectionReport } from "../lib/printTable";
import { readLaporanPersonalia, type TkUploadParse } from "../lib/tkExcel";

// Tenaga Kerja & Areal of KNS / WJA since the estate began: the workers come from the monthly Laporan Personalia
// (uploaded here; each person's TMK and, once missing from a newer laporan, the month they left), the area is
// typed per month. A month's headcount = joined on / before its last day and not left by then.
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const bulanPendek = (p: string) => `${BULAN[Number(p.slice(5, 7)) - 1]} ${p.slice(2, 4)}`;
const bulanLabel = (p: string) => `${BULAN_PANJANG[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const tgl = (s: string | null) => (s ? s.split("-").reverse().join("/") : "-");
const ha = (n: number | null | undefined) => (n === null || n === undefined ? "-" : n.toLocaleString("id-ID", { maximumFractionDigits: 2 }));
const nextBulan = (p: string) => {
  const y = Number(p.slice(0, 4));
  const m = Number(p.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
const akhirBulan = (p: string) => {
  const d = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0));
  return `${p}-${String(d.getUTCDate()).padStart(2, "0")}`;
};
const bulanIni = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }).slice(0, 7);
const mulaiKerja = (p: TkPekerja) => p.tmk ?? (p.periode_awal ? `${p.periode_awal}-01` : null);
const aktifPada = (p: TkPekerja, akhir: string) => {
  const m = mulaiKerja(p);
  return !!m && m <= akhir && (!p.tgl_keluar || p.tgl_keluar > akhir);
};
const lamaBulan = (dari: string, sampai: string) => (Number(sampai.slice(0, 4)) - Number(dari.slice(0, 4))) * 12 + Number(sampai.slice(5, 7)) - Number(dari.slice(5, 7)) + 1;

const STAFF = "#16448a";
const NON_STAFF = "#2a78d6";
const LC = "#d98a1c";
const TANAM = "#2f9e5b";
const GRID = "#e8edf3";
const TICK = { fontSize: 11, fill: "#5b6b7c" };
const input = "text-sm rounded-md border border-[var(--border)] px-2.5 py-1.5 bg-white";
const btn = "inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border";
const btnBiru = `${btn} bg-[var(--accent-blue)] border-[var(--accent-blue)] text-white hover:opacity-90 disabled:opacity-50`;
const btnPutih = `${btn} bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[#f1f5f9] disabled:opacity-50`;
const errText = (e: unknown, def: string) => (e instanceof ApiError && e.message ? e.message : e instanceof Error && e.message ? e.message : def);

type BarisBulan = {
  bulan: string;
  masuk: number;
  keluar: number;
  aktif: number;
  staff: number;
  nonStaff: number;
  pkwtt: number;
  pkwt: number;
  l: number;
  p: number;
  izin: number | null;
  lc: number | null;
  tanam: number | null;
  arealIsi: boolean;
};

function Hitung({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <Panel title={title}>
      {rows.length ? (
        <div className="space-y-1.5">
          {rows.map(([k, n]) => (
            <div key={k} className="text-xs">
              <div className="flex justify-between gap-2">
                <span className="truncate text-[var(--text-primary)]" title={k}>
                  {k}
                </span>
                <span className="tabular-nums text-[var(--text-secondary)] shrink-0">
                  {n} <span className="text-[var(--text-muted)]">({total ? Math.round((n / total) * 100) : 0}%)</span>
                </span>
              </div>
              <div className="h-1.5 rounded bg-[#eef2f7] mt-0.5">
                <div className="h-1.5 rounded bg-[var(--accent-blue)]" style={{ width: `${(n / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-[var(--text-muted)]">Belum ada data</p>
      )}
    </Panel>
  );
}

export function TenagaKerjaPage({ estate }: { estate: "KNS" | "WJA" }) {
  const { user } = useAuth();
  const bolehUbah = can(user, "tk.edit");
  const [data, setData] = useState<TkData | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [pesan, setPesan] = useState("");

  useEffect(() => {
    setError("");
    api
      .tk(estate)
      .then(setData)
      .catch((e) => setError(errText(e, "Data gagal dimuat, coba muat ulang")));
  }, [estate, reload]);
  const muatUlang = () => setReload((n) => n + 1);

  const pekerja = useMemo(() => data?.pekerja ?? [], [data]);
  const areal = useMemo(() => data?.areal ?? [], [data]);
  const sekarang = bulanIni();
  const akhirHariIni = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });

  // Every month from the first TMK (or the first areal month) to this month.
  const perBulan = useMemo<BarisBulan[]>(() => {
    const awal = [...pekerja.map((p) => mulaiKerja(p)?.slice(0, 7)), ...areal.map((a) => a.bulan)].filter((x): x is string => !!x).sort()[0];
    if (!awal) return [];
    const akhir = [sekarang, ...pekerja.map((p) => p.periode_akhir), ...areal.map((a) => a.bulan)].filter(Boolean).sort().at(-1)!;
    const out: BarisBulan[] = [];
    let last = { izin: null as number | null, lc: null as number | null, tanam: null as number | null };
    for (let b = awal; b <= akhir; b = nextBulan(b)) {
      const end = akhirBulan(b);
      const ada = pekerja.filter((p) => aktifPada(p, end));
      const a = areal.find((x) => x.bulan === b);
      // Area is cumulative: a month not typed keeps the last one typed.
      if (a) last = { izin: a.izin_ha ?? last.izin, lc: a.lc_ha ?? last.lc, tanam: a.tanam_ha ?? last.tanam };
      out.push({
        bulan: b,
        masuk: pekerja.filter((p) => mulaiKerja(p)?.slice(0, 7) === b).length,
        keluar: pekerja.filter((p) => p.tgl_keluar?.slice(0, 7) === b).length,
        aktif: ada.length,
        staff: ada.filter((p) => p.kategori === "STAFF").length,
        nonStaff: ada.filter((p) => p.kategori !== "STAFF").length,
        pkwtt: ada.filter((p) => p.perjanjian === "PKWTT").length,
        pkwt: ada.filter((p) => p.perjanjian === "PKWT").length,
        l: ada.filter((p) => p.gender === "L").length,
        p: ada.filter((p) => p.gender === "P").length,
        ...last,
        arealIsi: !!a,
      });
    }
    return out;
  }, [pekerja, areal, sekarang]);

  const aktif = useMemo(() => pekerja.filter((p) => aktifPada(p, akhirHariIni)), [pekerja, akhirHariIni]);
  const ini = perBulan.find((b) => b.bulan === sekarang) ?? perBulan.at(-1);
  const awalKegiatan = perBulan[0]?.bulan;
  const adaAreal = areal.length > 0;
  const kelompok = (f: (p: TkPekerja) => string, n = 15): [string, number][] => {
    const m = new Map<string, number>();
    for (const p of aktif) m.set(f(p) || "(kosong)", (m.get(f(p) || "(kosong)") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  };
  const lastUpload = data?.upload[0];

  // ---- Upload Laporan Personalia ----
  const fileRef = useRef<HTMLInputElement>(null);
  const [parse, setParse] = useState<(TkUploadParse & { file: string }) | null>(null);
  const [periodeUp, setPeriodeUp] = useState("");
  const [busy, setBusy] = useState(false);
  const [upErr, setUpErr] = useState("");
  const pilihFile = async (f: File | undefined) => {
    if (!f) return;
    setUpErr("");
    setPesan("");
    try {
      const r = await readLaporanPersonalia(f);
      setParse({ ...r, file: f.name });
      setPeriodeUp(r.periode || sekarang);
    } catch (e) {
      setParse(null);
      setUpErr(errText(e, "File tidak bisa dibaca"));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const simpanUpload = async () => {
    if (!parse || !periodeUp) return;
    setBusy(true);
    setUpErr("");
    try {
      const r = await api.tkImport(estate, { periode: periodeUp, nama_file: parse.file, rows: parse.rows });
      setParse(null);
      setPesan(
        `Laporan ${bulanLabel(periodeUp)} tersimpan: ${r.n} karyawan, ${r.baru} baru, ${r.keluar} ditandai keluar` +
          (r.terbaru ? "." : ". Ini laporan yang lebih lama dari yang sudah ada, jadi hanya menambah karyawan yang belum tercatat.")
      );
      muatUlang();
    } catch (e) {
      setUpErr(errText(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };

  // ---- Areal ----
  const kosongAreal = { bulan: sekarang, izin: "", lc: "", tanam: "", ket: "" };
  const [fa, setFa] = useState(kosongAreal);
  const [arealErr, setArealErr] = useState("");
  const angka = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const simpanAreal = async () => {
    setArealErr("");
    try {
      await api.tkAreal(estate, { bulan: fa.bulan, izin_ha: angka(fa.izin), lc_ha: angka(fa.lc), tanam_ha: angka(fa.tanam), keterangan: fa.ket });
      setFa(kosongAreal);
      muatUlang();
    } catch (e) {
      setArealErr(errText(e, "Gagal menyimpan areal"));
    }
  };
  const hapusAreal = async (bulan: string) => {
    if (!confirm(`Hapus data areal ${bulanLabel(bulan)}?`)) return;
    try {
      await api.tkArealHapus(estate, bulan);
      muatUlang();
    } catch (e) {
      setArealErr(errText(e, "Gagal menghapus"));
    }
  };

  // ---- Daftar pekerja ----
  const [cari, setCari] = useState("");
  const [filter, setFilter] = useState<"aktif" | "keluar" | "semua">("aktif");
  const [keluarEdit, setKeluarEdit] = useState<{ id: number; tgl: string; ket: string } | null>(null);
  const [listErr, setListErr] = useState("");
  const daftar = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return pekerja
      .filter((p) => (filter === "semua" ? true : filter === "aktif" ? aktifPada(p, akhirHariIni) : !!p.tgl_keluar && p.tgl_keluar <= akhirHariIni))
      .filter((p) => !q || [p.nik, p.nama, p.jabatan, p.lokasi, p.afdeling].some((x) => x.toLowerCase().includes(q)));
  }, [pekerja, cari, filter, akhirHariIni]);
  const simpanKeluar = async (id: number, tglKeluar: string, ket: string) => {
    setListErr("");
    try {
      await api.tkKeluar(estate, id, tglKeluar, ket);
      setKeluarEdit(null);
      muatUlang();
    } catch (e) {
      setListErr(errText(e, "Gagal menyimpan"));
    }
  };

  const chartRef = useRef<HTMLDivElement>(null);
  const buildReport = async (): Promise<SectionReport> => {
    const right = "right" as const;
    return {
      title: `Tenaga Kerja & Areal ${estate}`,
      subtitle: [awalKegiatan ? `Sejak ${bulanLabel(awalKegiatan)} sampai ${bulanLabel(perBulan.at(-1)!.bulan)}` : "", lastUpload ? `Laporan personalia terakhir: ${bulanLabel(lastUpload.periode)}` : ""].filter(Boolean),
      landscape: true,
      sections: [
        {
          heading: "Ringkasan",
          columns: [{ label: "Keterangan" }, { label: "Nilai", align: right }],
          rows: [
            ["Pekerja aktif", aktif.length],
            ["Staff", aktif.filter((p) => p.kategori === "STAFF").length],
            ["Non staff", aktif.filter((p) => p.kategori !== "STAFF").length],
            ["Laki-laki", aktif.filter((p) => p.gender === "L").length],
            ["Perempuan", aktif.filter((p) => p.gender === "P").length],
            ["Luas tanam (Ha)", ini?.tanam ?? "-"],
            ["Luas land clearing (Ha)", ini?.lc ?? "-"],
            ["Luas izin / HGU (Ha)", ini?.izin ?? "-"],
          ],
        },
        {
          heading: "Per bulan",
          chart: chartOf(chartRef.current, [
            { label: "Staff", color: STAFF },
            { label: "Non staff", color: NON_STAFF },
            ...(adaAreal ? [{ label: "Land clearing (Ha)", color: LC }, { label: "Tanam (Ha)", color: TANAM }] : []),
          ]),
          columns: [
            { label: "Bulan" },
            { label: "Masuk", align: right },
            { label: "Keluar", align: right },
            { label: "Pekerja", align: right },
            { label: "Staff", align: right },
            { label: "Non staff", align: right },
            { label: "PKWTT", align: right },
            { label: "PKWT", align: right },
            { label: "Izin/HGU (Ha)", align: right },
            { label: "LC (Ha)", align: right },
            { label: "Tanam (Ha)", align: right },
            { label: "Ha tanam / pekerja", align: right },
          ],
          rows: perBulan.map((b) => [
            bulanLabel(b.bulan),
            b.masuk,
            b.keluar,
            b.aktif,
            b.staff,
            b.nonStaff,
            b.pkwtt,
            b.pkwt,
            b.izin ?? "",
            b.lc ?? "",
            b.tanam ?? "",
            b.tanam && b.aktif ? Math.round((b.tanam / b.aktif) * 100) / 100 : "",
          ]),
        },
        {
          heading: "Pekerja aktif per jabatan",
          columns: [{ label: "Jabatan" }, { label: "Orang", align: right }],
          rows: kelompok((p) => p.jabatan, 100).map(([k, n]) => [k, n]),
        },
        {
          heading: "Daftar pekerja",
          columns: [{ label: "NIK" }, { label: "Nama" }, { label: "Jabatan" }, { label: "Status" }, { label: "Lokasi" }, { label: "L/P" }, { label: "TMK" }, { label: "Keluar" }],
          rows: pekerja.map((p) => [p.nik, p.nama, p.jabatan, [p.kategori, p.perjanjian].filter(Boolean).join(" "), [p.afdeling, p.lokasi].filter(Boolean).join(" / "), p.gender, tgl(p.tmk), p.tgl_keluar ? tgl(p.tgl_keluar) : ""]),
        },
      ],
    };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Tenaga Kerja & Areal {estate}</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Jumlah pekerja dan luas areal per bulan sejak awal berkegiatan
            {lastUpload && (
              <>
                {" "}
                · laporan personalia terakhir <b>{bulanLabel(lastUpload.periode)}</b> (diupload {lastUpload.oleh}, {new Date(lastUpload.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })})
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bolehUbah && (
            <>
              <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => pilihFile(e.target.files?.[0])} />
              <button className={btnBiru} onClick={() => fileRef.current?.click()}>
                <FileUp size={15} /> Upload Laporan Personalia
              </button>
            </>
          )}
          {pekerja.length + areal.length > 0 && <ExportButtons total={pekerja.length} buildReport={buildReport} fileName={`tenaga-kerja-areal-${estate.toLowerCase()}`} />}
          <ActivityLogButton module="TK" estate={estate} />
        </div>
      </div>

      {error && <p className="text-sm text-[var(--accent-red)]">{error}</p>}
      {pesan && <p className="text-sm text-[var(--accent-green)]">{pesan}</p>}
      {upErr && <p className="text-sm text-[var(--accent-red)]">{upErr}</p>}

      {parse && (
        <Panel title={`Pratinjau upload: ${parse.file}`} note={`Sheet "${parse.sheet}" · ${parse.rows.length} karyawan terbaca`}>
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-[var(--text-secondary)]">
                Periode laporan
                <input type="month" value={periodeUp} onChange={(e) => setPeriodeUp(e.target.value)} className={`${input} block mt-0.5`} />
              </label>
              <p className="text-xs text-[var(--text-muted)] max-w-xl">
                {parse.periode ? "Terbaca dari file; ubah bila salah." : "Periode tidak terbaca dari file: pilih bulannya."} Karyawan yang tercatat tapi tidak ada lagi di laporan periode terbaru ditandai keluar per
                awal bulan itu.
              </p>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
              <span>Staff: {parse.rows.filter((r) => r.kategori === "STAFF").length}</span>
              <span>Non staff: {parse.rows.filter((r) => r.kategori !== "STAFF").length}</span>
              <span>PKWTT: {parse.rows.filter((r) => r.perjanjian === "PKWTT").length}</span>
              <span>PKWT: {parse.rows.filter((r) => r.perjanjian === "PKWT").length}</span>
              <span>L: {parse.rows.filter((r) => r.gender === "L").length}</span>
              <span>P: {parse.rows.filter((r) => r.gender === "P").length}</span>
              {parse.tanpaTmk > 0 && <span className="text-[var(--accent-amber)] font-medium">{parse.tanpaTmk} tanpa TMK (dihitung mulai periode laporan)</span>}
            </div>
            <div className="overflow-x-auto border border-[var(--border)] rounded-md max-h-56">
              <table className="w-full text-xs">
                <thead className="bg-[#f6f8fb] text-[var(--text-secondary)] sticky top-0">
                  <tr>
                    {["NIK", "Nama", "Jabatan", "Status", "Lokasi", "L/P", "TMK"].map((h) => (
                      <th key={h} className="text-left font-medium px-2 py-1.5">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parse.rows.map((r) => (
                    <tr key={r.nik} className="border-t border-[var(--border)]">
                      <td className="px-2 py-1 whitespace-nowrap">{r.nik}</td>
                      <td className="px-2 py-1">{r.nama}</td>
                      <td className="px-2 py-1">{r.jabatan}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{[r.kategori, r.perjanjian].filter(Boolean).join(" ")}</td>
                      <td className="px-2 py-1">{[r.afdeling, r.lokasi].filter(Boolean).join(" / ")}</td>
                      <td className="px-2 py-1">{r.gender}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{tgl(r.tmk)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <button className={btnBiru} disabled={busy || !periodeUp} onClick={simpanUpload}>
                {busy ? "Menyimpan..." : `Simpan ${parse.rows.length} karyawan`}
              </button>
              <button className={btnPutih} disabled={busy} onClick={() => setParse(null)}>
                Batal
              </button>
            </div>
          </div>
        </Panel>
      )}

      {data && !pekerja.length && !areal.length && (
        <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border)] rounded-lg p-6 text-center">
          <Users className="mx-auto text-[var(--text-muted)]" size={28} />
          <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">Belum ada data tenaga kerja dan areal {estate}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {bolehUbah
              ? 'Upload Laporan Personalia bulanan (Excel dari HR, sheet "Data TK") dengan tombol di atas, lalu isi luas areal per bulan di bagian Areal.'
              : "Data diisi oleh akun yang punya hak Ubah Tenaga Kerja & Areal."}
          </p>
        </div>
      )}

      {perBulan.length > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Pekerja aktif"
              value={aktif.length}
              icon={Users}
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  Staff {aktif.filter((p) => p.kategori === "STAFF").length} · Non staff {aktif.filter((p) => p.kategori !== "STAFF").length} · L {aktif.filter((p) => p.gender === "L").length} · P{" "}
                  {aktif.filter((p) => p.gender === "P").length}
                </span>
              }
            />
            <StatCard
              label={`Masuk / keluar ${ini ? bulanLabel(ini.bulan) : ""}`}
              value={`${ini?.masuk ?? 0} / ${ini?.keluar ?? 0}`}
              icon={ini && ini.keluar > ini.masuk ? UserMinus : UserPlus}
              tone="green"
              footer={<span className="text-xs text-[var(--text-secondary)]">Total sejak awal: {pekerja.length} pernah bekerja, {pekerja.filter((p) => p.tgl_keluar).length} keluar</span>}
            />
            <StatCard
              label="Mulai berkegiatan"
              value={awalKegiatan ? bulanLabel(awalKegiatan) : "-"}
              icon={CalendarClock}
              tone="amber"
              footer={awalKegiatan && <span className="text-xs text-[var(--text-secondary)]">{lamaBulan(awalKegiatan, sekarang)} bulan sampai sekarang (TMK pertama)</span>}
            />
            <StatCard
              label="Luas tanam"
              value={ini?.tanam !== null && ini?.tanam !== undefined ? `${ha(ini.tanam)} Ha` : "Belum diisi"}
              icon={LandPlot}
              tone="green"
              footer={
                <span className="text-xs text-[var(--text-secondary)]">
                  {ini?.lc !== null && ini?.lc !== undefined ? `LC ${ha(ini.lc)} Ha · ` : ""}
                  {ini?.izin ? `Izin/HGU ${ha(ini.izin)} Ha · ` : ""}
                  {ini?.tanam && aktif.length ? `${ha(ini.tanam / aktif.length)} Ha/pekerja` : "isi di bagian Areal"}
                </span>
              }
            />
          </div>

          <Panel title="Pekerja dan areal per bulan" note={`Pekerja aktif di akhir tiap bulan${adaAreal ? "; areal kumulatif (bulan yang tidak diisi memakai angka bulan sebelumnya)" : ""}`}>
            <div ref={chartRef} className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={perBulan} margin={{ top: 8, right: adaAreal ? 8 : 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} />
                  <YAxis yAxisId="o" allowDecimals={false} tick={TICK} width={36} />
                  {adaAreal && <YAxis yAxisId="ha" orientation="right" tick={TICK} width={48} tickFormatter={(v: number) => `${v.toLocaleString("id-ID")}`} />}
                  <Tooltip
                    content={({ active, payload }) => {
                      const b = active && (payload?.[0]?.payload as BarisBulan | undefined);
                      if (!b) return null;
                      return (
                        <Tip
                          lines={[
                            <b key="b">{bulanLabel(b.bulan)}</b>,
                            <div key="a">
                              Pekerja {b.aktif} (staff {b.staff}, non staff {b.nonStaff})
                            </div>,
                            <div key="m">
                              Masuk {b.masuk} · keluar {b.keluar}
                            </div>,
                            ...(adaAreal
                              ? [
                                  <div key="h">
                                    Tanam {ha(b.tanam)} Ha · LC {ha(b.lc)} Ha{b.arealIsi ? "" : " (bulan sebelumnya)"}
                                  </div>,
                                ]
                              : []),
                          ]}
                        />
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar yAxisId="o" dataKey="staff" name="Staff" stackId="p" fill={STAFF} />
                  <Bar yAxisId="o" dataKey="nonStaff" name="Non staff" stackId="p" fill={NON_STAFF} radius={[3, 3, 0, 0]} />
                  {adaAreal && <Line yAxisId="ha" dataKey="lc" name="Land clearing (Ha)" stroke={LC} strokeWidth={2} dot={{ r: 2 }} connectNulls />}
                  {adaAreal && <Line yAxisId="ha" dataKey="tanam" name="Tanam (Ha)" stroke={TANAM} strokeWidth={2} dot={{ r: 2 }} connectNulls />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Rekap per bulan">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-[var(--text-secondary)] bg-[#f6f8fb]">
                  <tr>
                    {["Bulan", "Masuk", "Keluar", "Pekerja", "Staff", "Non staff", "PKWTT", "PKWT", "L", "P", "Izin/HGU (Ha)", "LC (Ha)", "Tanam (Ha)", "Ha tanam / pekerja"].map((h, i) => (
                      <th key={h} className={`px-2 py-1.5 font-medium whitespace-nowrap ${i ? "text-right" : "text-left"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...perBulan].reverse().map((b) => (
                    <tr key={b.bulan} className="border-t border-[var(--border)] tabular-nums">
                      <td className="px-2 py-1.5 whitespace-nowrap">{bulanLabel(b.bulan)}</td>
                      <td className="px-2 py-1.5 text-right text-[var(--accent-green)]">{b.masuk || "-"}</td>
                      <td className="px-2 py-1.5 text-right text-[var(--accent-red)]">{b.keluar || "-"}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{b.aktif}</td>
                      <td className="px-2 py-1.5 text-right">{b.staff}</td>
                      <td className="px-2 py-1.5 text-right">{b.nonStaff}</td>
                      <td className="px-2 py-1.5 text-right">{b.pkwtt}</td>
                      <td className="px-2 py-1.5 text-right">{b.pkwt}</td>
                      <td className="px-2 py-1.5 text-right">{b.l}</td>
                      <td className="px-2 py-1.5 text-right">{b.p}</td>
                      <td className={`px-2 py-1.5 text-right ${b.arealIsi ? "" : "text-[var(--text-muted)]"}`}>{ha(b.izin)}</td>
                      <td className={`px-2 py-1.5 text-right ${b.arealIsi ? "" : "text-[var(--text-muted)]"}`}>{ha(b.lc)}</td>
                      <td className={`px-2 py-1.5 text-right ${b.arealIsi ? "" : "text-[var(--text-muted)]"}`}>{ha(b.tanam)}</td>
                      <td className="px-2 py-1.5 text-right">{b.tanam && b.aktif ? ha(b.tanam / b.aktif) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {aktif.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Hitung title="Per jabatan" rows={kelompok((p) => p.jabatan)} total={aktif.length} />
              <Hitung title="Per lokasi kerja" rows={kelompok((p) => [p.afdeling, p.lokasi].filter(Boolean).join(" / "))} total={aktif.length} />
              <Hitung title="Per status" rows={kelompok((p) => [p.kategori, p.perjanjian].filter(Boolean).join(" "))} total={aktif.length} />
              <Hitung
                title="Pendidikan & asal"
                rows={[...kelompok((p) => p.pendidikan, 8), ...kelompok((p) => (p.asal === "LOKAL" ? "Asal: lokal" : p.asal === "LUAR" ? "Asal: luar daerah" : "Asal: (kosong)"), 3)]}
                total={aktif.length}
              />
            </div>
          )}
        </>
      )}

      {data && (bolehUbah || adaAreal) && (
        <Panel title="Areal" note="Luas di akhir bulan (Ha, kumulatif sejak awal). Bulan yang tidak diisi memakai angka bulan sebelumnya.">
          {bolehUbah && (
            <div className="flex flex-wrap items-end gap-2 mb-3">
              <label className="text-xs text-[var(--text-secondary)]">
                Bulan
                <input type="month" value={fa.bulan} onChange={(e) => setFa({ ...fa, bulan: e.target.value })} className={`${input} block mt-0.5`} />
              </label>
              {(
                [
                  ["izin", "Izin / HGU (Ha)"],
                  ["lc", "Land clearing (Ha)"],
                  ["tanam", "Tanam (Ha)"],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="text-xs text-[var(--text-secondary)]">
                  {l}
                  <input inputMode="decimal" value={fa[k]} onChange={(e) => setFa({ ...fa, [k]: e.target.value })} className={`${input} block mt-0.5 w-32 text-right`} placeholder="0" />
                </label>
              ))}
              <label className="text-xs text-[var(--text-secondary)] flex-1 min-w-40">
                Keterangan
                <input value={fa.ket} onChange={(e) => setFa({ ...fa, ket: e.target.value })} className={`${input} block mt-0.5 w-full`} placeholder="cth. sumber: laporan survey" />
              </label>
              <button className={btnBiru} onClick={simpanAreal}>
                Simpan
              </button>
            </div>
          )}
          {arealErr && <p className="text-sm text-[var(--accent-red)] mb-2">{arealErr}</p>}
          {adaAreal ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-[var(--text-secondary)] bg-[#f6f8fb]">
                  <tr>
                    <th className="text-left px-2 py-1.5 font-medium">Bulan</th>
                    <th className="text-right px-2 py-1.5 font-medium">Izin / HGU</th>
                    <th className="text-right px-2 py-1.5 font-medium">Land clearing</th>
                    <th className="text-right px-2 py-1.5 font-medium">Tanam</th>
                    <th className="text-left px-2 py-1.5 font-medium">Keterangan</th>
                    <th className="text-left px-2 py-1.5 font-medium">Diisi</th>
                    {bolehUbah && <th />}
                  </tr>
                </thead>
                <tbody>
                  {[...areal].reverse().map((a) => (
                    <tr key={a.bulan} className="border-t border-[var(--border)] tabular-nums">
                      <td className="px-2 py-1.5 whitespace-nowrap">{bulanLabel(a.bulan)}</td>
                      <td className="px-2 py-1.5 text-right">{ha(a.izin_ha)}</td>
                      <td className="px-2 py-1.5 text-right">{ha(a.lc_ha)}</td>
                      <td className="px-2 py-1.5 text-right">{ha(a.tanam_ha)}</td>
                      <td className="px-2 py-1.5 text-[var(--text-secondary)]">{a.keterangan}</td>
                      <td className="px-2 py-1.5 text-xs text-[var(--text-muted)] whitespace-nowrap">{a.oleh}</td>
                      {bolehUbah && (
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          <button
                            className="text-xs text-[var(--accent-blue)] hover:underline mr-3"
                            onClick={() => setFa({ bulan: a.bulan, izin: a.izin_ha?.toString() ?? "", lc: a.lc_ha?.toString() ?? "", tanam: a.tanam_ha?.toString() ?? "", ket: a.keterangan })}
                          >
                            Ubah
                          </button>
                          <button className="text-xs text-[var(--accent-red)] hover:underline" onClick={() => hapusAreal(a.bulan)}>
                            Hapus
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Belum ada data areal.</p>
          )}
        </Panel>
      )}

      {pekerja.length > 0 && (
        <Panel title="Daftar pekerja" note={`${daftar.length} dari ${pekerja.length} orang`}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari NIK, nama, jabatan, lokasi..." className={`${input} pl-8 w-72`} />
            </div>
            <div className="inline-flex rounded-md border border-[var(--border)] overflow-hidden text-sm bg-white">
              {(
                [
                  ["aktif", "Aktif"],
                  ["keluar", "Keluar"],
                  ["semua", "Semua"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 ${filter === k ? "bg-[var(--accent-blue)] text-white" : "text-[var(--text-secondary)] hover:bg-[#f1f5f9]"}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {listErr && <p className="text-sm text-[var(--accent-red)] mb-2">{listErr}</p>}
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-sm">
              <thead className="text-xs text-[var(--text-secondary)] bg-[#f6f8fb] sticky top-0">
                <tr>
                  {["NIK", "Nama", "Jabatan", "Status", "Lokasi", "L/P", "TMK", "Keluar", ...(bolehUbah ? [""] : [])].map((h, i) => (
                    <th key={i} className="text-left px-2 py-1.5 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {daftar.map((p) => (
                  <tr key={p.id} className="border-t border-[var(--border)] align-top">
                    <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{p.nik}</td>
                    <td className="px-2 py-1.5">{p.nama}</td>
                    <td className="px-2 py-1.5">{p.jabatan}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{[p.kategori, p.perjanjian].filter(Boolean).join(" ")}</td>
                    <td className="px-2 py-1.5">{[p.afdeling, p.lokasi].filter(Boolean).join(" / ")}</td>
                    <td className="px-2 py-1.5">{p.gender}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{tgl(p.tmk)}</td>
                    <td className="px-2 py-1.5">
                      {keluarEdit?.id === p.id ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input type="date" value={keluarEdit.tgl} onChange={(e) => setKeluarEdit({ ...keluarEdit, tgl: e.target.value })} className={input} />
                          <input value={keluarEdit.ket} onChange={(e) => setKeluarEdit({ ...keluarEdit, ket: e.target.value })} placeholder="Alasan (cth. resign)" className={`${input} w-40`} />
                          <button className={btnBiru} disabled={!keluarEdit.tgl} onClick={() => simpanKeluar(p.id, keluarEdit.tgl, keluarEdit.ket)}>
                            Simpan
                          </button>
                          <button className={btnPutih} onClick={() => setKeluarEdit(null)}>
                            Batal
                          </button>
                        </div>
                      ) : p.tgl_keluar ? (
                        <span className="text-[var(--accent-red)] whitespace-nowrap" title={p.keluar_ket}>
                          {tgl(p.tgl_keluar)}
                          {p.keluar_ket && <span className="block text-[11px] text-[var(--text-muted)] whitespace-normal">{p.keluar_ket}</span>}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">-</span>
                      )}
                    </td>
                    {bolehUbah && (
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        {keluarEdit?.id !== p.id &&
                          (p.tgl_keluar ? (
                            <>
                              <button className="text-xs text-[var(--accent-blue)] hover:underline mr-3" onClick={() => setKeluarEdit({ id: p.id, tgl: p.tgl_keluar!, ket: p.keluar_ket })}>
                                Ubah
                              </button>
                              <button className="text-xs text-[var(--accent-green)] hover:underline" onClick={() => simpanKeluar(p.id, "", "")}>
                                Aktif lagi
                              </button>
                            </>
                          ) : (
                            <button className="text-xs text-[var(--accent-red)] hover:underline" onClick={() => setKeluarEdit({ id: p.id, tgl: akhirHariIni, ket: "" })}>
                              Tandai keluar
                            </button>
                          ))}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
