import { useEffect, useMemo, useState, type ReactNode } from "react";
import { tahanTinggiHalaman } from "../components/InventoryTabs";
import { useSearchParams } from "react-router-dom";
import { Banknote, Copy, Droplet, Eye, Fuel, Share2, PackagePlus, Plus, Printer, Receipt, Trash2, Users, X } from "lucide-react";
import { api, errorText, type JualData, type JualKontraktor, type JualNota } from "../lib/api";
import { StatCard } from "../components/StatCard";
import { ActivityLogButton } from "../components/ActivityLogButton";
import { MenuLainnya } from "../components/MenuLainnya";
import { SorotTxBanner } from "../components/SorotTxBanner";
import { btnBiasa, btnHalus, btnUtama } from "../lib/ui";
import { SOROT_ROW, useGulirKeTx, useSorotTx } from "../lib/logRef";
import { printDocument } from "../lib/printTable";
import { KOP_CSS, kopHtml, PERUSAHAAN, PERUSAHAAN_KNS, PERUSAHAAN_WJA } from "../lib/surat";
import { localToday } from "../lib/opname";
import { parseNum } from "../components/BatchGrid";

// Penjualan BBM ke kontraktor: one station per PT (AKSS / WJA / KNS) with its own tank. Petugas makes the notas (the
// price comes from the station's list) and records BBM coming into the tank; admin keuangan sets the prices, records
// payments of TEMPO notas, cancels a nota and corrects the tank's stock (see server/src/app.ts "Penjualan BBM").
const PERUSAHAAN_PT: Record<string, string> = { AKSS: PERUSAHAAN, WJA: PERUSAHAAN_WJA, KNS: PERUSAHAAN_KNS };
const rp = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;
const lt = (n: number) => `${(Math.round(n * 1000) / 1000).toLocaleString("id-ID")} L`;
const tgl = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "-");
const bulanTeks = (b: string) => new Date(`${b}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const umurHari = (iso: string) => Math.max(0, Math.round((Date.parse(`${localToday()}T00:00:00`) - Date.parse(`${iso}T00:00:00`)) / 864e5));
const inputCls = "w-full text-sm rounded-lg border border-[var(--border)] px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25";
const labelCls = "text-xs font-medium text-[var(--text-secondary)] mb-1 block";
type Tab = "nota" | "piutang" | "stok" | "kontraktor" | "harga";

export function PenjualanBbmPage() {
  const [params, setParams] = useSearchParams();
  const [pts, setPts] = useState<string[] | null>(null);
  const [tx, lepasTx] = useSorotTx();
  const pt = pts && pts.length ? (pts.includes(params.get("pt") ?? "") ? params.get("pt")! : pts[0]) : "";
  const pilihPt = (p: string) =>
    setParams(
      (c) => {
        const n = new URLSearchParams(c);
        n.set("pt", p);
        n.delete("tx");
        return n;
      },
      { replace: true }
    );
  const [bulan, setBulan] = useState(localToday().slice(0, 7));
  const [tab, setTab] = useState<Tab>("nota");
  const [data, setData] = useState<JualData | null>(null);
  const [error, setError] = useState("");
  const [muat, setMuat] = useState(0);
  const [modal, setModal] = useState<
    | { kind: "nota" }
    | { kind: "stok"; koreksi: boolean }
    | { kind: "bayar"; nota: JualNota }
    | { kind: "batal"; nota: JualNota }
    | { kind: "lihat"; nota: JualNota }
    | { kind: "kontraktor"; k?: JualKontraktor }
    | { kind: "harga" }
    | null
  >(null);
  const [filterK, setFilterK] = useState<number | null>(null);

  useEffect(() => {
    api.jualPt().then((r) => setPts(r.pt)).catch(() => setPts([]));
  }, []);
  useEffect(() => {
    if (!pt) return;
    api
      .jual(pt, tx ? { bulan, id: tx } : { bulan })
      .then((d) => (setData(d), setError("")))
      .catch((e) => setError(errorText(e, "Gagal memuat penjualan BBM")));
  }, [pt, bulan, muat, tx]);
  useGulirKeTx(tx, data?.nota ?? []);
  const selesai = () => (setModal(null), setMuat((n) => n + 1));

  const notaTampil = useMemo(() => (data?.nota ?? []).filter((n) => filterK === null || n.kontraktor_id === filterK), [data, filterK]);
  const penjualan = (data?.bulanIni ?? []).reduce((a, b) => ({ liter: a.liter + b.liter, rupiah: a.rupiah + b.rupiah, nota: a.nota + b.nota }), { liter: 0, rupiah: 0, nota: 0 });
  const piutang = (data?.piutang ?? []).reduce((a, p) => a + p.sisa, 0);
  const hak = data?.hak ?? { input: false, keuangan: false, hapus: false };
  // Super User: delete, after a confirm; the server says why when it refuses.
  const hapus = async (jenis: "nota" | "stok" | "kontraktor" | "harga", id: number, apa: string) => {
    if (!window.confirm(`Hapus ${apa}? Data ini dihapus permanen dan tidak bisa dikembalikan.`)) return;
    try {
      await api.jualHapus(pt, jenis, id);
      setMuat((n) => n + 1);
    } catch (e) {
      window.alert(errorText(e, "Gagal menghapus"));
    }
  };
  const tHapus = (jenis: "nota" | "stok" | "kontraktor" | "harga", id: number, apa: string) =>
    hak.hapus ? (
      <button onClick={() => hapus(jenis, id, apa)} className={`${btnHalus} text-[var(--accent-red)]`} title="Hapus (Super User)">
        <Trash2 size={14} />
      </button>
    ) : null;

  if (pts && !pts.length) return <div className="text-sm text-[var(--text-secondary)]">Akun ini belum punya akses ke station Penjualan BBM.</div>;

  const cetak = (n: JualNota) => printDocument(notaHtml(pt, n));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Penjualan BBM{pt ? ` - Station ${pt}` : ""}</h1>
          <p className="text-sm text-[var(--text-secondary)]">BBM dari tangki station dijual ke kontraktor · nota, piutang & stok tangki</p>
        </div>
        {pt && (
          <div className="flex flex-wrap items-center gap-2">
            <MenuLainnya>
              {hak.keuangan && (
                <button onClick={() => setModal({ kind: "stok", koreksi: true })} className={btnBiasa}>
                  <Droplet size={16} /> Koreksi Stok Tangki
                </button>
              )}
              <ActivityLogButton key={pt} module="JUALBBM" estate={pt} />
            </MenuLainnya>
            {hak.input && (
              <button onClick={() => setModal({ kind: "stok", koreksi: false })} className={btnBiasa}>
                <PackagePlus size={16} /> BBM Masuk Tangki
              </button>
            )}
            {hak.input && (
              <button onClick={() => setModal({ kind: "nota" })} className={btnUtama}>
                <Receipt size={16} /> Buat Nota
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(pts ?? []).length > 1 &&
          pts!.map((p) => (
            <button
              key={p}
              onClick={() => pilihPt(p)}
              className={`text-sm px-3.5 py-1.5 rounded-full border ${p === pt ? "bg-[var(--primary)] border-[var(--primary)] text-white font-semibold" : "bg-white border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"}`}
            >
              Station {p}
            </button>
          ))}
        <label className="ml-auto inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          Bulan
          <input type="month" value={bulan} max={localToday().slice(0, 7)} onChange={(e) => e.target.value && setBulan(e.target.value)} className="text-sm rounded-lg border border-[var(--border)] px-2.5 py-1.5 bg-white" />
        </label>
      </div>

      {error && <p className="text-sm text-[var(--accent-red)]">{error}</p>}
      {tx && <SorotTxBanner tx={tx} onLepas={lepasTx} ada={!data || data.nota.length > 0} />}

      {data && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            {data.stok.map((s) => (
              <StatCard key={s.jenis_bbm} label={`Stok ${s.jenis_bbm} di tangki`} value={(Math.round(s.liter * 1000) / 1000).toLocaleString("id-ID")} suffix="L" icon={Fuel} tone={s.liter < 0 ? "red" : "blue"} />
            ))}
            <StatCard
              label={`Penjualan ${bulanTeks(bulan)}`}
              value={rp(penjualan.rupiah)}
              icon={Banknote}
              tone="green"
              footer={<div className="text-xs text-[var(--text-secondary)]">{lt(penjualan.liter)} · {penjualan.nota} nota</div>}
            />
            <StatCard
              label="Piutang kontraktor"
              value={rp(piutang)}
              icon={Users}
              tone={piutang > 0 ? "amber" : "green"}
              footer={<div className="text-xs text-[var(--text-secondary)]">{data.piutang.length} kontraktor belum lunas</div>}
            />
          </div>

          <div className="flex gap-1 border-b border-[var(--border)]">
            {(
              [
                ["nota", "Nota Penjualan"],
                ["piutang", "Piutang"],
                ["stok", "Stok Tangki"],
                ["kontraktor", "Kontraktor"],
                ["harga", "Harga"],
              ] as const
            ).filter(([k]) => k !== "harga" || hak.harga).map(([k, l]) => (
              <button
                key={k}
                onClick={() => (tahanTinggiHalaman(), setTab(k))}
                className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${tab === k ? "border-[var(--primary)] text-[var(--primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
              >
                {l}
              </button>
            ))}
          </div>

          {tab === "nota" && (
            <Kartu>
              {filterK !== null && (
                <div className="px-4 py-2 text-sm bg-[var(--bg-subtle)] flex items-center gap-2">
                  Kontraktor: <b>{data.kontraktor.find((k) => k.id === filterK)?.nama}</b>
                  <button onClick={() => setFilterK(null)} className={btnHalus}>
                    <X size={14} /> Semua
                  </button>
                </div>
              )}
              <Tabel head={["Nomor", "Tanggal", "Kontraktor", "Unit", "BBM", "Liter", "Harga", "Total", "Bayar", ""]} kanan={[5, 6, 7]}>
                {notaTampil.map((n) => (
                  <tr key={n.id} id={`tx-${n.id}`} className={`${n.status === "BATAL" ? "opacity-55" : ""} ${n.id === tx ? SOROT_ROW : ""}`}>
                    <td className="font-semibold whitespace-nowrap">{n.nomor}</td>
                    <td className="whitespace-nowrap">{tgl(n.tanggal_iso)}</td>
                    <td>
                      {n.kontraktor}
                      {n.perusahaan && <div className="text-xs text-[var(--text-muted)]">{n.perusahaan}</div>}
                    </td>
                    <td>
                      {n.unit || "-"}
                      {n.hm_km && <div className="text-xs text-[var(--text-muted)]">HM/KM {n.hm_km}</div>}
                    </td>
                    <td>{n.jenis_bbm}</td>
                    <td className="text-right tabular-nums">{lt(n.liter)}</td>
                    <td className="text-right tabular-nums">{rp(n.harga)}</td>
                    <td className="text-right tabular-nums font-semibold">{rp(n.total)}</td>
                    <td className="whitespace-nowrap">
                      <StatusNota n={n} />
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <button onClick={() => setModal({ kind: "lihat", nota: n })} className={btnHalus} title="Lihat nota & bagikan (WA)">
                        <Eye size={14} /> Lihat
                      </button>
                      <button onClick={() => cetak(n)} className={btnHalus} title="Cetak nota">
                        <Printer size={14} />
                      </button>
                      {hak.keuangan && n.status === "BELUM" && (
                        <button onClick={() => setModal({ kind: "bayar", nota: n })} className={btnHalus}>
                          Bayar
                        </button>
                      )}
                      {hak.keuangan && n.status !== "BATAL" && !(n.metode === "TEMPO" && n.dibayar > 0) && (
                        <button onClick={() => setModal({ kind: "batal", nota: n })} className={`${btnHalus} text-[var(--accent-red)]`}>
                          Batal
                        </button>
                      )}
                      {tHapus("nota", n.id, `nota ${n.nomor} (beserta pembayarannya)`)}
                    </td>
                  </tr>
                ))}
                {!notaTampil.length && <Kosong kolom={10} teks={`Belum ada nota di ${bulanTeks(bulan)}.`} />}
              </Tabel>
              <p className="px-4 py-2 text-[11px] text-[var(--text-muted)]">Daftar berisi nota bulan yang dipilih, ditambah nota tempo yang belum lunas dari bulan sebelumnya.</p>
            </Kartu>
          )}

          {tab === "piutang" && (
            <Kartu>
              <Tabel head={["Kontraktor", "Nota belum lunas", "Sisa tagihan", "Nota tertua", ""]} kanan={[1, 2]}>
                {data.piutang.map((p) => (
                  <tr key={p.kontraktor_id}>
                    <td>
                      <b>{p.nama}</b>
                      {p.perusahaan && <div className="text-xs text-[var(--text-muted)]">{p.perusahaan}</div>}
                    </td>
                    <td className="text-right tabular-nums">{p.nota}</td>
                    <td className="text-right tabular-nums font-semibold">{rp(p.sisa)}</td>
                    <td>
                      {tgl(p.tertua)}{" "}
                      <span className={`text-xs ${umurHari(p.tertua) > 60 ? "text-[var(--accent-red)] font-semibold" : umurHari(p.tertua) > 30 ? "text-[var(--accent-amber)]" : "text-[var(--text-muted)]"}`}>
                        ({umurHari(p.tertua)} hari)
                      </span>
                    </td>
                    <td className="text-right">
                      <button onClick={() => (setFilterK(p.kontraktor_id), setTab("nota"))} className={btnHalus}>
                        Lihat nota
                      </button>
                    </td>
                  </tr>
                ))}
                {!data.piutang.length && <Kosong kolom={5} teks="Tidak ada piutang - semua nota sudah lunas." />}
              </Tabel>
            </Kartu>
          )}

          {tab === "stok" && (
            <Kartu>
              <Tabel head={["Tanggal", "BBM", "Jenis", "Liter", "No. DO", "Keterangan", "Oleh", ""]} kanan={[3]}>
                {data.stokLog.map((s) => (
                  <tr key={s.id}>
                    <td className="whitespace-nowrap">{tgl(s.tanggal_iso)}</td>
                    <td>{s.jenis_bbm}</td>
                    <td>{s.tipe === "MASUK" ? "BBM Masuk" : "Koreksi"}</td>
                    <td className={`text-right tabular-nums font-semibold ${s.liter < 0 ? "text-[var(--accent-red)]" : "text-[#15803d]"}`}>
                      {s.liter > 0 ? "+" : ""}
                      {lt(s.liter)}
                    </td>
                    <td>{s.no_do || "-"}</td>
                    <td>{s.keterangan || "-"}</td>
                    <td className="text-[var(--text-secondary)]">{s.oleh}</td>
                    <td className="text-right">{tHapus("stok", s.id, `${s.tipe === "MASUK" ? "BBM masuk" : "koreksi"} ${lt(s.liter)} ${s.jenis_bbm} tanggal ${tgl(s.tanggal_iso)}`)}</td>
                  </tr>
                ))}
                {!data.stokLog.length && <Kosong kolom={8} teks={`Belum ada BBM masuk / koreksi di ${bulanTeks(bulan)}.`} />}
              </Tabel>
              <p className="px-4 py-2 text-[11px] text-[var(--text-muted)]">Stok tangki = BBM masuk + koreksi − liter terjual (nota yang batal tidak dihitung).</p>
            </Kartu>
          )}

          {tab === "kontraktor" && (
            <Kartu
              aksi={
                hak.input && (
                  <button onClick={() => setModal({ kind: "kontraktor" })} className={btnBiasa}>
                    <Plus size={16} /> Tambah Kontraktor
                  </button>
                )
              }
            >
              <Tabel head={["Kontraktor", "Perusahaan", "Kontak", "Sisa tagihan", "Status", ""]} kanan={[3]}>
                {data.kontraktor.map((k) => (
                  <tr key={k.id} className={k.aktif ? "" : "opacity-55"}>
                    <td className="font-semibold">{k.nama}</td>
                    <td>{k.perusahaan || "-"}</td>
                    <td>{k.kontak || "-"}</td>
                    <td className="text-right tabular-nums">{k.sisa ? rp(k.sisa) : "-"}</td>
                    <td>{k.aktif ? "Aktif" : "Nonaktif"}</td>
                    <td className="text-right">
                      {hak.keuangan && (
                        <button onClick={() => setModal({ kind: "kontraktor", k })} className={btnHalus}>
                          Ubah
                        </button>
                      )}
                      {tHapus("kontraktor", k.id, `kontraktor ${k.nama}`)}
                    </td>
                  </tr>
                ))}
                {!data.kontraktor.length && <Kosong kolom={6} teks="Belum ada kontraktor. Tambahkan dulu sebelum membuat nota." />}
              </Tabel>
            </Kartu>
          )}

          {tab === "harga" && hak.harga && (
            <Kartu
              aksi={
                hak.harga && (
                  <button onClick={() => setModal({ kind: "harga" })} className={btnBiasa}>
                    <Banknote size={16} /> Ubah Harga
                  </button>
                )
              }
            >
              <div className="px-4 py-3 flex flex-wrap gap-6 border-b border-[var(--border-soft)]">
                {data.harga.map((h) => (
                  <div key={h.jenis_bbm}>
                    <div className="text-xs text-[var(--text-secondary)]">Harga {h.jenis_bbm} hari ini</div>
                    <div className="text-xl font-bold tabular-nums">{h.harga === null ? <span className="text-[var(--accent-amber)] text-base">Belum diatur</span> : `${rp(h.harga)} / L`}</div>
                  </div>
                ))}
              </div>
              <Tabel head={["Berlaku mulai", "BBM", "Harga / liter", "Diatur oleh", ""]} kanan={[2]}>
                {data.hargaRiwayat.map((h) => (
                  <tr key={h.id}>
                    <td>{tgl(h.berlaku_mulai)}</td>
                    <td>{h.jenis_bbm}</td>
                    <td className="text-right tabular-nums font-semibold">{rp(h.harga)}</td>
                    <td className="text-[var(--text-secondary)]">{h.oleh}</td>
                    <td className="text-right">{tHapus("harga", h.id, `harga ${h.jenis_bbm} ${rp(h.harga)} mulai ${tgl(h.berlaku_mulai)}`)}</td>
                  </tr>
                ))}
                {!data.hargaRiwayat.length && <Kosong kolom={5} teks="Harga belum diatur - nota belum bisa dibuat sampai harga diisi." />}
              </Tabel>
            </Kartu>
          )}
        </>
      )}

      {modal && data && (
        <>
          {modal.kind === "nota" && <NotaModal data={data} onClose={() => setModal(null)} onDone={(n) => (selesai(), n && cetak(n))} />}
          {modal.kind === "stok" && <StokModal data={data} koreksi={modal.koreksi} onClose={() => setModal(null)} onDone={selesai} />}
          {modal.kind === "bayar" && <BayarModal pt={pt} nota={modal.nota} onClose={() => setModal(null)} onDone={selesai} />}
          {modal.kind === "lihat" && <LihatNotaModal pt={pt} nota={modal.nota} onClose={() => setModal(null)} onCetak={() => cetak(modal.nota)} />}
          {modal.kind === "batal" && <BatalModal pt={pt} nota={modal.nota} onClose={() => setModal(null)} onDone={selesai} />}
          {modal.kind === "kontraktor" && <KontraktorModal pt={pt} k={modal.k} onClose={() => setModal(null)} onDone={selesai} />}
          {modal.kind === "harga" && <HargaModal data={data} onClose={() => setModal(null)} onDone={selesai} />}
        </>
      )}
    </div>
  );
}

// ---- pieces ----
function Kartu({ children, aksi }: { children: ReactNode; aksi?: ReactNode }) {
  return (
    <div className="bg-white border border-[var(--border-soft)] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
      {aksi && <div className="px-4 py-2.5 flex justify-end border-b border-[var(--border-soft)]">{aksi}</div>}
      {children}
    </div>
  );
}
function Tabel({ head, kanan = [], children }: { head: string[]; kanan?: number[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="grid-table w-full text-sm [&_td]:px-4 [&_td]:py-2.5 [&_td]:align-top [&_th]:px-4 [&_th]:py-2.5">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={kanan.includes(i) ? "text-right whitespace-nowrap" : "text-left whitespace-nowrap"}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
const Kosong = ({ kolom, teks }: { kolom: number; teks: string }) => (
  <tr>
    <td colSpan={kolom} className="text-center text-[var(--text-muted)] py-8">
      {teks}
    </td>
  </tr>
);
function StatusNota({ n }: { n: JualNota }) {
  if (n.status === "BATAL")
    return (
      <span className="text-xs text-[var(--text-muted)]" title={n.batal_alasan}>
        Batal
      </span>
    );
  if (n.status === "LUNAS") return <span className="text-xs font-semibold text-[#15803d]">{n.metode === "TUNAI" ? "Tunai · lunas" : "Tempo · lunas"}</span>;
  return (
    <span className="text-xs font-semibold text-[var(--accent-amber)]">
      Tempo · sisa {rp(n.total - n.dibayar)}
    </span>
  );
}
function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-3 sm:p-8 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-[var(--border-soft)] flex items-start gap-3">
          <div className="flex-1">
            <div className="text-base font-bold">{title}</div>
            {subtitle && <div className="text-xs text-[var(--text-muted)]">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-subtle)]">
            <X size={18} />
          </button>
        </div>
        <div className="p-5 space-y-3">{children}</div>
      </div>
    </div>
  );
}
function useKirim() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kirim = async (f: () => Promise<unknown>, gagal: string) => {
    setError("");
    setBusy(true);
    try {
      await f();
      return true;
    } catch (e) {
      setError(errorText(e, gagal, true));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, kirim };
}
const Simpan = ({ busy, teks, merah }: { busy: boolean; teks: string; merah?: boolean }) => (
  <button type="submit" disabled={busy} className={`w-full justify-center ${btnUtama} ${merah ? "!bg-[var(--accent-red)]" : ""}`}>
    {busy ? "Menyimpan..." : teks}
  </button>
);

function NotaModal({ data, onClose, onDone }: { data: JualData; onClose: () => void; onDone: (n: JualNota | null) => void }) {
  const aktif = data.kontraktor.filter((k) => k.aktif);
  const [f, setF] = useState({ tanggal_iso: localToday(), kontraktor_id: aktif[0]?.id ?? 0, unit: "", jenis_bbm: data.jenis[0], liter: "", hm_km: "", metode: "TUNAI", catatan: "" });
  const { busy, error, setError, kirim } = useKirim();
  const harga = data.harga.find((h) => h.jenis_bbm === f.jenis_bbm)?.harga ?? null;
  const stok = data.stok.find((s) => s.jenis_bbm === f.jenis_bbm)?.liter ?? 0;
  const liter = parseNum(f.liter);
  const total = harga !== null && liter > 0 ? Math.round(harga * liter) : 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: k === "kontraktor_id" ? Number(e.target.value) : e.target.value }));
  return (
    <Modal title="Buat Nota Penjualan" subtitle={`Station ${data.pt} · harga dari daftar harga station`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!f.kontraktor_id) return setError("Tambahkan / pilih kontraktor dulu");
          if (!(liter > 0)) return setError("Isi jumlah liter");
          let hasil: { id: number; nomor: string } | null = null;
          if (await kirim(async () => (hasil = await api.jualNota(data.pt, { ...f, liter })), "Gagal membuat nota")) {
            const h = hasil as { id: number; nomor: string } | null;
            const k = aktif.find((x) => x.id === f.kontraktor_id);
            onDone(
              h && k && harga !== null
                ? {
                    id: h.id,
                    nomor: h.nomor,
                    tanggal_iso: f.tanggal_iso,
                    kontraktor_id: k.id,
                    kontraktor: k.nama,
                    perusahaan: k.perusahaan,
                    unit: f.unit,
                    jenis_bbm: f.jenis_bbm,
                    liter,
                    hm_km: f.hm_km,
                    harga,
                    total: Math.round(harga * liter * 100) / 100,
                    metode: f.metode as "TUNAI" | "TEMPO",
                    dibayar: f.metode === "TUNAI" ? total : 0,
                    status: f.metode === "TUNAI" ? "LUNAS" : "BELUM",
                    catatan: f.catatan,
                    batal_alasan: "",
                    oleh: "",
                    created_at: "",
                    bayar: [],
                  }
                : null
            );
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Tanggal</label>
            <input type="date" value={f.tanggal_iso} max={localToday()} onChange={set("tanggal_iso")} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Jenis BBM</label>
            <select value={f.jenis_bbm} onChange={set("jenis_bbm")} className={inputCls}>
              {data.jenis.map((j) => (
                <option key={j}>{j}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className={labelCls}>Kontraktor</label>
          <select value={f.kontraktor_id} onChange={set("kontraktor_id")} className={inputCls}>
            {!aktif.length && <option value={0}>Belum ada kontraktor - tambahkan di tab Kontraktor</option>}
            {aktif.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
                {k.perusahaan ? ` (${k.perusahaan})` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Unit / No. Polisi</label>
            <input value={f.unit} onChange={set("unit")} className={inputCls} placeholder="cth. DT 12 / KH 1234 XX" />
          </div>
          <div>
            <label className={labelCls}>HM / KM</label>
            <input value={f.hm_km} onChange={set("hm_km")} className={inputCls} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Liter</label>
            <input inputMode="decimal" value={f.liter} onChange={set("liter")} className={inputCls} placeholder="0" />
            <div className={`text-[11px] mt-1 ${liter > stok ? "text-[var(--accent-red)] font-semibold" : "text-[var(--text-muted)]"}`}>Stok tangki {lt(stok)}</div>
          </div>
          <div>
            <label className={labelCls}>Cara bayar</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(["TUNAI", "TEMPO"] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setF((x) => ({ ...x, metode: m }))}
                  className={`py-2 rounded-lg text-sm border ${f.metode === m ? "bg-[var(--primary)] border-[var(--primary)] text-white font-semibold" : "border-[var(--border)] bg-white"}`}
                >
                  {m === "TUNAI" ? "Tunai" : "Tempo"}
                </button>
              ))}
            </div>
            <div className="text-[11px] mt-1 text-[var(--text-muted)]">{f.metode === "TUNAI" ? "Dibayar saat pengisian (langsung lunas)" : "Masuk piutang, dibayar kemudian"}</div>
          </div>
        </div>
        <div>
          <label className={labelCls}>Catatan</label>
          <input value={f.catatan} onChange={set("catatan")} className={inputCls} />
        </div>
        <div className="rounded-lg bg-[var(--bg-subtle)] px-4 py-3 flex items-baseline justify-between">
          <span className="text-sm text-[var(--text-secondary)]">{harga === null ? "Harga belum diatur" : `${rp(harga)} / L`}</span>
          <span className="text-xl font-bold tabular-nums">{rp(total)}</span>
        </div>
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks="Simpan & Cetak Nota" />
      </form>
    </Modal>
  );
}

function StokModal({ data, koreksi, onClose, onDone }: { data: JualData; koreksi: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ tanggal_iso: localToday(), jenis_bbm: data.jenis[0], angka: "", no_do: "", keterangan: "" });
  const { busy, error, setError, kirim } = useKirim();
  const stok = data.stok.find((s) => s.jenis_bbm === f.jenis_bbm)?.liter ?? 0;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal title={koreksi ? "Koreksi Stok Tangki" : "BBM Masuk Tangki"} subtitle={`Station ${data.pt}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = parseNum(f.angka);
          if (!(n >= 0) || (!koreksi && !(n > 0))) return setError(koreksi ? "Isi stok fisik (hasil sounding)" : "Isi jumlah liter");
          if (koreksi && !f.keterangan.trim()) return setError("Alasan koreksi wajib diisi");
          if (await kirim(() => api.jualStok(data.pt, { ...f, tipe: koreksi ? "KOREKSI" : "MASUK", liter: n, stok_fisik: n }), "Gagal menyimpan")) onDone();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Tanggal</label>
            <input type="date" value={f.tanggal_iso} max={localToday()} onChange={set("tanggal_iso")} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Jenis BBM</label>
            <select value={f.jenis_bbm} onChange={set("jenis_bbm")} className={inputCls}>
              {data.jenis.map((j) => (
                <option key={j}>{j}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className={labelCls}>{koreksi ? "Stok fisik di tangki (liter)" : "Liter masuk"}</label>
          <input inputMode="decimal" value={f.angka} onChange={set("angka")} className={inputCls} />
          <div className="text-[11px] mt-1 text-[var(--text-muted)]">Stok sistem sekarang {lt(stok)}</div>
        </div>
        {!koreksi && (
          <div>
            <label className={labelCls}>No. DO / SPB</label>
            <input value={f.no_do} onChange={set("no_do")} className={inputCls} />
          </div>
        )}
        <div>
          <label className={labelCls}>{koreksi ? "Alasan koreksi" : "Keterangan"}</label>
          <input value={f.keterangan} onChange={set("keterangan")} className={inputCls} placeholder={koreksi ? "cth. hasil sounding tangki akhir bulan" : ""} />
        </div>
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks={koreksi ? "Simpan Koreksi" : "Simpan BBM Masuk"} />
      </form>
    </Modal>
  );
}

function BayarModal({ pt, nota, onClose, onDone }: { pt: string; nota: JualNota; onClose: () => void; onDone: () => void }) {
  const sisa = Math.round((nota.total - nota.dibayar) * 100) / 100;
  const [f, setF] = useState({ tanggal_iso: localToday(), jumlah: sisa.toLocaleString("id-ID"), cara: "TRANSFER", catatan: "" });
  const { busy, error, setError, kirim } = useKirim();
  return (
    <Modal title="Catat Pembayaran" subtitle={`${nota.nomor} · ${nota.kontraktor} · sisa ${rp(sisa)}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const j = parseNum(f.jumlah);
          if (!(j > 0)) return setError("Isi jumlah pembayaran");
          if (await kirim(() => api.jualBayar(pt, nota.id, { ...f, jumlah: j }), "Gagal mencatat pembayaran")) onDone();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Tanggal bayar</label>
            <input type="date" value={f.tanggal_iso} max={localToday()} onChange={(e) => setF((x) => ({ ...x, tanggal_iso: e.target.value }))} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Jumlah (Rp)</label>
            <input inputMode="decimal" value={f.jumlah} onChange={(e) => setF((x) => ({ ...x, jumlah: e.target.value }))} className={inputCls} />
          </div>
        </div>
        <div>
          <label className={labelCls}>Cara</label>
          <select value={f.cara} onChange={(e) => setF((x) => ({ ...x, cara: e.target.value }))} className={inputCls}>
            <option value="TRANSFER">Transfer</option>
            <option value="TUNAI">Tunai</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Catatan</label>
          <input value={f.catatan} onChange={(e) => setF((x) => ({ ...x, catatan: e.target.value }))} className={inputCls} placeholder="cth. no. bukti transfer" />
        </div>
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks="Simpan Pembayaran" />
      </form>
    </Modal>
  );
}

function BatalModal({ pt, nota, onClose, onDone }: { pt: string; nota: JualNota; onClose: () => void; onDone: () => void }) {
  const [alasan, setAlasan] = useState("");
  const { busy, error, setError, kirim } = useKirim();
  return (
    <Modal title="Batalkan Nota" subtitle={`${nota.nomor} · ${nota.kontraktor} · ${lt(nota.liter)} ${nota.jenis_bbm}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!alasan.trim()) return setError("Alasan pembatalan wajib diisi");
          if (await kirim(() => api.jualBatal(pt, nota.id, alasan.trim()), "Gagal membatalkan nota")) onDone();
        }}
      >
        <p className="text-xs rounded-lg px-3 py-2 bg-[var(--accent-red-bg)] text-[var(--accent-red)]">
          Nota tetap tercatat dengan status Batal, dan {lt(nota.liter)} {nota.jenis_bbm} kembali ke stok tangki.
        </p>
        <div>
          <label className={labelCls}>Alasan pembatalan</label>
          <input value={alasan} onChange={(e) => setAlasan(e.target.value)} className={inputCls} placeholder="cth. salah input liter" />
        </div>
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks="Batalkan Nota" merah />
      </form>
    </Modal>
  );
}

function KontraktorModal({ pt, k, onClose, onDone }: { pt: string; k?: JualKontraktor; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ nama: k?.nama ?? "", perusahaan: k?.perusahaan ?? "", kontak: k?.kontak ?? "", catatan: k?.catatan ?? "", aktif: k?.aktif ?? true });
  const { busy, error, setError, kirim } = useKirim();
  const set = (key: "nama" | "perusahaan" | "kontak" | "catatan") => (e: { target: { value: string } }) => setF((x) => ({ ...x, [key]: e.target.value }));
  return (
    <Modal title={k ? "Ubah Kontraktor" : "Tambah Kontraktor"} subtitle={`Station ${pt}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!f.nama.trim()) return setError("Nama kontraktor wajib diisi");
          if (await kirim(() => (k ? api.jualKontraktorUbah(pt, k.id, f) : api.jualKontraktor(pt, f)), "Gagal menyimpan kontraktor")) onDone();
        }}
      >
        <div>
          <label className={labelCls}>Nama kontraktor</label>
          <input value={f.nama} onChange={set("nama")} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Perusahaan</label>
            <input value={f.perusahaan} onChange={set("perusahaan")} className={inputCls} placeholder="cth. CV Maju Jaya" />
          </div>
          <div>
            <label className={labelCls}>Kontak</label>
            <input value={f.kontak} onChange={set("kontak")} className={inputCls} placeholder="No. HP" />
          </div>
        </div>
        <div>
          <label className={labelCls}>Catatan</label>
          <input value={f.catatan} onChange={set("catatan")} className={inputCls} />
        </div>
        {k && (
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.aktif} onChange={(e) => setF((x) => ({ ...x, aktif: e.target.checked }))} /> Aktif (bisa dipilih di nota baru)
          </label>
        )}
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks="Simpan Kontraktor" />
      </form>
    </Modal>
  );
}

function HargaModal({ data, onClose, onDone }: { data: JualData; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ jenis_bbm: data.jenis[0], harga: "", berlaku_mulai: localToday() });
  const { busy, error, setError, kirim } = useKirim();
  const sekarang = data.harga.find((h) => h.jenis_bbm === f.jenis_bbm)?.harga ?? null;
  return (
    <Modal title="Ubah Harga Jual" subtitle={`Station ${data.pt} · nota sebelum tanggal berlaku tetap memakai harga lamanya`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const h = parseNum(f.harga);
          if (!(h > 0)) return setError("Isi harga per liter");
          if (await kirim(() => api.jualHarga(data.pt, { ...f, harga: h }), "Gagal menyimpan harga")) onDone();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Jenis BBM</label>
            <select value={f.jenis_bbm} onChange={(e) => setF((x) => ({ ...x, jenis_bbm: e.target.value }))} className={inputCls}>
              {data.jenis.map((j) => (
                <option key={j}>{j}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Berlaku mulai</label>
            <input type="date" value={f.berlaku_mulai} onChange={(e) => setF((x) => ({ ...x, berlaku_mulai: e.target.value }))} className={inputCls} />
          </div>
        </div>
        <div>
          <label className={labelCls}>Harga per liter (Rp)</label>
          <input inputMode="decimal" value={f.harga} onChange={(e) => setF((x) => ({ ...x, harga: e.target.value }))} className={inputCls} placeholder="cth. 7.500" />
          <div className="text-[11px] mt-1 text-[var(--text-muted)]">Harga sekarang: {sekarang === null ? "belum diatur" : `${rp(sekarang)} / L`}</div>
        </div>
        {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        <Simpan busy={busy} teks="Simpan Harga" />
      </form>
    </Modal>
  );
}

// The nota as plain text for WhatsApp (*bold* is WA markup).
function notaTeks(pt: string, n: JualNota) {
  const status = n.status === "BATAL" ? "BATAL" : n.metode === "TUNAI" ? "TUNAI - LUNAS" : n.status === "LUNAS" ? "TEMPO - LUNAS" : `TEMPO - sisa ${rp(n.total - n.dibayar)}`;
  return [
    `*NOTA PENJUALAN BBM*`,
    `${PERUSAHAAN_PT[pt] ?? PERUSAHAAN} - Station ${pt}`.trim(),
    `No. ${n.nomor}`,
    ``,
    `Tanggal    : ${tgl(n.tanggal_iso)}`,
    `Kontraktor : ${n.kontraktor}${n.perusahaan ? ` (${n.perusahaan})` : ""}`,
    `Unit       : ${n.unit || "-"}${n.hm_km ? ` · HM/KM ${n.hm_km}` : ""}`,
    `BBM        : ${n.jenis_bbm}`,
    `Jumlah     : ${lt(n.liter)} × ${rp(n.harga)}`,
    ``,
    `*TOTAL : ${rp(n.total)}*`,
    `Status : ${status}`,
    ...(n.catatan ? [`Catatan: ${n.catatan}`] : []),
    ``,
    `Petugas: ${n.oleh}`,
  ].join("\n");
}

function LihatNotaModal({ pt, nota, onClose, onCetak }: { pt: string; nota: JualNota; onClose: () => void; onCetak: () => void }) {
  const teks = notaTeks(pt, nota);
  const [disalin, setDisalin] = useState(false);
  const salin = async () => {
    try {
      await navigator.clipboard.writeText(teks);
    } catch {
      const t = document.createElement("textarea");
      t.value = teks;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setDisalin(true);
    setTimeout(() => setDisalin(false), 2000);
  };
  const bagikan = () => (navigator.share ? navigator.share({ title: nota.nomor, text: teks }).catch(() => {}) : salin());
  return (
    <Modal title="Lihat Nota" subtitle={nota.nomor} onClose={onClose}>
      <div className="p-4 space-y-3">
        <iframe title="Nota" srcDoc={notaHtml(pt, nota)} className="w-full h-[420px] rounded-lg border border-[var(--border)] bg-white" />
        <div>
          <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">Teks untuk WhatsApp / pesan</div>
          <pre className="text-xs whitespace-pre-wrap bg-[var(--bg-subtle)] rounded-lg p-3 max-h-48 overflow-auto font-mono">{teks}</pre>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button onClick={onCetak} className={btnBiasa}>
            <Printer size={16} /> Cetak / PDF
          </button>
          <button onClick={salin} className={btnBiasa}>
            <Copy size={16} /> {disalin ? "Tersalin ✓" : "Salin Teks"}
          </button>
          <a href={`https://wa.me/?text=${encodeURIComponent(teks)}`} target="_blank" rel="noreferrer" className={btnUtama}>
            <Share2 size={16} /> Kirim WA
          </a>
          {"share" in navigator && (
            <button onClick={bagikan} className={btnBiasa}>
              <Share2 size={16} /> Bagikan…
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

// The printed nota: the PT's letterhead, the sale, and two signature boxes.
function notaHtml(pt: string, n: JualNota) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const info = (a: string, b: string) => `<div class="i"><span>${esc(a)}</span><b>${esc(b)}</b></div>`;
  const tunai = n.metode === "TUNAI";
  const batal = n.status === "BATAL";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(n.nomor)}</title><style>
    @page { size: A5 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, "Segoe UI", Roboto, sans-serif; color: #1a2634; font-size: 9.5pt; margin: 0; position: relative; }
    ${KOP_CSS}
    .head { display: flex; justify-content: space-between; align-items: flex-end; margin: 12px 0 10px; }
    h1 { font-size: 14pt; margin: 0; letter-spacing: .06em; }
    .no { color: #5b6b7c; font-size: 9pt; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .badge { border: 1.5px solid; border-radius: 4px; padding: 3px 10px; font-weight: 700; font-size: 9pt; letter-spacing: .05em; }
    .lunas { color: #15803d; } .tempo { color: #b45309; } .batal { color: #b91c1c; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; background: #f4f6f8; border-radius: 6px; padding: 9px 12px; }
    .i span { display: block; font-size: 7.5pt; color: #5b6b7c; text-transform: uppercase; letter-spacing: .05em; }
    .i b { font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-variant-numeric: tabular-nums; }
    th { background: #1a2634; color: #fff; font-size: 8pt; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; padding: 6px 8px; text-align: left; }
    td { padding: 8px; border-bottom: 1px solid #dde3e9; }
    .r { text-align: right; }
    .tot { display: flex; justify-content: flex-end; margin-top: 8px; }
    .tot div { min-width: 55%; border-top: 2px solid #1a2634; padding-top: 6px; display: flex; justify-content: space-between; font-size: 12pt; font-weight: 700; }
    .cat { margin-top: 10px; font-size: 8.5pt; color: #5b6b7c; }
    .ttd { display: flex; gap: 24px; margin-top: 26px; text-align: center; font-size: 9pt; }
    .ttd div { flex: 1; } .ttd span { display: block; height: 52px; }
    .ttd b { display: block; border-top: 1px solid #1a2634; padding-top: 3px; font-weight: 600; min-height: 1.4em; }
    .foot { margin-top: 18px; font-size: 7.5pt; color: #8a97a5; text-align: center; }
    .wm { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 60pt; font-weight: 800; color: rgba(185,28,28,.12); transform: rotate(-20deg); }
  </style></head><body>
    ${kopHtml(PERUSAHAAN_PT[pt] ?? PERUSAHAAN, `Station BBM ${pt}`)}
    ${batal ? `<div class="wm">BATAL</div>` : ""}
    <div class="head">
      <div><h1>NOTA PENJUALAN BBM</h1><div class="no">No. ${esc(n.nomor)}</div></div>
      <div class="badge ${batal ? "batal" : tunai ? "lunas" : "tempo"}">${batal ? "BATAL" : tunai ? "TUNAI · LUNAS" : "TEMPO"}</div>
    </div>
    <div class="grid">
      ${info("Tanggal", tgl(n.tanggal_iso))}
      ${info("Kontraktor", n.kontraktor + (n.perusahaan ? ` (${n.perusahaan})` : ""))}
      ${info("Unit / No. Polisi", n.unit || "-")}
      ${info("HM / KM", n.hm_km || "-")}
    </div>
    <table>
      <thead><tr><th>Uraian</th><th class="r">Jumlah</th><th class="r">Harga / L</th><th class="r">Subtotal</th></tr></thead>
      <tbody><tr><td><b>${esc(n.jenis_bbm)}</b></td><td class="r">${esc(lt(n.liter))}</td><td class="r">${esc(rp(n.harga))}</td><td class="r">${esc(rp(n.total))}</td></tr></tbody>
    </table>
    <div class="tot"><div><span>TOTAL</span><span>${esc(rp(n.total))}</span></div></div>
    ${n.catatan ? `<div class="cat">Catatan: ${esc(n.catatan)}</div>` : ""}
    <div class="ttd">
      <div>Petugas Station<span></span><b>${esc(n.oleh || "")}</b></div>
      <div>Penerima / Kontraktor<span></span><b>${esc(n.kontraktor)}</b></div>
    </div>
    <div class="foot">${tunai ? "Dibayar tunai saat pengisian." : "Pembayaran tempo - nota ini merupakan bukti piutang."} Dicetak dari sistem Agro Barokah.</div>
  </body></html>`;
}
