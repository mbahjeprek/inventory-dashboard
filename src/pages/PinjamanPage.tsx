import { useEffect, useRef, useState, type ReactNode } from "react";
import { tahanTinggiHalaman } from "../components/InventoryTabs";
import { ArrowLeftRight, ArrowRight, Building2, Plus, ListPlus, Search, UserRound, X } from "lucide-react";
import { api, errorText, type OpnameModule, type Pinjaman, type PinjamanBarang, type PinjamanLog, type PinjamanLogAksi, type PinjamanRingkasan, type PinjamanStatus } from "../lib/api";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { EvidenceInput, EvidenceLink, useEvidenceEnabled } from "../components/EvidenceInput";
import { can, canModule, userEstates } from "../lib/access";
import { useShownEstates } from "../hooks/useEstateFilter";
import { LOAN_LATE_DAYS, asalPinjaman, loanDays, tujuanPinjaman, useOpenPinjaman } from "../hooks/useOpenPinjaman";
import { PinjamPribadiModal } from "../components/PinjamPribadiModal";
import { PinjamLuarModal } from "../components/PinjamLuarModal";
import { OPNAME_MODULES, OPNAME_MODULE_LABEL, fmtQty, localToday, opnameModule, round3 } from "../lib/opname";
import { tanggalWaktu } from "../lib/datetime";
import { PinjamanBatchModal } from "../components/PinjamanBatchModal";
import { parseNum } from "../components/BatchGrid";
import { useRefreshTick } from "../hooks/useAutoRefresh";
import { SOROT_ROW, useGulirKeTx, useSorotTx } from "../lib/logRef";
import { SorotTxBanner } from "../components/SorotTxBanner";

const ESTATES = ["NILAM", "FIRUS", "ZAMRUD", "KNS", "WJA"];
const inputCls = "w-full text-sm rounded-md border border-[var(--border)] px-3 py-2";
const labelCls = "text-xs text-[var(--text-secondary)] mb-1 block";
const selectCls = "text-sm rounded-md border border-[var(--border)] px-3 py-2 bg-white";

const STATUS: Record<PinjamanStatus, { label: string; cls: string }> = {
  DIPINJAM: { label: "Belum Kembali", cls: "bg-[var(--accent-amber-bg)] border-[var(--accent-amber-border)] text-[var(--accent-amber)]" },
  LUNAS: { label: "Lunas", cls: "bg-[var(--accent-green-bg)] border-[var(--accent-green-border)] text-[var(--accent-green)]" },
  BATAL: { label: "Dibatalkan", cls: "bg-[var(--bg-subtle)] border-[var(--border)] text-[var(--text-secondary)]" },
  TRANSFER: { label: "Transfer", cls: "bg-[var(--accent-blue-bg)] border-[var(--accent-blue-border)] text-[var(--accent-blue)]" },
};

// Log: what each event did, coloured like the statuses.
const AKSI: Record<PinjamanLogAksi, { label: string; cls: string }> = {
  PINJAM: { label: "Dipinjam", cls: STATUS.DIPINJAM.cls },
  TRANSFER: { label: "Transfer", cls: STATUS.TRANSFER.cls },
  KEMBALI: { label: "Kembali Sebagian", cls: "bg-[#ecfdf5] border-[var(--accent-green-border)] text-[var(--accent-green)]" },
  LUNAS: { label: "Lunas / Clear", cls: "bg-[var(--accent-green)] border-[var(--accent-green)] text-white" },
  BATAL: { label: "Dibatalkan", cls: STATUS.BATAL.cls },
};

// Nilam's gudang and Klinik are counted in whole units; BBM, pupuk, oli and the other gudang take decimals (as loanWhole on the server).
const whole = (m: OpnameModule, a: string, b: string) => m === "KLINIK" || (m === "GUDANG" && (a === "NILAM" || b === "NILAM"));
const inputPerm = (m: OpnameModule) => `${m.toLowerCase()}.input`;

// Pinjaman antar estate: one estate lends another stock of one item; the stock moves at once and
// the loan stays open until the same item has been returned (Kembalikan, may be partial).
// Transfer: the same, sent for good - nothing comes back (e.g. Firus -> Nilam, BBM into an estate's tank).
export function PinjamanPage() {
  const { user } = useAuth();
  const myEstates = userEstates(user);
  // Loans of the estates picked on the dashboard, if any.
  const { param: pickedEstates } = useShownEstates();
  const viewModules = OPNAME_MODULES.filter((m) => canModule(user, opnameModule(m)));
  const inputModules = OPNAME_MODULES.filter((m) => can(user, inputPerm(m)));

  const [module, setModule] = useState("");
  // ?status= (from a "Pinjaman #N" link in a history table) opens every status, not only the open ones; ?status=TRANSFER the Daftar Transfer.
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState(() => {
    const st = searchParams.get("status");
    return st === null || st === "TRANSFER" ? "OPEN" : st === "" ? "PINJAMAN" : st;
  });
  // Daftar Pinjaman = the loans (one row each, newest first); Daftar Transfer = the transfers; Log = every event in time order.
  const [view, setView] = useState<"daftar" | "transfer" | "log">(() =>
    searchParams.get("view") === "log" ? "log" : searchParams.get("status") === "TRANSFER" ? "transfer" : "daftar"
  );
  const transfer = view === "transfer";
  const [aksi, setAksi] = useState("");
  const [ringkasan, setRingkasan] = useState<PinjamanRingkasan | null>(null);
  const [rows, setRows] = useState<Pinjaman[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState<"" | "PINJAM" | "TRANSFER" | "BATCH" | "PRIBADI" | "LUAR">("");
  const [returning, setReturning] = useState<{ loan: Pinjaman; batal: boolean } | null>(null);
  const [swapping, setSwapping] = useState<Pinjaman | null>(null);
  const [deleting, setDeleting] = useState<Pinjaman | null>(null);
  const [editingTf, setEditingTf] = useState<Pinjaman | null>(null);
  const refreshOpen = useOpenPinjaman((s) => s.refresh);
  // Opened from the activity log (?tx=): only that loan / transfer, marked.
  const [tx, lepasTx] = useSorotTx();
  // Cari (both tabs): sent 300 ms after the last key.
  // ?q= (from a "Pinjaman #N" / "Transfer #N" link) starts the search with that number.
  const [cariKetik, setCariKetik] = useState(() => searchParams.get("q") ?? "");
  const [cari, setCari] = useState(() => searchParams.get("q") ?? "");
  useEffect(() => {
    const t = setTimeout(() => setCari(cariKetik.trim()), 300);
    return () => clearTimeout(t);
  }, [cariKetik]);

  // tick: the background refresh (useAutoRefresh) - reloads the list, the cards and the log without "Memuat...".
  const tick = useRefreshTick();
  const tickList = useRef(0);
  useEffect(() => {
    const diam = tick !== tickList.current;
    tickList.current = tick;
    if (!diam) setLoading(true);
    api
      .pinjamanList(tx ? { id: tx, estates: pickedEstates, pageSize: 200 } : { module, status: transfer ? "TRANSFER" : status, estates: pickedEstates, q: cari, pageSize: 200 })
      .then((res) => {
        setRows(res.data);
        setTotal(res.total);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, status, transfer, pickedEstates, reload, cari, tick, tx]);
  useGulirKeTx(tx, rows);
  useEffect(() => {
    api
      .pinjamanLog({ module, estates: pickedEstates, pageSize: 1 })
      .then((res) => setRingkasan(res.ringkasan))
      .catch(() => setRingkasan(null));
  }, [module, pickedEstates, reload, tick]);

  const canAct = (l: Pinjaman) => l.status === "DIPINJAM" && can(user, inputPerm(l.module)) && (myEstates.includes(l.dari_estate) || myEstates.includes(l.ke_estate));
  const done = () => {
    setCreating("");
    setReturning(null);
    setDeleting(null);
    setEditingTf(null);
    setReload((n) => n + 1);
    refreshOpen();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Pinjaman &amp; Transfer Antar Estate</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Pinjaman: dipinjamkan sampai dikembalikan · Transfer: dikirim ke estate lain, stok tujuan langsung bertambah
          </p>
        </div>
        {inputModules.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {inputModules.includes("BBM") && (
              <button
                onClick={() => setCreating("PRIBADI")}
                title="Estate meminjam BBM pribadi karyawan, dikembalikan dalam liter saat stok datang"
                className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <UserRound size={16} /> Pinjam BBM Karyawan
              </button>
            )}
            <button
              onClick={() => setCreating("LUAR")}
              title="Dipinjamkan ke pihak di luar perusahaan (koperasi, kontraktor), dikembalikan nanti"
              className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Building2 size={16} /> Pinjamkan ke Pihak Luar
            </button>
            <button
              onClick={() => setCreating("TRANSFER")}
              className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <ArrowRight size={16} /> Catat Transfer
            </button>
            <button
              onClick={() => setCreating("BATCH")}
              className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <ListPlus size={16} /> Input Banyak Pinjaman
            </button>
            <button
              onClick={() => setCreating("PINJAM")}
              className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md bg-[var(--primary)] text-white hover:opacity-90"
            >
              <Plus size={16} /> Catat Pinjaman
            </button>
          </div>
        )}
      </div>

      {ringkasan && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kartu
            label="Belum kembali"
            value={ringkasan.open}
            sub={ringkasan.telat ? `${ringkasan.telat} sudah ≥ ${LOAN_LATE_DAYS} hari` : "tidak ada yang lama"}
            tone={ringkasan.telat ? "red" : ringkasan.open ? "amber" : "green"}
            onClick={() => (setView("daftar"), setStatus("OPEN"))}
          />
          <Kartu label="Lunas / clear (30 hari)" value={ringkasan.lunas30} sub="pinjaman yang sudah kembali semua" tone="green" onClick={() => (setView("log"), setAksi("LUNAS"))} />
          <Kartu
            label="Rata-rata lama pinjam"
            value={ringkasan.rata_hari === null ? "-" : `${ringkasan.rata_hari} hari`}
            sub="sampai lunas (90 hari terakhir)"
            tone="blue"
          />
          <Kartu label="Transfer (30 hari)" value={ringkasan.transfer30} sub="dikirim antar estate" tone="blue" onClick={() => setView("transfer")} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3">
        <div className="inline-flex rounded-md border border-[var(--border)] overflow-hidden text-sm">
          {(["daftar", "transfer", "log"] as const).map((v) => (
            <button
              key={v}
              onClick={() => (tahanTinggiHalaman(), setView(v))}
              className={`px-3.5 py-2 ${view === v ? "bg-[var(--primary)] text-white" : "bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"}`}
            >
              {v === "daftar" ? "Daftar Pinjaman" : v === "transfer" ? "Daftar Transfer" : "Log Aktivitas"}
            </button>
          ))}
        </div>
        <select value={module} onChange={(e) => setModule(e.target.value)} className={selectCls} aria-label="Modul">
          <option value="">Semua modul</option>
          {viewModules.map((m) => (
            <option key={m} value={m}>
              {OPNAME_MODULE_LABEL[m]}
            </option>
          ))}
        </select>
        {view === "transfer" ? null : view === "daftar" ? (
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls} aria-label="Status">
            <option value="OPEN">Belum kembali</option>
            <option value="LUNAS">Lunas</option>
            <option value="BATAL">Dibatalkan</option>
            <option value="PINJAMAN">Semua pinjaman</option>
          </select>
        ) : (
          <select value={aksi} onChange={(e) => setAksi(e.target.value)} className={selectCls} aria-label="Kejadian">
            <option value="">Semua kejadian</option>
            <option value="LUNAS">Lunas / clear</option>
            <option value="KEMBALI">Kembali sebagian</option>
            <option value="PINJAM">Dipinjam</option>
            <option value="TRANSFER">Transfer</option>
            <option value="BATAL">Dibatalkan</option>
          </select>
        )}
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={cariKetik}
            onChange={(e) => setCariKetik(e.target.value)}
            placeholder={transfer ? "Cari barang, estate, keterangan, no. transfer..." : "Cari barang, estate, alasan, no. pinjaman..."}
            className="w-full text-sm rounded-md border border-[var(--border)] pl-8 pr-3 py-2 bg-white"
          />
        </div>
        {view !== "log" && <span className="text-xs text-[var(--text-muted)] ml-auto">{total.toLocaleString("id-ID")} {transfer ? "transfer" : "catatan"}</span>}
      </div>

      {tx && view !== "log" && <SorotTxBanner tx={tx} onLepas={lepasTx} ada={loading || rows.length > 0} />}
      {view === "log" ? (
        <PinjamanLogTable module={module} aksi={aksi} estates={pickedEstates} cari={cari} reload={reload} tick={tick} />
      ) : (

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg table-scroll">
        <table className="data-table text-sm">
          <thead>
            <tr className="bg-[#d5edc9] text-left text-xs text-[var(--text-primary)]">
              <th className="px-4 py-2.5 whitespace-nowrap">Tanggal</th>
              <th className="px-4 py-2.5">Barang</th>
              <th className="px-4 py-2.5 whitespace-nowrap">Dari → Ke</th>
              <th className="px-4 py-2.5 text-right whitespace-nowrap">Jumlah</th>
              {!transfer && <th className="px-4 py-2.5 text-right whitespace-nowrap">Sisa</th>}
              {!transfer && <th className="px-4 py-2.5">Status</th>}
              <th className="px-4 py-2.5">{transfer ? "Keterangan" : "Alasan / Keterangan"}</th>
              <th className="px-4 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {loading ? (
              <tr>
                <td colSpan={transfer ? 6 : 8} className="px-4 py-8 text-center text-[var(--text-muted)]">
                  Memuat...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={transfer ? 6 : 8} className="px-4 py-10 text-center text-[var(--text-muted)]">
                  <ArrowLeftRight size={20} className="inline mb-1" />
                  <div>{transfer ? "Belum ada transfer." : status === "OPEN" ? "Tidak ada pinjaman yang belum kembali." : "Belum ada pinjaman."}</div>
                  {!transfer && status === "OPEN" && (
                    <button onClick={() => setStatus("PINJAMAN")} className="mt-1 text-xs text-[var(--accent-blue)] hover:underline">
                      Lihat pinjaman yang sudah lunas / dibatalkan
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              rows.map((l) => {
                const sisa = round3(l.qty - l.qty_kembali);
                return (
                  <tr key={l.id} id={`tx-${l.id}`} className={`align-top ${l.id === tx ? SOROT_ROW : ""}`}>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div>{tanggalWaktu(l.tanggal_iso, l.created_at)}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {l.jenis === "TRANSFER" ? "Transfer" : "Pinjaman"} #{l.id}
                      </div>
                      {l.status === "DIPINJAM" && (
                        <div
                          className={`text-[11px] font-medium ${loanDays(l.tanggal_iso) >= LOAN_LATE_DAYS ? "text-[var(--accent-red)]" : "text-[var(--accent-amber)]"}`}
                        >
                          sudah {loanDays(l.tanggal_iso)} hari
                        </div>
                      )}
                    </td>
                    <td className="col-grow px-4 py-2.5">
                      <div className="font-medium text-[var(--text-primary)]">{l.nama}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {OPNAME_MODULE_LABEL[l.module]}
                        {l.kode !== l.nama && ` · ${l.kode}`}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-medium">
                      {asalPinjaman(l)} <ArrowRight size={12} className="inline text-[var(--text-muted)]" /> {tujuanPinjaman(l)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {fmtQty(l.qty)} {l.satuan}
                    </td>
                    {!transfer && (
                      <td className={`px-4 py-2.5 text-right whitespace-nowrap font-semibold ${l.status === "DIPINJAM" ? "text-[var(--accent-amber)]" : "text-[var(--text-muted)]"}`}>
                        {l.status === "DIPINJAM" ? `${fmtQty(sisa)} ${l.satuan}` : "-"}
                      </td>
                    )}
                    {!transfer && (
                      <td className="px-4 py-2.5">
                        <span className={`text-xs px-2 py-0.5 rounded-full border whitespace-nowrap ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span>
                      </td>
                    )}
                    <td className="col-grow px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                      <div>
                        {l.alasan} <EvidenceLink id={l.evidence_id} label="foto" />
                      </div>
                      <div className="text-[var(--text-muted)]">oleh {l.dibuat_oleh || "-"}</div>
                      {l.kembali.map((k, i) => (
                        <div key={i} className="mt-1 text-[var(--text-muted)]">
                          {tanggalWaktu(k.tanggal_iso, k.created_at)} · {k.batal ? "Dibatalkan" : `Kembali ${fmtQty(k.qty)} ${l.satuan}`}
                          {k.note && `: ${k.note}`} ({k.oleh || "-"}) <EvidenceLink id={k.evidence_id} label="foto" />
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {canAct(l) && (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => setReturning({ loan: l, batal: false })}
                            className="text-xs px-2.5 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90"
                          >
                            Kembalikan
                          </button>
                          {l.jenis === "PINJAM" && (
                            <button
                              onClick={() => setSwapping(l)}
                              title="Dikembalikan dengan barang lain"
                              className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            >
                              Ganti Barang
                            </button>
                          )}
                          {l.qty_kembali === 0 && (
                            <button
                              onClick={() => setReturning({ loan: l, batal: true })}
                              className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      )}
                      {l.jenis === "TRANSFER" && (user?.role === "superuser" || (!!user && l.user_id === user.id)) && (
                        <button
                          onClick={() => setEditingTf(l)}
                          className="text-xs px-2.5 py-1.5 mr-1.5 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          Edit
                        </button>
                      )}
                      {user?.role === "superuser" && l.status !== "DIPINJAM" && (
                        <button
                          onClick={() => setDeleting(l)}
                          className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--accent-red-border)] text-[var(--accent-red)] hover:bg-[var(--accent-red-bg)]"
                        >
                          Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {creating === "BATCH" && <PinjamanBatchModal modules={inputModules} myEstates={myEstates} onClose={() => setCreating("")} onSuccess={done} />}
      {creating === "PRIBADI" && <PinjamPribadiModal estates={myEstates} onClose={() => setCreating("")} onSuccess={done} />}
      {creating === "LUAR" && <PinjamLuarModal modules={inputModules} estates={myEstates} onClose={() => setCreating("")} onSuccess={done} />}
      {creating && creating !== "BATCH" && creating !== "PRIBADI" && creating !== "LUAR" && <CreatePinjamanModal jenis={creating} modules={inputModules} myEstates={myEstates} onClose={() => setCreating("")} onSuccess={done} />}
      {returning && <KembaliModal loan={returning.loan} batal={returning.batal} onClose={() => setReturning(null)} onSuccess={done} />}
      {swapping && <GantiBarangModal loan={swapping} onClose={() => setSwapping(null)} onSuccess={() => (setSwapping(null), done())} />}
      {deleting && <HapusModal loan={deleting} onClose={() => setDeleting(null)} onSuccess={done} />}
      {editingTf && <EditTransferModal loan={editingTf} onClose={() => setEditingTf(null)} onSuccess={done} />}
    </div>
  );
}

const KARTU_TONE = {
  red: "text-[var(--accent-red)]",
  amber: "text-[var(--accent-amber)]",
  green: "text-[var(--accent-green)]",
  blue: "text-[var(--accent-blue)]",
};
function Kartu({ label, value, sub, tone, onClick }: { label: string; value: number | string; sub: string; tone: keyof typeof KARTU_TONE; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="text-left bg-[var(--bg-card)] border border-[var(--border)] rounded-lg px-4 py-3 enabled:hover:border-[var(--accent-blue-border)] disabled:cursor-default"
    >
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
      <div className={`text-2xl font-semibold ${KARTU_TONE[tone]}`}>{typeof value === "number" ? value.toLocaleString("id-ID") : value}</div>
      <div className="text-[11px] text-[var(--text-muted)]">{sub}</div>
    </button>
  );
}

const isBack = (a: PinjamanLogAksi) => a === "KEMBALI" || a === "LUNAS" || a === "BATAL";

// Log Aktivitas: one row per event (made, returned, cleared, cancelled), newest first, 50 per page.
function PinjamanLogTable({ module, aksi, estates, cari, reload, tick = 0 }: { module: string; aksi: string; estates: string; cari: string; reload: number; tick?: number }) {
  const [rows, setRows] = useState<PinjamanLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const pageSize = 50;
  useEffect(() => setPage(1), [module, aksi, estates, cari]);
  const tickDone = useRef(tick);
  useEffect(() => {
    // A background refresh (tick) keeps the rows on screen.
    const diam = tick !== tickDone.current;
    tickDone.current = tick;
    if (!diam) setLoading(true);
    api
      .pinjamanLog({ module, aksi, estates, q: cari, page, pageSize })
      .then((res) => (setRows(res.data), setTotal(res.total)))
      .catch(() => (setRows([]), setTotal(0)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, aksi, estates, cari, page, reload, tick]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const lama = (r: PinjamanLog) => Math.round((Date.parse(r.tanggal_iso) - Date.parse(r.tanggal_pinjam)) / 86400000);

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg">
      <div className="table-scroll">
        <table className="data-table text-sm">
          <thead>
            <tr className="bg-[#d5edc9] text-left text-xs text-[var(--text-primary)]">
              <th className="px-4 py-2.5 whitespace-nowrap">Waktu</th>
              <th className="px-4 py-2.5">Kejadian</th>
              <th className="px-4 py-2.5">Barang</th>
              <th className="px-4 py-2.5 whitespace-nowrap">Dari → Ke</th>
              <th className="px-4 py-2.5 text-right whitespace-nowrap">Jumlah</th>
              <th className="px-4 py-2.5">Keterangan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                  Memuat...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[var(--text-muted)]">
                  Belum ada kejadian.
                </td>
              </tr>
            ) : (
              rows.map((r, i) => {
                // A return goes back the other way.
                const [from, to] = isBack(r.aksi) ? [tujuanPinjaman(r), asalPinjaman(r)] : [asalPinjaman(r), tujuanPinjaman(r)];
                return (
                  <tr key={`${r.pinjaman_id}-${r.aksi}-${r.created_at}-${i}`} className="align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div>{tanggalWaktu(r.tanggal_iso, r.created_at)}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {r.aksi === "TRANSFER" ? "Transfer" : r.jenis === "PRIBADI" ? "Pinjaman Pribadi" : r.jenis === "LUAR" ? "Pinjaman Pihak Luar" : "Pinjaman"} #{r.pinjaman_id}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`text-xs px-2 py-0.5 rounded-full border whitespace-nowrap ${AKSI[r.aksi].cls}`}>{AKSI[r.aksi].label}</span>
                      {r.aksi === "LUNAS" && <div className="text-[11px] text-[var(--text-muted)] mt-1">dipinjam {lama(r)} hari</div>}
                    </td>
                    <td className="col-grow px-4 py-2.5">
                      <div className="font-medium text-[var(--text-primary)]">{r.nama}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {OPNAME_MODULE_LABEL[r.module]}
                        {r.kode !== r.nama && ` · ${r.kode}`}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-medium">
                      {from} <ArrowRight size={12} className="inline text-[var(--text-muted)]" /> {to}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div>
                        {fmtQty(r.qty)} {r.satuan}
                      </div>
                      {(r.aksi === "KEMBALI" || r.aksi === "LUNAS") && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          dari {fmtQty(r.qty_pinjam)} {r.satuan}
                        </div>
                      )}
                    </td>
                    <td className="col-grow px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                      <div>
                        {r.note || "-"} <EvidenceLink id={r.evidence_id} label="foto" />
                      </div>
                      <div className="text-[var(--text-muted)]">oleh {r.oleh || "-"}</div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
        <span>{total.toLocaleString("id-ID")} kejadian</span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1 rounded-md border border-[var(--border)] disabled:opacity-40">
              Sebelumnya
            </button>
            <span>
              {page} / {pages}
            </span>
            <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1 rounded-md border border-[var(--border)] disabled:opacity-40">
              Berikutnya
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg w-full max-w-md shadow-xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">{title}</h3>
            {subtitle && <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function CreatePinjamanModal({
  modules,
  myEstates,
  jenis = "PINJAM",
  initial,
  onClose,
  onSuccess,
}: {
  modules: OpnameModule[];
  myEstates: string[];
  jenis?: "PINJAM" | "TRANSFER";
  // Opened from a Stock Out form (Catat Pinjaman / Transfer there): that module, estate and barang.
  initial?: { module: OpnameModule; dari: string; kode: string; qty?: number; note?: string };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const transfer = jenis === "TRANSFER";
  const [module, setModule] = useState<OpnameModule>(initial?.module ?? modules[0]);
  const [dari, setDari] = useState(initial?.dari ?? myEstates[0] ?? "NILAM");
  const [ke, setKe] = useState(() => ESTATES.find((e) => e !== (myEstates[0] ?? "NILAM"))!);
  // BBM / pupuk / oli have a handful of jenis, picked from a list; Gudang / Klinik barang are searched.
  const jenisModule = module === "BBM" || module === "PUPUK" || module === "OLI";
  const [search, setSearch] = useState(initial && (initial.module === "GUDANG" || initial.module === "KLINIK") ? initial.kode : "");
  const [options, setOptions] = useState<PinjamanBarang[]>([]);
  const [barang, setBarang] = useState<PinjamanBarang | null>(null);
  const [qty, setQty] = useState(initial?.qty ? String(initial.qty).replace(".", ",") : "");
  const [alasan, setAlasan] = useState(initial?.note ?? "");
  const [tanggal, setTanggal] = useState(localToday());
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const evidenceOn = useEvidenceEnabled();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // The barang the form was opened on is picked as soon as the list has it.
  const [wanted, setWanted] = useState(initial?.kode ?? "");
  useEffect(() => {
    if (!wanted) return;
    const hit = options.find((o) => o.kode === wanted);
    if (hit) {
      setBarang(hit);
      setWanted("");
    }
  }, [options, wanted]);

  // Only the lending estate records a loan: "dari" is one of the account's own estates.
  const dariOptions = ESTATES.filter((e) => myEstates.includes(e));
  const keOptions = ESTATES.filter((e) => e !== dari);
  useEffect(() => {
    if (!keOptions.includes(ke)) setKe(keOptions[0] ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dari]);

  useEffect(() => {
    setBarang(null);
    const t = setTimeout(() => {
      api
        .pinjamanBarang(module, dari, search)
        .then(setOptions)
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [module, dari, search]);

  const n = parseNum(qty);
  const isWhole = whole(module, dari, ke);
  const saldoModule = module === "PUPUK" || module === "OLI";

  const submit = async () => {
    setError("");
    if (!ke) return setError(transfer ? "Pilih estate tujuan" : "Pilih estate peminjam");
    if (!barang) return setError(transfer ? "Pilih barang yang dikirim" : "Pilih barang yang dipinjamkan");
    if (!(n > 0)) return setError("Jumlah harus lebih dari 0");
    if (isWhole && !Number.isInteger(n)) return setError("Jumlah harus bilangan bulat");
    if (!saldoModule && n > barang.stok) return setError(`Stok ${dari} hanya ${fmtQty(barang.stok)} ${barang.satuan}`);
    if (!alasan.trim()) return setError(transfer ? "Keterangan wajib diisi" : "Alasan wajib diisi");
    if (evidenceOn && !evidenceId) return setError("Foto bukti wajib diupload");
    setSubmitting(true);
    try {
      await api.createPinjaman({
        evidence_id: evidenceId ?? "",
        module,
        dari,
        ke,
        kode: barang.kode,
        qty: n,
        alasan: alasan.trim(),
        tanggal_iso: tanggal,
        ...(transfer ? { jenis: "TRANSFER" as const } : {}),
      });
      onSuccess();
    } catch (e) {
      setError(errorText(e, transfer ? "Gagal menyimpan transfer" : "Gagal menyimpan pinjaman"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={transfer ? "Kirim ke Estate Lain (Transfer)" : "Catat Pinjaman"}
      subtitle={
        transfer
          ? "Dicatat oleh estate pengirim; stok pengirim berkurang dan stok tujuan langsung bertambah (tidak perlu Stock In lagi)"
          : "Dicatat oleh estate yang meminjamkan; stok kedua estate langsung berubah"
      }
      onClose={onClose}
    >
      <div>
        <label className={labelCls}>Modul</label>
        <select value={module} onChange={(e) => setModule(e.target.value as OpnameModule)} className={inputCls}>
          {modules.map((m) => (
            <option key={m} value={m}>
              {OPNAME_MODULE_LABEL[m]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <div>
          <label className={labelCls}>{transfer ? "Dari estate" : "Dipinjamkan oleh"}</label>
          <select value={dari} onChange={(e) => setDari(e.target.value)} className={inputCls}>
            {dariOptions.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        <ArrowRight size={16} className="mb-2.5 text-[var(--text-muted)]" />
        <div>
          <label className={labelCls}>{transfer ? "Ke estate" : "Dipinjam oleh"}</label>
          <select value={ke} onChange={(e) => setKe(e.target.value)} className={inputCls}>
            {keOptions.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={labelCls}>{jenisModule ? `Jenis (stok ${dari})` : `Barang (stok ${dari})`}</label>
        {jenisModule ? (
          <select value={barang?.kode ?? ""} onChange={(e) => setBarang(options.find((o) => o.kode === e.target.value) ?? null)} className={inputCls}>
            <option value="">-- Pilih jenis --</option>
            {options.map((o) => (
              <option key={o.kode} value={o.kode}>
                {o.nama} · stok {fmtQty(o.stok)} {o.satuan}
              </option>
            ))}
          </select>
        ) : barang ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)] truncate">{barang.nama}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {barang.kode !== barang.nama && `${barang.kode} · `}stok {fmtQty(barang.stok)} {barang.satuan}
              </div>
            </div>
            <button onClick={() => (setBarang(null), setSearch(""))} className="text-xs text-[var(--accent-blue)] hover:underline shrink-0">
              Ganti
            </button>
          </div>
        ) : (
          <>
            {(module === "GUDANG" || module === "KLINIK") && (
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode atau nama..." className={inputCls} />
            )}
            <div className="mt-1 max-h-48 overflow-y-auto rounded-md border border-[var(--border)] divide-y divide-[var(--border)]">
              {options.length === 0 ? (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">Tidak ada stok yang bisa dipinjamkan.</div>
              ) : (
                // In stock first, green; empty / minus red.
                [...options].sort((a, b) => Number(b.stok > 0) - Number(a.stok > 0)).map((o) => (
                  <button
                    key={o.kode}
                    onClick={() => setBarang(o)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--bg-zebra)]"
                  >
                    <span className={`truncate ${o.stok > 0 ? "text-[var(--accent-green)]" : "text-[var(--accent-red)]"}`}>{o.nama}</span>
                    <span className={`text-xs font-medium whitespace-nowrap ${o.stok > 0 ? "text-[var(--accent-green)]" : "text-[var(--accent-red)]"}`}>
                      stok {fmtQty(o.stok)} {o.satuan}
                    </span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Jumlah{barang ? ` (${barang.satuan})` : ""}</label>
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" placeholder={isWhole ? "cth. 10" : "cth. 2,5"} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>{transfer ? "Keterangan" : "Alasan"}</label>
          <input value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder={transfer ? "cth. No. surat / untuk alat CKSL" : "cth. stok habis"} className={inputCls} />
        </div>
      </div>

      <div>
        <label className={labelCls}>{transfer ? "Tanggal" : "Tanggal pinjam"}</label>
        <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
        <p className="text-[11px] text-[var(--text-muted)] mt-1">Hari ini, atau tanggal {transfer ? "barang dikirim" : "barang dipinjam"} kalau dicatat belakangan.</p>
      </div>

      {barang && n > 0 && (
        <p className="text-xs rounded-md px-3 py-2 bg-[var(--bg-zebra)] text-[var(--text-secondary)]">
          Stok {dari} berkurang {fmtQty(n)} {barang.satuan}, stok {ke} bertambah {fmtQty(n)} {barang.satuan}.{" "}
          {transfer ? `${ke} tidak perlu mencatat Stock In lagi.` : `${ke} mengembalikan barang yang sama nanti.`}
        </p>
      )}

      <EvidenceInput value={evidenceId} onChange={setEvidenceId} />

      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

      <button
        onClick={submit}
        disabled={submitting}
        className="w-full py-2.5 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Menyimpan..." : transfer ? "Kirim (Simpan Transfer)" : "Simpan Pinjaman"}
      </button>
    </Modal>
  );
}

function KembaliModal({ loan, batal, onClose, onSuccess }: { loan: Pinjaman; batal: boolean; onClose: () => void; onSuccess: () => void }) {
  const sisa = round3(loan.qty - loan.qty_kembali);
  const [qty, setQty] = useState(String(sisa).replace(".", ","));
  const [note, setNote] = useState("");
  // A return needs its foto bukti; a cancel doesn't.
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const evidenceOn = useEvidenceEnabled();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const n = parseNum(qty);

  const submit = async () => {
    setError("");
    if (!note.trim()) return setError(batal ? "Alasan pembatalan wajib diisi" : "Catatan wajib diisi");
    if (!batal) {
      if (!(n > 0)) return setError("Jumlah harus lebih dari 0");
      if (n > sisa) return setError(`Sisa pinjaman hanya ${fmtQty(sisa)} ${loan.satuan}`);
      if (whole(loan.module, loan.dari_estate, loan.ke_estate) && !Number.isInteger(n)) return setError("Jumlah harus bilangan bulat");
      if (evidenceOn && !evidenceId) return setError("Foto bukti wajib diupload");
    }
    setSubmitting(true);
    try {
      if (batal) await api.batalPinjaman(loan.id, note.trim());
      else await api.kembalikanPinjaman(loan.id, n, note.trim(), evidenceId ?? "");
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={batal ? "Batalkan Pinjaman" : "Kembalikan Pinjaman"}
      subtitle={`#${loan.id} · ${loan.nama} · ${asalPinjaman(loan)} → ${tujuanPinjaman(loan)}`}
      onClose={onClose}
    >
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--text-secondary)]">Sisa pinjaman</span>
        <span className="font-semibold">
          {fmtQty(sisa)} {loan.satuan}
        </span>
      </div>

      {batal ? (
        <p className="text-xs rounded-md px-3 py-2 bg-[var(--accent-amber-bg)] text-[var(--accent-amber)]">
          Semua {fmtQty(sisa)} {loan.satuan} dikembalikan dari {tujuanPinjaman(loan)} ke {asalPinjaman(loan)} dan pinjaman ditandai dibatalkan. Pakai ini kalau pinjaman salah input.
        </p>
      ) : (
        <div>
          <label className={labelCls}>Jumlah dikembalikan ({loan.satuan})</label>
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className={inputCls} />
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {loan.jenis === "LUAR"
              ? `Stok ${loan.dari_estate} bertambah (dikembalikan oleh ${loan.pemberi}). Boleh sebagian; sisanya tetap tercatat.`
              : loan.jenis === "PRIBADI"
              ? `Stok ${loan.ke_estate} berkurang (dikembalikan ke ${loan.pemberi}); tidak dihitung pemakaian. Boleh sebagian; sisanya tetap tercatat.`
              : `Stok ${loan.ke_estate} berkurang dan stok ${loan.dari_estate} bertambah. Boleh sebagian; sisanya tetap tercatat.`}
          </p>
        </div>
      )}

      <div>
        <label className={labelCls}>{batal ? "Alasan pembatalan" : "Catatan"}</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
      </div>

      {!batal && <EvidenceInput value={evidenceId} onChange={setEvidenceId} />}

      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

      <button
        onClick={submit}
        disabled={submitting}
        className={`w-full py-2.5 rounded-md text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 ${batal ? "bg-[var(--accent-red)]" : "bg-[var(--primary)]"}`}
      >
        {submitting ? "Menyimpan..." : batal ? "Batalkan Pinjaman" : "Simpan Pengembalian"}
      </button>
    </Modal>
  );
}

// Ganti Barang: the borrower settles the sisa with another item (Metaprima lent, Trendi WP given back). The lent item
// stays with the borrower and the loan becomes Lunas; with "pindah" ticked the replacement goes from the borrower's
// stock to the lender as a Transfer, unticked (it never was in the borrower's stock) only the note records it.
function GantiBarangModal({ loan, onClose, onSuccess }: { loan: Pinjaman; onClose: () => void; onSuccess: () => void }) {
  const sisa = round3(loan.qty - loan.qty_kembali);
  const [pindah, setPindah] = useState(true);
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<PinjamanBarang[]>([]);
  const [barang, setBarang] = useState<PinjamanBarang | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const evidenceOn = useEvidenceEnabled();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const n = parseNum(qty);

  useEffect(() => {
    const t = setTimeout(() => {
      api
        .pinjamanBarangGanti(loan.id, search, !pindah)
        .then((rows) => setOptions(rows.filter((r) => r.kode !== loan.kode)))
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [loan.id, loan.kode, search, pindah]);
  useEffect(() => setBarang(null), [pindah]);

  const submit = async () => {
    setError("");
    if (!barang) return setError("Pilih barang pengganti");
    if (!(n > 0)) return setError("Jumlah harus lebih dari 0");
    if (pindah && whole(loan.module, loan.ke_estate, loan.dari_estate) && !Number.isInteger(n)) return setError("Jumlah harus bilangan bulat");
    if (pindah && n > barang.stok) return setError(`Stok ${loan.ke_estate} hanya ${fmtQty(barang.stok)} ${barang.satuan}`);
    if (!note.trim()) return setError("Keterangan wajib diisi (mis. nomor surat / persetujuan)");
    if (evidenceOn && !evidenceId) return setError("Foto bukti wajib diupload");
    setSubmitting(true);
    try {
      await api.gantiPinjaman(loan.id, { kode: barang.kode, qty: n, note: note.trim(), pindah, evidence_id: evidenceId ?? "" });
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Ganti Barang" subtitle={`#${loan.id} · ${loan.nama} · ${loan.dari_estate} → ${loan.ke_estate}`} onClose={onClose}>
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--text-secondary)]">Sisa pinjaman</span>
        <span className="font-semibold">
          {fmtQty(sisa)} {loan.satuan} {loan.nama}
        </span>
      </div>
      <p className="text-xs rounded-md px-3 py-2 bg-[var(--accent-amber-bg)] text-[var(--accent-amber)]">
        Sisa pinjaman diganti dengan barang lain: {loan.nama} tetap di {loan.ke_estate} dan pinjaman ditandai Lunas.
      </p>

      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={pindah} onChange={(e) => setPindah(e.target.checked)} className="mt-0.5" />
        <span>
          Kirim barang pengganti dari stok {loan.ke_estate} ke {loan.dari_estate}
          <span className="block text-[11px] text-[var(--text-muted)]">
            {pindah
              ? `Dicatat sebagai Transfer ${loan.ke_estate} → ${loan.dari_estate}: stok ${loan.ke_estate} berkurang, stok ${loan.dari_estate} bertambah.`
              : `Tidak ada stok yang berpindah (mis. barang pengganti ditahan langsung di ${loan.dari_estate}); hanya dicatat di keterangan.`}
          </span>
        </span>
      </label>

      <div>
        <label className={labelCls}>Barang pengganti{pindah ? ` (stok ${loan.ke_estate})` : ""}</label>
        {barang ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)] truncate">{barang.nama}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {barang.kode !== barang.nama && `${barang.kode} · `}stok {loan.ke_estate} {fmtQty(barang.stok)} {barang.satuan}
              </div>
            </div>
            <button onClick={() => (setBarang(null), setSearch(""))} className="text-xs text-[var(--accent-blue)] hover:underline shrink-0">
              Ganti
            </button>
          </div>
        ) : (
          <>
            {(loan.module === "GUDANG" || loan.module === "KLINIK") && (
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode atau nama..." className={inputCls} />
            )}
            <div className="mt-1 max-h-48 overflow-y-auto rounded-md border border-[var(--border)] divide-y divide-[var(--border)]">
              {options.length === 0 ? (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">{pindah ? `Tidak ada stok di ${loan.ke_estate} yang cocok.` : "Tidak ada barang yang cocok."}</div>
              ) : (
                options.map((o) => (
                  <button key={o.kode} onClick={() => setBarang(o)} className="w-full text-left px-3 py-2 text-sm hover:bg-[var(--bg-subtle)]">
                    <span className="font-medium">{o.nama}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {" "}
                      · {o.kode !== o.nama && `${o.kode} · `}stok {fmtQty(o.stok)} {o.satuan}
                    </span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>

      <div>
        <label className={labelCls}>Jumlah barang pengganti{barang ? ` (${barang.satuan})` : ""}</label>
        <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className={inputCls} />
      </div>

      <div>
        <label className={labelCls}>Keterangan</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. surat 603/S.Kel/... disetujui GM" className={inputCls} />
      </div>

      <EvidenceInput value={evidenceId} onChange={setEvidenceId} />

      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

      <button
        onClick={submit}
        disabled={submitting}
        className="w-full py-2.5 rounded-md text-sm font-medium text-white bg-[var(--primary)] hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Menyimpan..." : "Simpan Ganti Barang"}
      </button>
    </Modal>
  );
}

// Edit a transfer (tanggal, jumlah, keterangan): the server takes its rows in both estates out and books them again
// with the new values under the same number - refused, with nothing changed, when the receiving estate already used
// the stock, a stok opname since counted it, or the sending estate hasn't enough.
function EditTransferModal({ loan, onClose, onSuccess }: { loan: Pinjaman; onClose: () => void; onSuccess: () => void }) {
  const [tanggal, setTanggal] = useState(loan.tanggal_iso);
  // In the Indonesian way parseNum reads back: "383.870" (thousands), "1,375" (decimal).
  const [jumlah, setJumlah] = useState(Number(loan.qty).toLocaleString("id-ID", { maximumFractionDigits: 3 }));
  const [ket, setKet] = useState(loan.alasan);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    const qty = parseNum(jumlah);
    if (!tanggal) return setError("Tanggal wajib diisi");
    if (!(qty > 0)) return setError("Jumlah harus lebih dari 0");
    if (!ket.trim()) return setError("Keterangan wajib diisi");
    if (!note.trim()) return setError("Alasan perubahan wajib diisi");
    setSubmitting(true);
    try {
      await api.editTransfer(loan.id, { tanggal_iso: tanggal, qty, alasan: ket.trim(), catatan: note.trim() });
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal mengedit transfer", true));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Edit Transfer" subtitle={`Transfer #${loan.id} · ${loan.nama} · ${loan.dari_estate} → ${loan.ke_estate}`} onClose={onClose}>
      <p className="text-xs rounded-md px-3 py-2 bg-[var(--accent-blue-bg)] text-[var(--accent-blue)]">
        Stok Keluar di {loan.dari_estate} dan Stok Masuk di {loan.ke_estate} ikut berubah sesuai data baru (nomor transfer tetap). Ditolak kalau {loan.ke_estate} sudah
        memakai stoknya, sudah ada stok opname sesudahnya, atau stok {loan.dari_estate} tidak cukup.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Tanggal</label>
          <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Jumlah ({loan.satuan})</label>
          <input inputMode="decimal" value={jumlah} onChange={(e) => setJumlah(e.target.value)} className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>Keterangan</label>
        <input value={ket} onChange={(e) => setKet(e.target.value)} className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Alasan perubahan</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="cth. salah input jumlah" />
      </div>
      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
      <button
        onClick={submit}
        disabled={submitting}
        className="w-full py-2.5 rounded-md text-sm font-medium text-white bg-[var(--primary)] hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Menyimpan..." : "Simpan Perubahan"}
      </button>
    </Modal>
  );
}

// Superuser: a finished loan (Dibatalkan / Lunas) - e.g. a test or a wrong input - removed with all its
// rows in both estates' history; the stock stays as it is (everything lent already came back).
function HapusModal({ loan, onClose, onSuccess }: { loan: Pinjaman; onClose: () => void; onSuccess: () => void }) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    if (!note.trim()) return setError("Alasan penghapusan wajib diisi");
    setSubmitting(true);
    try {
      await api.deletePinjaman(loan.id, note.trim());
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal menghapus pinjaman", true));
    } finally {
      setSubmitting(false);
    }
  };

  const transfer = loan.jenis === "TRANSFER";
  return (
    <Modal title={transfer ? "Hapus Transfer" : "Hapus Pinjaman"} subtitle={`#${loan.id} · ${loan.nama} · ${asalPinjaman(loan)} → ${tujuanPinjaman(loan)}`} onClose={onClose}>
      <p className="text-xs rounded-md px-3 py-2 bg-[var(--accent-red-bg)] text-[var(--accent-red)]">
        {transfer ? "Transfer" : "Pinjaman"} ini beserta semua transaksinya di riwayat {OPNAME_MODULE_LABEL[loan.module]} {loan.jenis === "PRIBADI" ? loan.ke_estate : loan.jenis === "LUAR" ? loan.dari_estate : `${loan.dari_estate} dan ${loan.ke_estate}`} dihapus
        permanen.{" "}
        {transfer
          ? `Stok ${fmtQty(loan.qty)} ${loan.satuan} kembali ke ${loan.dari_estate} (ditolak kalau ${loan.ke_estate} sudah memakainya).`
          : "Stok tidak berubah (barangnya sudah kembali semua)."}
      </p>
      <div>
        <label className={labelCls}>Alasan penghapusan</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="cth. data percobaan" />
      </div>
      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
      <button
        onClick={submit}
        disabled={submitting}
        className="w-full py-2.5 rounded-md text-sm font-medium text-white bg-[var(--accent-red)] hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Menghapus..." : transfer ? "Hapus Transfer" : "Hapus Pinjaman"}
      </button>
    </Modal>
  );
}
