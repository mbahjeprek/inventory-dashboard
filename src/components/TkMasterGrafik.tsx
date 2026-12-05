import { useEffect, useMemo, useRef, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CalendarCheck, LandPlot, Map as MapIcon, Scissors, Sprout, UserCheck, Users } from "lucide-react";
import { api, type TkData } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { pageAllowed, TK_KEBUN } from "../lib/access";
import { Panel, Tip } from "./KoperasiDashboard";
import { StatCard } from "./StatCard";
import { labelNilai } from "./TkLabel";
import { cetakTampilan } from "../lib/cetakTampilan";
import { bulanLabel, bulanPendek, C, GRID, KELOMPOK, kelompokOf, mulaiData, n0, n2, pct, tanpaNol, TICK, tglLabel, WARNA_KEBUN } from "../lib/tkGrafik";

// The Dashboard's master charts of Tenaga Kerja & Areal: every estate the account may open (WJA Lubakan, WJA Tagul,
// KNS Malapiak, KNS Tagang) together or one of them, every month since the start or one month, all charts on one
// page, and printed to PDF in one go. The figures are added up from each estate's own data (GET /api/tk/:estate).
type Kebun = (typeof TK_KEBUN)[number] & { key: string; warna: string };

const SEMUA = "";
const legend = <Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />;
const dot = (color: string, banyak: number) => (banyak <= 31 ? { r: 3, fill: color, stroke: "#fff", strokeWidth: 1.5 } : false);

// Area pruned / slashed so far, per month, of one estate (as on its own page: a blok counts its Ha x the share of its
// pokok pruned, at most all of it).
function kumulatifOf(d: TkData, bulanList: string[]) {
  const blokMap = new Map(d.blok.map((b) => [`${b.afdeling}|${b.blok.toUpperCase()}`, b]));
  const sudah = new Map<string, number>();
  let luasKum = 0;
  let pokokKum = 0;
  return bulanList.map((bln) => {
    for (const r of d.perBlokBulan.filter((x) => x.bulan === bln)) {
      const k = `${r.afdeling}|${r.blok.toUpperCase()}`;
      sudah.set(k, (sudah.get(k) ?? 0) + r.pokok);
      luasKum += r.luas;
      pokokKum += r.pokok;
    }
    let haPruning = 0;
    for (const [k, p] of sudah) {
      const b = blokMap.get(k);
      if (b?.ha && b.pokok) haPruning += b.ha * Math.min(1, p / b.pokok);
    }
    return { bulan: bln, haPruning, luasKum, pokokKum };
  });
}

export function TkMasterGrafik() {
  const { user } = useAuth();
  const kebuns: Kebun[] = TK_KEBUN.map((k, i) => ({ ...k, key: `${k.pt} ${k.kebun}`, warna: WARNA_KEBUN[i] })).filter((k) => pageAllowed(user, k.path));
  const [data, setData] = useState<Record<string, TkData | null>>({});
  useEffect(() => {
    for (const k of kebuns)
      api
        .tk(k.pt, k.kebun)
        .then((d) => setData((c) => ({ ...c, [k.key]: d })))
        .catch(() => setData((c) => ({ ...c, [k.key]: null })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  const memuat = kebuns.some((k) => !(k.key in data));

  const [pilihKebun, setPilihKebun] = useState(SEMUA);
  const [pilihBulan, setPilihBulan] = useState(SEMUA);
  const dipilih = kebuns.filter((k) => (pilihKebun === SEMUA || k.key === pilihKebun) && (data[k.key]?.perBulan.length ?? 0) > 0);
  const sets = dipilih.map((k) => ({ k, d: data[k.key]! }));
  const semuaBulan = useMemo(() => [...new Set(sets.flatMap(({ d }) => d.perBulan.map((b) => b.bulan)))].sort(), [sets]);
  const bulan = semuaBulan.includes(pilihBulan) ? pilihBulan : SEMUA;
  // Monthly charts run from the start to the picked month; daily ones show that month (or every day).
  const bulanSampai = bulan ? semuaBulan.filter((b) => b <= bulan) : semuaBulan;
  const diRentang = (t: string) => !bulan || t.startsWith(bulan);
  const banyakKebun = sets.length > 1;

  // ---- Per month, the estates added up ----
  const perBulan = bulanSampai.map((bln) => {
    const xs = sets.map(({ d }) => d.perBulan.find((b) => b.bulan === bln)).filter(Boolean) as TkData["perBulan"];
    const sum = (f: (b: TkData["perBulan"][number]) => number) => xs.reduce((a, b) => a + f(b), 0);
    // Rata-rata hadir per hari: each estate's own (HK / its days), added up.
    const rata = xs.reduce((a, b) => a + (b.hari ? b.hk / b.hari : 0), 0);
    return { bulan: bln, orang: sum((b) => b.orang), hk: sum((b) => b.hk), mangkir: sum((b) => b.mangkir), izin: sum((b) => b.izin), sakit: sum((b) => b.sakit), rata: Math.round(rata * 10) / 10 };
  });
  const kerjaBulan0 = bulanSampai.map((bln) => {
    const row: Record<string, number | string> = { bulan: bln, ...Object.fromEntries(KELOMPOK.map((k) => [k.key, 0])) };
    for (const { d } of sets) for (const r of d.perBulanKerja.filter((x) => x.bulan === bln)) row[kelompokOf(r.pekerjaan)] = (row[kelompokOf(r.pekerjaan)] as number) + r.hk;
    return row;
  });
  const kerjaAda = KELOMPOK.filter((g) => kerjaBulan0.some((r) => Number(r[g.key]) > 0));
  const kerjaBulan = mulaiData(kerjaBulan0, kerjaAda.map((g) => g.key));
  const arealHa = sets.reduce((a, { d }) => a + d.blok.reduce((s, b) => s + (b.ha ?? 0), 0), 0);
  const kumulatif = useMemo(() => {
    const per = sets.map(({ d }) => kumulatifOf(d, semuaBulan));
    return semuaBulan
      .map((bln, i) => ({
        bulan: bln,
        haPruning: Math.round(per.reduce((a, x) => a + x[i].haPruning, 0) * 100) / 100,
        luasKum: Math.round(per.reduce((a, x) => a + x[i].luasKum, 0) * 100) / 100,
      }))
      .filter((k) => bulanSampai.includes(k.bulan));
  }, [sets, semuaBulan, bulanSampai]);

  // ---- Per day, the estates added up ----
  const semuaHarian = useMemo(() => {
    const m = new Map<string, Record<string, number>>();
    const tambah = (t: string, k: string, v: number) => {
      const x = m.get(t) ?? {};
      x[k] = (x[k] ?? 0) + v;
      m.set(t, x);
    };
    for (const { k, d } of sets) {
      for (const h of d.perHari) {
        tambah(h.tanggal, "hadir", h.hadir);
        tambah(h.tanggal, `e:${k.key}`, h.hadir);
        tambah(h.tanggal, "pokok", h.pokok);
        tambah(h.tanggal, "haPruning", h.ha_pruning ?? 0);
        tambah(h.tanggal, "luas", h.luas);
        tambah(h.tanggal, "janjang", h.janjang);
      }
      for (const r of d.perHariKerja) tambah(r.tanggal, kelompokOf(r.pekerjaan), r.orang);
    }
    return [...m.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tanggal, x]) => ({
        tanggal,
        ...Object.fromEntries([...KELOMPOK.map((g) => [g.key, x[g.key] ?? 0]), ...kebuns.map((k) => [`e:${k.key}`, x[`e:${k.key}`] ?? 0])]),
        hadir: x.hadir ?? 0,
        pokok: x.pokok ?? 0,
        haPruning: Math.round((x.haPruning ?? 0) * 100) / 100,
        luas: Math.round((x.luas ?? 0) * 100) / 100,
        janjang: x.janjang ?? 0,
      })) as ({ tanggal: string; hadir: number; pokok: number; haPruning: number; luas: number; janjang: number } & Record<string, number | string>)[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets]);
  const harian = semuaHarian.filter((h) => diRentang(h.tanggal));
  const kelompokAda = KELOMPOK.filter((g) => harian.some((h) => Number(h[g.key]) > 0));
  // The charts: days somebody worked (a Sunday / holiday is no point), each chart from its first day / month with data.
  const hariKerja = harian.filter((h) => h.hadir > 0);
  const tanpaNolSemua = <T extends object>(rows: T[], keys: string[]) => keys.reduce((r, k) => tanpaNol(r, k), rows);
  const dataKebun = tanpaNolSemua(mulaiData(hariKerja, kebuns.map((k) => `e:${k.key}`)), kebuns.map((k) => `e:${k.key}`));
  const dataOrang = tanpaNolSemua(mulaiData(hariKerja, kelompokAda.map((g) => g.key)), kelompokAda.map((g) => g.key));
  const dataMetrik = (key: string) => tanpaNol(mulaiData(hariKerja, [key]), key);
  const METRIK = [
    { key: "pokok", label: "Jumlah pokok pruning", satuan: "pokok", color: KELOMPOK[0].color, dec: 0 },
    { key: "haPruning", label: "Luas pruning", satuan: "Ha", color: KELOMPOK[0].color, dec: 2 },
    { key: "luas", label: "Luas slashing / perawatan", satuan: "Ha", color: KELOMPOK[1].color, dec: 2 },
    { key: "janjang", label: "Panen", satuan: "janjang", color: KELOMPOK[2].color, dec: 0 },
  ] as const;
  const metrikAda = METRIK.filter((m) => m.key !== "janjang" || harian.some((h) => h.janjang > 0));
  const totalMetrik = (m: (typeof METRIK)[number]) => {
    const tot = harian.reduce((a, h) => a + Number(h[m.key] ?? 0), 0);
    const hari = harian.filter((h) => Number(h[m.key]) > 0).length;
    const f = (x: number) => x.toLocaleString("id-ID", { maximumFractionDigits: m.dec });
    return { tot, teks: `Total ${f(tot)} ${m.satuan}${hari ? ` · rata-rata ${f(tot / hari)} / hari kerja (${hari} hari)` : ""}` };
  };
  const tglSumbu = (t: string) => (bulan ? String(Number(t.slice(8, 10))) : `${Number(t.slice(8, 10))}/${Number(t.slice(5, 7))}`);

  // ---- Harian, mingguan, bulanan: the days of the range, their weeks (Monday to Sunday), and the months up to it ----
  type Periode = { periode: string; sampai: string } & Record<string, number | string>;
  const JUMLAH = ["hadir", "pokok", "haPruning", "luas", "janjang", ...KELOMPOK.map((g) => g.key)];
  const senin = (t: string) => {
    const d = new Date(`${t}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  const kelompokkan = (rows: typeof harian, kunci: (t: string) => string): Periode[] => {
    const m = new Map<string, Periode>();
    for (const h of rows) {
      const k = kunci(h.tanggal);
      const x = m.get(k) ?? ({ periode: k, sampai: h.tanggal, ...Object.fromEntries(JUMLAH.map((j) => [j, 0])) } as Periode);
      for (const j of JUMLAH) x[j] = Number(x[j]) + Number(h[j] ?? 0);
      x.sampai = h.tanggal > x.sampai ? h.tanggal : x.sampai;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => a.periode.localeCompare(b.periode));
  };
  const periodeHarian = hariKerja.map((h) => ({ ...h, periode: h.tanggal, sampai: h.tanggal })) as unknown as Periode[];
  const periodeMingguan = kelompokkan(hariKerja, senin);
  const periodeBulanan = kelompokkan(
    semuaHarian.filter((h) => h.hadir > 0 && bulanSampai.includes(h.tanggal.slice(0, 7))),
    (t) => t.slice(0, 7)
  );
  const fmtTgl = (t: string) => `${Number(t.slice(8, 10))}/${Number(t.slice(5, 7))}`;
  const BARIS = [
    { judul: "Bulanan", data: periodeBulanan, sumbu: bulanPendek, tip: (p: Periode) => bulanLabel(p.periode), orang: "HK per bulan", ket: bulan ? `dari awal sampai ${bulanLabel(bulan)}` : "sejak awal" },
    {
      judul: "Mingguan",
      data: periodeMingguan,
      sumbu: fmtTgl,
      tip: (p: Periode) => `Minggu ${tglLabel(p.periode)} - ${tglLabel(p.sampai)}`,
      orang: "HK per minggu",
      ket: `per minggu (Senin-Minggu)${bulan ? ` di ${bulanLabel(bulan)}` : " sejak awal"}`,
    },
    { judul: "Harian", data: periodeHarian, sumbu: fmtTgl, tip: (p: Periode) => tglLabel(p.periode), orang: "Pekerja per hari (orang)", ket: bulan ? `tanggal di ${bulanLabel(bulan)}` : "setiap hari kerja sejak awal" },
  ];
  const HASIL = [
    { key: "pokok", label: "Pokok pruning", satuan: "pokok", color: KELOMPOK[0].color, dec: 0 },
    { key: "haPruning", label: "Luas pruning", satuan: "Ha", color: C.pruning, dec: 2 },
    { key: "luas", label: "Luas slashing / perawatan", satuan: "Ha", color: KELOMPOK[1].color, dec: 2 },
  ];
  const mini = (judul: string, rows: Periode[], sumbu: (v: string) => string, tip: (p: Periode) => string, seri: { key: string; label: string; color: string }[], satuan: string, dec: number) => {
    const keys = seri.map((x) => x.key);
    const data = tanpaNolSemua(mulaiData(rows, keys), keys);
    const f = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: dec });
    return (
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--text-primary)] mb-1">{judul}</div>
        {seri.length > 1 && (
          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mb-1">
            {seri.map((x) => (
              <span key={x.key} className="inline-flex items-center gap-1 text-[10px] text-[var(--text-secondary)]">
                <span className="w-2.5 h-[3px] rounded" style={{ background: x.color }} />
                {x.label}
              </span>
            ))}
          </div>
        )}
        <div className="h-36">
          {data.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 16, right: 10, left: -14, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="periode" tickFormatter={sumbu} tick={{ ...TICK, fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={6} />
                <YAxis tick={{ ...TICK, fontSize: 10 }} width={44} axisLine={false} tickLine={false} tickFormatter={(v: number) => f(v)} />
                <Tooltip
                  content={({ active, payload }) => {
                    const p = active && (payload?.[0]?.payload as Periode);
                    if (!p) return null;
                    return (
                      <Tip
                        lines={[
                          <b key="t">{tip(p)}</b>,
                          ...seri
                            .filter((x) => p[x.key] !== null)
                            .map((x) => (
                              <div key={x.key}>
                                {x.label}: <b>{f(Number(p[x.key]))}</b> {satuan}
                              </div>
                            )),
                        ]}
                      />
                    );
                  }}
                />
                {seri.map((x) => (
                  <Line key={x.key} label={labelNilai(data, x.key, dec)} isAnimationActive={false} type="linear" dataKey={x.key} name={x.label} stroke={x.color} strokeWidth={2} connectNulls dot={data.length <= 31 ? { r: 2.5, fill: x.color, stroke: "#fff", strokeWidth: 1 } : false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">Belum ada data</div>
          )}
        </div>
      </div>
    );
  };

  // ---- Headline figures of the range ----
  const blnAkhir = perBulan.at(-1);
  const hkRentang = bulan ? (blnAkhir?.hk ?? 0) : perBulan.reduce((a, b) => a + b.hk, 0);
  const kumAkhir = kumulatif.at(-1);
  // "PT WJA Estate Lubakan"; several: "PT WJA Estate Lubakan & Tagul · PT KNS Estate Tagang".
  const judulPt = [...new Set(dipilih.map((k) => k.pt))]
    .map((pt) => `PT ${pt} Estate ${dipilih.filter((k) => k.pt === pt).map((k) => k.kebun).join(" & ")}`)
    .join(" · ");
  const judulRentang = bulan ? bulanLabel(bulan) : semuaBulan.length ? `${bulanLabel(semuaBulan[0])} - ${bulanLabel(semuaBulan.at(-1)!)} (sejak awal)` : "";

  const ref = useRef<Record<string, HTMLDivElement | null>>({});
  const slot = (k: string) => (el: HTMLDivElement | null) => {
    ref.current[k] = el;
  };
  const halaman = useRef<HTMLDivElement>(null);
  const [cetakBusy, setCetakBusy] = useState(false);
  const cetakLayar = async () => {
    setCetakBusy(true);
    try {
      await cetakTampilan(halaman.current);
    } finally {
      setCetakBusy(false);
    }
  };

  const pill = (aktif: boolean) =>
    `text-sm px-3 py-1 rounded-full border transition-colors ${aktif ? "bg-[#1f6b45] border-[#1f6b45] text-white font-semibold shadow-sm" : "bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[#f1f5f9]"}`;

  if (!kebuns.length) return null;
  if (memuat && !sets.length) return <div className="text-sm text-[var(--text-muted)]">Memuat grafik tenaga kerja...</div>;
  if (!sets.length) return <div className="text-sm text-[var(--text-muted)]">Belum ada data BKM untuk estate yang bisa dibuka akun ini.</div>;

  return (
    <div ref={halaman} className="space-y-4">
      {/* On paper only: what this is */}
      <div className="hidden print:block">
        <div className="text-xl font-bold text-[#1f3d12]">Grafik Tenaga Kerja &amp; Areal {judulPt}</div>
        <div className="text-xs text-[#5b6b7c]">
          Periode: {judulRentang} · Dicetak {new Date().toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}
        </div>
      </div>
      {/* Pickers + PDF */}
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl p-3 space-y-2 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] w-16">Estate</span>
          {kebuns.length > 1 && (
            <button className={pill(pilihKebun === SEMUA)} onClick={() => setPilihKebun(SEMUA)}>
              Semua estate
            </button>
          )}
          {kebuns.map((k) => (
            <button key={k.key} className={pill(pilihKebun === k.key)} onClick={() => setPilihKebun(k.key)} disabled={!data[k.key]?.perBulan.length} title={data[k.key]?.perBulan.length ? undefined : "Belum ada data BKM"}>
              <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: k.warna }} />
              {k.key}
            </button>
          ))}
          <button
            onClick={cetakLayar}
            disabled={cetakBusy}
            className="ml-auto print:hidden inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-md bg-[#f5c542] text-[#1f3d12] font-semibold hover:bg-[#f8d25c] shadow disabled:opacity-60"
            title="Cetak halaman ini seperti tampilannya di layar - pilih 'Simpan sebagai PDF' di jendela cetak"
          >
            <BarChart3 size={15} /> {cetakBusy ? "Menyiapkan..." : "Cetak PDF"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] w-16">Bulan</span>
          <button className={pill(bulan === SEMUA)} onClick={() => setPilihBulan(SEMUA)}>
            Semua bulan (sejak awal)
          </button>
          {semuaBulan.map((b) => (
            <button key={b} className={pill(bulan === b)} onClick={() => setPilihBulan(b)}>
              {bulanPendek(b)}
            </button>
          ))}
        </div>
      </div>

      {/* Headline figures */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 cetak-kolom-4">
        <StatCard label={`Pekerja di BKM · ${blnAkhir ? bulanLabel(blnAkhir.bulan) : "-"}`} value={n0(blnAkhir?.orang ?? 0)} suffix="orang" icon={Users} tone="blue" />
        <StatCard label={`Rata-rata hadir per hari · ${blnAkhir ? bulanLabel(blnAkhir.bulan) : "-"}`} value={n2(blnAkhir?.rata ?? 0)} suffix="orang" icon={UserCheck} tone="green" />
        <StatCard label={`HK hadir · ${bulan ? bulanLabel(bulan) : "sejak awal"}`} value={n0(hkRentang)} suffix="HK" icon={CalendarCheck} tone="green" />
        <StatCard label={`Pokok pruning · ${bulan ? bulanLabel(bulan) : "sejak awal"}`} value={n0(totalMetrik(METRIK[0]).tot)} suffix="pokok" icon={Scissors} tone="blue" />
        <StatCard label={`Luas pruning · ${bulan ? bulanLabel(bulan) : "sejak awal"}`} value={n2(Math.round(totalMetrik(METRIK[1]).tot * 100) / 100)} suffix="Ha" icon={Scissors} tone="green" />
        <StatCard label={`Luas slashing / perawatan · ${bulan ? bulanLabel(bulan) : "sejak awal"}`} value={n2(Math.round(totalMetrik(METRIK[2]).tot * 100) / 100)} suffix="Ha" icon={Sprout} tone="amber" />
        <StatCard label="Total areal (Data Blok)" value={n2(Math.round(arealHa * 100) / 100)} suffix="Ha" icon={MapIcon} tone="amber" />
        <StatCard
          label={`Areal sudah pruning · sampai ${blnAkhir ? bulanLabel(blnAkhir.bulan) : "-"}`}
          value={n2(kumAkhir?.haPruning ?? 0)}
          suffix={`Ha (${pct(kumAkhir?.haPruning ?? 0, arealHa)})`}
          icon={LandPlot}
          tone="green"
        />
      </div>

      {/* Harian / mingguan / bulanan, together (one page on paper) */}
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl p-4 space-y-4">
        <div>
          <h3 className="text-base font-bold text-[var(--text-primary)]">Harian · Mingguan · Bulanan</h3>
          <p className="text-[11px] text-[var(--text-muted)]">
            Dari yang umum ke yang rinci: bulanan, mingguan, lalu harian. Kolom pertama: jumlah pekerja (harian = orang per hari; mingguan / bulanan = HK, 1 orang hadir 1 hari = 1 HK) per jenis pekerjaan. Kolom lain: hasil
            kerja. Garis hanya menyambung hari / minggu / bulan yang ada pekerjaannya.
          </p>
        </div>
        {BARIS.map((b) => (
          <div key={b.judul} className="cetak-utuh">
            <div className="flex items-baseline gap-2 mb-1.5 pb-1 border-b border-[var(--border)]">
              <span className="text-sm font-bold text-[#1f6b45] uppercase tracking-wider">{b.judul}</span>
              <span className="text-[11px] text-[var(--text-muted)]">{b.ket}</span>
            </div>
            <div className="grid gap-4 grid-cols-2 lg:grid-cols-4 cetak-kolom-4">
              {mini(b.orang, b.data, b.sumbu, b.tip, kelompokAda.map((g) => ({ key: g.key, label: g.key, color: g.color })), b.judul === "Harian" ? "orang" : "HK", 0)}
              {HASIL.map((h) => (
                <div key={h.key}>{mini(`${h.label} (${h.satuan})`, b.data, b.sumbu, b.tip, [{ key: h.key, label: h.label, color: h.color }], h.satuan, h.dec)}</div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* Monthly, from the start */}
      <div className="grid gap-3 xl:grid-cols-2 cetak-kolom-2">
        <Panel title={`Pekerja per bulan${bulan ? ` · sampai ${bulanLabel(bulan)}` : ""}`} note="Orang di BKM dan rata-rata hadir per hari kerja">
          <div ref={slot("bulan")} className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={mulaiData(perBulan, ["orang", "rata"])} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
                <YAxis allowDecimals={false} tick={TICK} width={40} axisLine={false} tickLine={false} />
                <Tooltip labelFormatter={(l) => bulanLabel(String(l))} />
                {legend}
                <Line isAnimationActive={false} type="linear" dataKey="orang" name="Orang di BKM" label={labelNilai(null, "orang")} stroke={C.orang} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.orang, stroke: "#fff", strokeWidth: 2 }} />
                <Line isAnimationActive={false} type="linear" dataKey="rata" name="Rata-rata hadir / hari" label={labelNilai(null, "rata", 1)} stroke={C.rata} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.rata, stroke: "#fff", strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title={`HK per pekerjaan per bulan${bulan ? ` · sampai ${bulanLabel(bulan)}` : ""}`} note="Hari kerja hadir menurut pekerjaan di BKM">
          <div ref={slot("kerja")} className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={kerjaBulan} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
                <YAxis allowDecimals={false} tick={TICK} width={44} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
                <Tooltip formatter={(v) => `${n0(Number(v))} HK`} labelFormatter={(l) => bulanLabel(String(l))} />
                {legend}
                {kerjaAda.map((k) => (
                  <Line key={k.key} label={labelNilai(null, k.key)} isAnimationActive={false} type="linear" dataKey={k.key} name={k.key} stroke={k.color} strokeWidth={2} connectNulls dot={{ r: 4, fill: k.color, stroke: "#fff", strokeWidth: 2 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <Panel title={`Areal dikerjakan (kumulatif)${bulan ? ` · sampai ${bulanLabel(bulan)}` : ""}`} note={`Areal yang sudah pernah di-pruning dan total slashing sejak awal, dari ${n2(Math.round(arealHa * 100) / 100)} Ha`}>
        <div ref={slot("areal")} className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={mulaiData(kumulatif, ["haPruning", "luasKum"])} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
              <YAxis tick={TICK} width={48} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
              <Tooltip formatter={(v, name) => [`${n2(Number(v))} Ha`, String(name)]} labelFormatter={(l) => `s/d ${bulanLabel(String(l))}`} />
              {legend}
              <Line isAnimationActive={false} dataKey="haPruning" name="Areal sudah pruning (Ha)" label={labelNilai(null, "haPruning", 2)} stroke={C.pruning} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.pruning, stroke: "#fff", strokeWidth: 2 }} />
              <Line isAnimationActive={false} dataKey="luasKum" name="Slashing kumulatif (Ha)" label={labelNilai(null, "luasKum", 2)} stroke={C.slashing} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.slashing, stroke: "#fff", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      {/* Daily */}
      {banyakKebun && (
        <Panel title={`Pekerja hadir per hari per estate · ${judulRentang}`} note="Orang yang hadir di BKM per tanggal, satu garis per estate">
          <div ref={slot("kebun")} className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dataKebun} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="tanggal" tickFormatter={tglSumbu} tick={TICK} axisLine={false} tickLine={false} minTickGap={8} />
                <YAxis allowDecimals={false} tick={TICK} width={36} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v, name) => [`${Number(v)} orang`, String(name)]} labelFormatter={(l) => tglLabel(String(l))} />
                {legend}
                {dipilih.map((k) => (
                  <Line key={k.key} isAnimationActive={false} type="linear" dataKey={`e:${k.key}`} name={k.key} label={labelNilai(dataKebun, `e:${k.key}`)} stroke={k.warna} strokeWidth={2} connectNulls dot={dot(k.warna, dataKebun.length)} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
      <Panel title={`Jumlah pekerja per hari menurut pekerjaan · ${judulRentang}`} note="Orang yang hadir di BKM per tanggal, dikelompokkan menurut pekerjaannya hari itu">
        <div ref={slot("orang")} className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dataOrang} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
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
                        ...kelompokAda.map((g) => (
                          <div key={g.key} className="flex items-center gap-1.5">
                            <span className="inline-block w-2 h-2 rounded-full" style={{ background: g.color }} />
                            {g.key}: <b>{Number(h[g.key])}</b> orang
                          </div>
                        )),
                      ]}
                    />
                  );
                }}
              />
              {legend}
              {kelompokAda.map((g) => (
                <Line key={g.key} isAnimationActive={false} type="linear" dataKey={g.key} name={g.key} label={labelNilai(dataOrang, g.key)} stroke={g.color} strokeWidth={2} connectNulls dot={dot(g.color, dataOrang.length)} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <div className="grid gap-3 lg:grid-cols-2 cetak-kolom-2">
        {metrikAda.map((m) => (
          <Panel key={m.key} title={`${m.label} per hari (${m.satuan})`} note={totalMetrik(m).teks}>
            <div ref={slot(`m_${m.key}`)} className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dataMetrik(m.key)} margin={{ top: 20, right: 16, left: -4, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="tanggal" tickFormatter={tglSumbu} tick={TICK} axisLine={false} tickLine={false} minTickGap={8} />
                  <YAxis tick={TICK} width={48} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: m.dec })} />
                  <Tooltip
                    formatter={(v) => [`${Number(v).toLocaleString("id-ID", { maximumFractionDigits: m.dec })} ${m.satuan}`, m.label]}
                    labelFormatter={(l) => tglLabel(String(l))}
                  />
                  <Line
                    isAnimationActive={false}
                    type="linear"
                    dataKey={m.key}
                    name={m.label}
                    label={labelNilai(dataMetrik(m.key), m.key, m.dec)}
                    stroke={m.color}
                    strokeWidth={2}
                    connectNulls
                    dot={dot(m.color, dataMetrik(m.key).length)}
                    activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        ))}
      </div>

    </div>
  );
}
