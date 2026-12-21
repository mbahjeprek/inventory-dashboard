import { useEffect, useMemo, useRef, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CalendarCheck, Maximize2, X, LandPlot, Map as MapIcon, Scissors, Sprout, UserCheck, Users } from "lucide-react";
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
  // Sinkron otomatis: on opening, then every 30 minutes while the page is open, each estate's linked Google Sheets are
  // refreshed (the server only takes the ones not synced in the last 30 minutes) and an estate that got new data is
  // read again.
  const [sinkronOto, setSinkronOto] = useState<{ jam: string; baru: number } | null>(null);
  useEffect(() => {
    let batal = false;
    const jalan = async () => {
      let baru = 0;
      for (const k of kebuns) {
        try {
          const r = await api.tkRefresh(k.pt, k.kebun);
          if (r.berhasil > 0 && !batal) {
            baru += r.berhasil;
            const d = await api.tk(k.pt, k.kebun);
            if (!batal) setData((c) => ({ ...c, [k.key]: d }));
          }
        } catch {
          // a sheet that can't be read keeps its last data; its reason shows on the estate's Sumber data tab
        }
      }
      if (!batal) setSinkronOto({ jam: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }), baru });
    };
    jalan();
    const t = setInterval(jalan, 30 * 60_000);
    return () => {
      batal = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const [pilihKebun, setPilihKebun] = useState(SEMUA);
  // The newest month by default; the earlier ones (and Semua bulan) folded under "Bulan sebelumnya".
  const TERBARU = "__terbaru";
  const [pilihBulan, setPilihBulan] = useState(TERBARU);
  const [lihatLama, setLihatLama] = useState(false);
  const dipilih = kebuns.filter((k) => (pilihKebun === SEMUA || k.key === pilihKebun) && (data[k.key]?.perBulan.length ?? 0) > 0);
  const sets = dipilih.map((k) => ({ k, d: data[k.key]! }));
  const semuaBulan = useMemo(() => [...new Set(sets.flatMap(({ d }) => d.perBulan.map((b) => b.bulan)))].sort(), [sets]);
  const bulan = pilihBulan === TERBARU ? (semuaBulan.at(-1) ?? SEMUA) : semuaBulan.includes(pilihBulan) ? pilihBulan : SEMUA;
  const bulanTerbaru = semuaBulan.at(-1) ?? "";
  const bulanLama = semuaBulan.slice(0, -1);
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
  // One array per result (the chart and its values must share it, see TkLabel).
  const dataMetrikPer = Object.fromEntries(["pokok", "haPruning", "luas", "janjang"].map((k) => [k, tanpaNol(mulaiData(hariKerja, [k]), k)]));
  const dataMetrik = (key: string) => dataMetrikPer[key];
  const dataPerBulan = mulaiData(perBulan, ["orang", "rata"]);
  const dataKum = mulaiData(kumulatif, ["haPruning", "luasKum"]);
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
    // The highest and the lowest day (of the days with this work), for a printout without a value at every point.
    const ada = harian.filter((h) => Number(h[m.key]) > 0);
    const tinggi = ada.reduce<(typeof ada)[number] | undefined>((x, h) => (!x || Number(h[m.key]) > Number(x[m.key]) ? h : x), undefined);
    const rendah = ada.reduce<(typeof ada)[number] | undefined>((x, h) => (!x || Number(h[m.key]) < Number(x[m.key]) ? h : x), undefined);
    const tglPendek = (t: string) => tglLabel(t).replace(/ \d{4}$/, "");
    const ujung = tinggi && rendah ? ` · tertinggi ${f(Number(tinggi[m.key]))} (${tglPendek(tinggi.tanggal)}) · terendah ${f(Number(rendah[m.key]))} (${tglPendek(rendah.tanggal)})` : "";
    return { tot, teks: `Total ${f(tot)} ${m.satuan}${hari ? ` · rata-rata ${f(tot / hari)} / hari kerja (${hari} hari)` : ""}${ujung}` };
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
  // A small chart, clicked, opens big in a pop-up with every value in a table (zoom).
  type Seri = { key: string; label: string; color: string };
  type Zoom = { judul: string; ket: string; data: Periode[]; sumbu: (v: string) => string; tip: (p: Periode) => string; seri: Seri[]; satuan: string; dec: number };
  const [zoom, setZoom] = useState<Zoom | null>(null);
  useEffect(() => {
    if (!zoom) return;
    const tutup = (e: KeyboardEvent) => e.key === "Escape" && setZoom(null);
    window.addEventListener("keydown", tutup);
    return () => window.removeEventListener("keydown", tutup);
  }, [zoom]);
  const mini = (judul: string, rows: Periode[], sumbu: (v: string) => string, tip: (p: Periode) => string, seri: Seri[], satuan: string, dec: number, ket = "") => {
    const keys = seri.map((x) => x.key);
    const data = tanpaNolSemua(mulaiData(rows, keys), keys);
    const f = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: dec });
    return (
      <div
        className={`min-w-0 rounded-lg p-1.5 -m-1.5 transition ${data.length ? "cursor-pointer hover:bg-[#f3f8f5] hover:ring-1 hover:ring-[var(--primary)]/30" : ""}`}
        onClick={() => data.length && setZoom({ judul, ket, data, sumbu, tip, seri, satuan, dec })}
        title={data.length ? "Klik untuk memperbesar dan melihat detail nilainya" : undefined}
      >
        <div className="flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] mb-1">
          <span className="flex-1 min-w-0">{judul}</span>
          {data.length > 0 && <Maximize2 size={12} className="shrink-0 text-[var(--text-muted)] print:hidden" />}
        </div>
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
              <LineChart data={data} margin={{ top: 16, right: 6, left: -4, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="periode" tickFormatter={sumbu} tick={{ ...TICK, fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={6} padding={{ left: 16, right: 16 }} />
                <YAxis tick={{ ...TICK, fontSize: 10 }} width={54} axisLine={false} tickLine={false} tickFormatter={(v: number) => f(v)} />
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
                  <Line key={x.key} label={labelNilai(data, x.key, dec, "auto", seri.length > 1)} isAnimationActive={false} type="linear" dataKey={x.key} name={x.label} stroke={x.color} strokeWidth={2} connectNulls dot={data.length <= 31 ? { r: 2.5, fill: x.color, stroke: "#fff", strokeWidth: 1 } : false} />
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
  const syncBusy = useRef(false);
  const [syncStatus, setSyncStatus] = useState<{ aktif: boolean; teks: string } | null>(null);
  const sinkronSemua = async () => {
    if (syncBusy.current) return;
    syncBusy.current = true;
    let berhasil = 0;
    let gagal = 0;
    const gagalMuat: string[] = [];
    try {
      for (const k of kebuns) {
        setSyncStatus({ aktif: true, teks: `Memeriksa sumber Google Sheets ${k.key}…` });
        try {
          const terbaru = await api.tk(k.pt, k.kebun);
          for (const s of terbaru.sumber) {
            setSyncStatus({ aktif: true, teks: `Sinkronisasi ${k.key}: ${s.judul || `Sumber #${s.id}`}…` });
            try {
              await api.tkSumberSync(k.pt, s.id);
              berhasil++;
            } catch {
              gagal++;
            }
          }
          const d = terbaru.sumber.length ? await api.tk(k.pt, k.kebun) : terbaru;
          setData((c) => ({ ...c, [k.key]: d }));
        } catch {
          gagalMuat.push(k.key);
        }
      }
      const ringkas = berhasil || gagal ? `${berhasil} sumber berhasil, ${gagal} gagal.` : gagalMuat.length ? "Tidak ada sumber yang berhasil disinkronkan." : "Belum ada Google Sheets yang tertaut.";
      setSyncStatus({ aktif: false, teks: `${ringkas}${gagalMuat.length ? ` Data gagal dimuat: ${gagalMuat.join(", ")}.` : ""}${gagal ? " Cek rincian kegagalan di menu Tenaga Kerja & Areal." : ""}` });
    } finally {
      syncBusy.current = false;
    }
  };
  const cetakLayar = async () => {
    setCetakBusy(true);
    try {
      await cetakTampilan(halaman.current);
    } finally {
      setCetakBusy(false);
    }
  };

  const pill = (aktif: boolean) =>
    `text-sm px-3 py-1 rounded-full border transition-colors ${aktif ? "bg-[var(--primary)] border-[var(--primary)] text-white font-semibold shadow-sm" : "bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"}`;

  if (!kebuns.length) return null;
  if (memuat && !sets.length) return <div className="text-sm text-[var(--text-muted)]">Memuat grafik tenaga kerja...</div>;


  return (
    <div ref={halaman} className="space-y-4">
      {/* On paper only: what this is */}
      <div className="hidden print:block">
        <div className="text-xl font-bold text-[#1f3d12]">Grafik Tenaga Kerja &amp; Areal {judulPt}</div>
        <div className="text-xs text-[var(--text-secondary)]">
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
          <button type="button" onClick={sinkronSemua} disabled={memuat || syncStatus?.aktif} className="ml-auto rounded-md bg-[var(--primary)] px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-60" title="Sinkronkan semua Google Sheets tertaut pada estate yang bisa dibuka akun ini, tanpa mengikuti filter bulan atau estate">
            {syncStatus?.aktif ? "Menyinkronkan…" : "Sinkronisasi Semua GSheet"}
          </button>
          <button
            onClick={cetakLayar}
            disabled={cetakBusy || !sets.length || syncStatus?.aktif}
            className=" print:hidden inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-md bg-[#f5c542] text-[#1f3d12] font-semibold hover:bg-[#f8d25c] shadow disabled:opacity-60"
            title="Cetak halaman ini seperti tampilannya di layar - pilih 'Simpan sebagai PDF' di jendela cetak"
          >
            <BarChart3 size={15} /> {cetakBusy ? "Menyiapkan..." : "Cetak PDF"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] w-16">Bulan</span>
          {bulanTerbaru && (
            <button className={pill(bulan === bulanTerbaru)} onClick={() => setPilihBulan(TERBARU)}>
              {bulanPendek(bulanTerbaru)} · terbaru
            </button>
          )}
          {(lihatLama || (bulan !== bulanTerbaru && bulan !== "")) && (
            <>
              {[...bulanLama].reverse().map((b) => (
                <button key={b} className={pill(bulan === b)} onClick={() => setPilihBulan(b)}>
                  {bulanPendek(b)}
                </button>
              ))}
              <button className={pill(bulan === SEMUA)} onClick={() => setPilihBulan(SEMUA)}>
                Semua bulan (sejak awal)
              </button>
            </>
          )}
          {bulanLama.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (lihatLama) setPilihBulan(TERBARU);
                setLihatLama((x) => !x);
              }}
              className="text-xs font-medium text-[var(--primary)] hover:underline print:hidden"
            >
              {lihatLama ? "Sembunyikan bulan sebelumnya ▴" : `Bulan sebelumnya (${bulanLama.length}) ▾`}
            </button>
          )}
          {sinkronOto && (
            <span className="ml-auto text-[11px] text-[var(--text-muted)] print:hidden" title="Google Sheet tiap estate dicek otomatis saat halaman dibuka dan tiap 30 menit">
              Sinkron otomatis tiap 30 menit · dicek {sinkronOto.jam}
              {sinkronOto.baru ? ` · ${sinkronOto.baru} sheet diperbarui` : ""}
            </span>
          )}
        </div>
      </div>

      {syncStatus && <p role="status" className="text-sm text-[var(--text-secondary)] print:hidden">{syncStatus.teks}</p>}
      {!sets.length ? <p className="text-sm text-[var(--text-muted)]">Belum ada data BKM untuk estate yang bisa dibuka akun ini.</p> : <>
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
              <span className="text-sm font-bold text-[var(--primary)] uppercase tracking-wider">{b.judul}</span>
              <span className="text-[11px] text-[var(--text-muted)]">{b.ket}</span>
            </div>
            <div className="grid gap-4 grid-cols-2 lg:grid-cols-4 cetak-kolom-4">
              {mini(b.orang, b.data, b.sumbu, b.tip, kelompokAda.map((g) => ({ key: g.key, label: g.key, color: g.color })), b.judul === "Harian" ? "orang" : "HK", 0, `${b.judul} · ${b.ket}`)}
              {HASIL.map((h) => (
                <div key={h.key}>{mini(`${h.label} (${h.satuan})`, b.data, b.sumbu, b.tip, [{ key: h.key, label: h.label, color: h.color }], h.satuan, h.dec, `${b.judul} · ${b.ket}`)}</div>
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
              <LineChart data={dataPerBulan} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
                <YAxis allowDecimals={false} tick={TICK} width={40} axisLine={false} tickLine={false} />
                <Tooltip labelFormatter={(l) => bulanLabel(String(l))} />
                {legend}
                <Line isAnimationActive={false} type="linear" dataKey="orang" name="Orang di BKM" label={labelNilai(dataPerBulan, "orang", 0, "auto", true)} stroke={C.orang} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.orang, stroke: "#fff", strokeWidth: 2 }} />
                <Line isAnimationActive={false} type="linear" dataKey="rata" name="Rata-rata hadir / hari" label={labelNilai(dataPerBulan, "rata", 1, "auto", true)} stroke={C.rata} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.rata, stroke: "#fff", strokeWidth: 2 }} />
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
                  <Line key={k.key} label={labelNilai(kerjaBulan, k.key, 0, "auto", true)} isAnimationActive={false} type="linear" dataKey={k.key} name={k.key} stroke={k.color} strokeWidth={2} connectNulls dot={{ r: 4, fill: k.color, stroke: "#fff", strokeWidth: 2 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <Panel title={`Areal dikerjakan (kumulatif)${bulan ? ` · sampai ${bulanLabel(bulan)}` : ""}`} note={`Areal yang sudah pernah di-pruning dan total slashing sejak awal, dari ${n2(Math.round(arealHa * 100) / 100)} Ha`}>
        <div ref={slot("areal")} className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dataKum} margin={{ top: 20, right: 16, left: -8, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="bulan" tickFormatter={bulanPendek} tick={TICK} axisLine={false} tickLine={false} padding={{ left: 24, right: 24 }} />
              <YAxis tick={TICK} width={48} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID")} />
              <Tooltip formatter={(v, name) => [`${n2(Number(v))} Ha`, String(name)]} labelFormatter={(l) => `s/d ${bulanLabel(String(l))}`} />
              {legend}
              <Line isAnimationActive={false} dataKey="haPruning" name="Areal sudah pruning (Ha)" label={labelNilai(dataKum, "haPruning", 2, "auto", true)} stroke={C.pruning} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.pruning, stroke: "#fff", strokeWidth: 2 }} />
              <Line isAnimationActive={false} dataKey="luasKum" name="Slashing kumulatif (Ha)" label={labelNilai(dataKum, "luasKum", 2, "auto", true)} stroke={C.slashing} strokeWidth={2} connectNulls dot={{ r: 4, fill: C.slashing, stroke: "#fff", strokeWidth: 2 }} />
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
                  <Line key={k.key} isAnimationActive={false} type="linear" dataKey={`e:${k.key}`} name={k.key} label={labelNilai(dataKebun, `e:${k.key}`, 0, "auto", true)} stroke={k.warna} strokeWidth={2} connectNulls dot={dot(k.warna, dataKebun.length)} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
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
                <Line key={g.key} isAnimationActive={false} type="linear" dataKey={g.key} name={g.key} label={labelNilai(dataOrang, g.key, 0, "auto", true)} stroke={g.color} strokeWidth={2} connectNulls dot={dot(g.color, dataOrang.length)} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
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

      </>}
      {zoom && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-3 sm:p-6 print:hidden" onClick={() => setZoom(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 bg-white border-b border-[var(--border)] px-5 py-3 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-lg font-bold text-[var(--text-primary)]">{zoom.judul}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {judulPt} · {zoom.ket}
                </div>
              </div>
              <button onClick={() => setZoom(null)} className="p-1.5 rounded-md hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]" title="Tutup (Esc)">
                <X size={20} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {zoom.seri.length > 1 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {zoom.seri.map((x) => (
                    <span key={x.key} className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                      <span className="w-4 h-[3px] rounded" style={{ background: x.color }} />
                      {x.label}
                    </span>
                  ))}
                </div>
              )}
              <div className="h-[380px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={zoom.data} margin={{ top: 24, right: 24, left: 4, bottom: 10 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="periode" tickFormatter={zoom.sumbu} tick={TICK} axisLine={false} tickLine={false} minTickGap={8} padding={{ left: 20, right: 20 }} />
                    <YAxis tick={TICK} width={60} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: zoom.dec })} />
                    <Tooltip
                      content={({ active, payload }) => {
                        const p = active && (payload?.[0]?.payload as Periode);
                        if (!p) return null;
                        return (
                          <Tip
                            lines={[
                              <b key="t">{zoom.tip(p)}</b>,
                              ...zoom.seri
                                .filter((x) => p[x.key] !== null)
                                .map((x) => (
                                  <div key={x.key}>
                                    {x.label}: <b>{Number(p[x.key]).toLocaleString("id-ID", { maximumFractionDigits: zoom.dec })}</b> {zoom.satuan}
                                  </div>
                                )),
                            ]}
                          />
                        );
                      }}
                    />
                    {zoom.seri.map((x) => (
                      <Line
                        key={x.key}
                        isAnimationActive={false}
                        type="linear"
                        dataKey={x.key}
                        name={x.label}
                        label={labelNilai(zoom.data, x.key, zoom.dec, "semua")}
                        stroke={x.color}
                        strokeWidth={2.5}
                        connectNulls
                        dot={{ r: 3.5, fill: x.color, stroke: "#fff", strokeWidth: 1.5 }}
                        activeDot={{ r: 6, stroke: "#fff", strokeWidth: 2 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {/* Every value */}
              <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-[#f6f8fb] text-xs text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Periode</th>
                      {zoom.seri.map((x) => (
                        <th key={x.key} className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                          <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: x.color }} />
                          {x.label} ({zoom.satuan})
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {zoom.data.map((p) => (
                      <tr key={p.periode} className="border-t border-[var(--border)]">
                        <td className="px-3 py-1.5 whitespace-nowrap">{zoom.tip(p)}</td>
                        {zoom.seri.map((x) => (
                          <td key={x.key} className="px-3 py-1.5 text-right">
                            {p[x.key] === null || p[x.key] === undefined ? "-" : Number(p[x.key]).toLocaleString("id-ID", { maximumFractionDigits: zoom.dec })}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="tabular-nums bg-[#fff8e1] font-semibold">
                    {(["Total", "Rata-rata"] as const).map((jenis) => (
                      <tr key={jenis} className="border-t border-[var(--border)]">
                        <td className="px-3 py-1.5">{jenis === "Total" ? "Total" : "Rata-rata per periode yang ada datanya"}</td>
                        {zoom.seri.map((x) => {
                          const v = zoom.data.map((p) => p[x.key]).filter((n) => n !== null && n !== undefined).map(Number);
                          const tot = v.reduce((a, n) => a + n, 0);
                          const nilai = jenis === "Total" ? tot : v.length ? tot / v.length : 0;
                          return (
                            <td key={x.key} className="px-3 py-1.5 text-right">
                              {nilai.toLocaleString("id-ID", { maximumFractionDigits: jenis === "Total" ? zoom.dec : Math.max(1, zoom.dec) })}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
