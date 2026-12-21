import { useEffect, useState } from "react";
import { Check, CircleDashed, FileImage, PenLine, UserCheck, X } from "lucide-react";
import { Link } from "react-router-dom";
import { api, errorText, type Opname, type OpnameTtd, type OpnameTtdSaya as TtdSayaRow, type OpnameTtdSlot } from "../lib/api";
import { SignaturePad } from "./SignaturePad";
import { EvidenceInput, EvidenceLink, useEvidenceEnabled } from "./EvidenceInput";
import { OPNAME_MODULE_LABEL, isoDisplay, when } from "../lib/opname";
import { usePersetujuan } from "../hooks/usePersetujuan";

// Tanda tangan of the Berita Acara Stok Opname: who of the tim penghitung, saksi and pemegang gudang signed (and how),
// who not yet, and the approval. Signed once the opname is submitted: with one's own account, drawn on the screen
// (recorded by whoever does the opname), or the photo of the paper signed by hand.
const btnSm = "inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md disabled:opacity-50";
export const caraTtd = (t: OpnameTtd) =>
  t.cara === "AKUN" ? "dengan akun" : t.cara === "KERTAS" ? `di kertas (upload ${t.input_nama ?? "-"})` : `di layar (dicatat ${t.input_nama ?? "-"})`;
// The stamp on the print for a box not drawn on the screen.
export const capTtd = (t: OpnameTtd) =>
  t.cara === "KERTAS" ? `DITANDATANGANI DI KERTAS\n(foto terlampir di aplikasi)` : `DITANDATANGANI SECARA ELEKTRONIK\n${when(t.at)}`;

export function OpnameTtdPanel({ opname, slots, onChanged }: { opname: Opname; slots: OpnameTtdSlot[]; onChanged: () => Promise<void> | void }) {
  const [buka, setBuka] = useState("");
  const [kertas, setKertas] = useState(false);
  const [error, setError] = useState("");
  if (!slots.length) return null;
  const sudah = slots.filter((s) => s.ttd).length;
  const terbuka = opname.status === "SUBMITTED" || opname.status === "APPROVED";
  const bisaKertas = slots.some((s) => s.bisa.kertas);
  const disetujui = opname.status === "APPROVED";
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)]">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-[var(--border)]">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Tanda tangan Berita Acara</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full ${sudah === slots.length ? "bg-[var(--accent-green-bg)] text-[var(--accent-green)]" : "bg-[var(--accent-amber-bg)] text-[var(--accent-amber)]"}`}>
          {sudah} dari {slots.length} sudah tanda tangan
        </span>
        {!terbuka && opname.status === "DRAFT" && <span className="text-xs text-[var(--text-muted)]">Tanda tangan dibuka setelah opname diajukan.</span>}
        {bisaKertas && (
          <button onClick={() => setKertas(true)} className={`${btnSm} ml-auto border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]`}>
            <FileImage size={14} /> Upload foto BA bertanda tangan
          </button>
        )}
      </div>
      {error && <p className="px-4 pt-2 text-xs text-[var(--accent-red)]">{error}</p>}
      <div className="divide-y divide-[var(--border)]">
        {slots.map((s) => (
          <Kotak
            key={s.kunci}
            opnameId={opname.id}
            slot={s}
            buka={buka === s.kunci}
            onBuka={() => setBuka(buka === s.kunci ? "" : s.kunci)}
            onDone={async () => {
              setBuka("");
              setError("");
              await onChanged();
            }}
            onError={setError}
          />
        ))}
        <div className="flex items-center gap-3 px-4 py-2.5">
          {disetujui ? <Check size={16} className="text-[var(--accent-green)] shrink-0" /> : <CircleDashed size={16} className="text-[var(--text-muted)] shrink-0" />}
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-[var(--text-primary)]">Disetujui</div>
            <div className="text-xs text-[var(--text-secondary)]">
              {disetujui
                ? `${opname.approved_by_nama ?? "-"} · disetujui di aplikasi · ${when(opname.approved_at)}`
                : `${opname.pihak && "penyetuju" in opname.pihak ? opname.pihak.penyetuju.nama || "-" : "-"} · ${opname.status === "SUBMITTED" ? "menunggu approval" : opname.status === "BATAL" ? "dibatalkan" : "belum diajukan"}`}
            </div>
          </div>
        </div>
      </div>
      {kertas && (
        <KertasModal
          opnameId={opname.id}
          slots={slots.filter((s) => s.bisa.kertas)}
          onClose={() => setKertas(false)}
          onDone={async () => {
            setKertas(false);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}

function Kotak({
  opnameId,
  slot: s,
  buka,
  onBuka,
  onDone,
  onError,
}: {
  opnameId: number;
  slot: OpnameTtdSlot;
  buka: boolean;
  onBuka: () => void;
  onDone: () => Promise<void>;
  onError: (e: string) => void;
}) {
  const [gambar, setGambar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = s.ttd;
  const jalan = async (f: () => Promise<unknown>, gagal: string) => {
    setBusy(true);
    onError("");
    try {
      await f();
      await onDone();
    } catch (e) {
      onError(errorText(e, gagal));
    } finally {
      setBusy(false);
    }
  };
  const akun = () => jalan(() => api.opnameTtd(opnameId, { slot: s.kunci, cara: "AKUN" }), "Gagal menyimpan tanda tangan");
  const layar = () => gambar && jalan(() => api.opnameTtd(opnameId, { slot: s.kunci, cara: "LAYAR", gambar }), "Gagal menyimpan tanda tangan");
  const kosongkan = () =>
    t && window.confirm(`Kosongkan tanda tangan ${t.nama} (${s.label})? Setelah itu kotak ini bisa ditandatangani lagi.`) && jalan(() => api.opnameTtdKosongkan(opnameId, s.kunci), "Gagal mengosongkan");
  return (
    <div className="px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        {t ? <Check size={16} className="text-[var(--accent-green)] shrink-0" /> : <CircleDashed size={16} className="text-[var(--text-muted)] shrink-0" />}
        <div className="flex-1 min-w-[200px]">
          <div className="text-sm font-medium text-[var(--text-primary)]">
            {s.label} <span className="font-normal text-[var(--text-secondary)]">· {s.nama}{s.jabatan ? ` (${s.jabatan})` : ""}</span>
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            {t ? (
              <>
                <span className="text-[var(--accent-green)] font-medium">Sudah</span> · {caraTtd(t)} · {when(t.at)}
                {(t.fotos ?? []).map((f, i) => (
                  <span key={f}>
                    {" · "}
                    <EvidenceLink id={f} label={(t.fotos?.length ?? 0) > 1 ? `foto hal ${i + 1}` : "foto BA"} />
                  </span>
                ))}
              </>
            ) : (
              <>
                <span className="text-[var(--accent-amber)] font-medium">Belum</span>
                {s.ditunjuk ? ` · lewat akun ${s.ditunjuk.nama} (menu Persetujuan)` : ""}
              </>
            )}
          </div>
        </div>
        {t?.gambar && <img src={t.gambar} alt="" className="h-9 max-w-[120px] object-contain" />}
        <div className="flex flex-wrap gap-1.5">
          {s.bisa.akun && (
            <button onClick={akun} disabled={busy} className={`${btnSm} bg-[var(--primary)] text-white hover:opacity-90`}>
              <UserCheck size={14} /> {busy ? "Menyimpan..." : "Tanda tangan dengan akun saya"}
            </button>
          )}
          {s.bisa.layar && (
            <button onClick={onBuka} disabled={busy} className={`${btnSm} border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]`}>
              <PenLine size={14} /> {buka ? "Tutup" : "Tanda tangan di layar"}
            </button>
          )}
          {s.bisa.kosongkan && (
            <button onClick={kosongkan} disabled={busy} className={`${btnSm} text-[var(--accent-red)] hover:underline`}>
              Kosongkan
            </button>
          )}
        </div>
      </div>
      {buka && s.bisa.layar && (
        <div className="mt-2 ml-7 space-y-2 max-w-lg">
          <p className="text-xs text-[var(--text-secondary)]">
            {s.nama} tanda tangan di kotak ini (di HP / tablet dengan jari, di PC dengan mouse).
          </p>
          <SignaturePad onChange={setGambar} />
          <div className="flex justify-end">
            <button onClick={layar} disabled={busy || !gambar} className={`${btnSm} bg-[var(--primary)] text-white hover:opacity-90`}>
              <PenLine size={14} /> {busy ? "Menyimpan..." : "Simpan tanda tangan"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// The BA printed and signed by hand: its photos (every page) and who signed on it.
function KertasModal({ opnameId, slots, onClose, onDone }: { opnameId: number; slots: OpnameTtdSlot[]; onClose: () => void; onDone: () => Promise<void> }) {
  const fotoAktif = useEvidenceEnabled();
  const [fotos, setFotos] = useState<string[]>([]);
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(slots.map((s) => s.kunci)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const simpan = async () => {
    if (!fotos.length) return setError("Upload foto berita acara yang sudah ditandatangani (semua halaman)");
    if (!pilih.size) return setError("Centang siapa saja yang sudah tanda tangan di kertas");
    setBusy(true);
    setError("");
    try {
      await api.opnameTtdKertas(opnameId, { slots: [...pilih], evidence_ids: fotos });
      await onDone();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[var(--bg-card)] rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div className="flex-1">
            <h3 className="font-semibold text-[var(--text-primary)]">Upload foto BA bertanda tangan</h3>
            <p className="text-xs text-[var(--text-muted)]">Berita acara yang dicetak (Cetak) dan ditandatangani di kertas.</p>
          </div>
          <button onClick={onClose} title="Tutup" className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">1. Foto berita acara ({fotos.length} halaman)</p>
            {!fotoAktif ? (
              <p className="text-xs text-[var(--accent-red)]">Penyimpanan foto belum aktif, berita acara belum bisa diupload.</p>
            ) : (
              <div className="flex flex-wrap items-start gap-3">
                {fotos.map((f, i) => (
                  <span key={f} className="inline-flex items-center gap-1 text-xs rounded border border-[var(--border)] bg-white px-2 py-1">
                    <EvidenceLink id={f} label={`Halaman ${i + 1}`} />
                    <button onClick={() => setFotos((x) => x.filter((y) => y !== f))} title="Hapus halaman ini" className="text-[var(--text-muted)] hover:text-[var(--accent-red)]">
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {fotos.length < 10 && (
                  <div className="min-w-[220px]">
                    <EvidenceInput key={fotos.length} value={null} onChange={(id) => id && setFotos((x) => (x.includes(id) ? x : [...x, id]))} label={fotos.length ? "Tambah halaman" : "Foto halaman 1"} />
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">2. Yang sudah tanda tangan di kertas</p>
            <div className="space-y-1">
              {slots.map((s) => (
                <label key={s.kunci} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={pilih.has(s.kunci)}
                    onChange={(e) =>
                      setPilih((x) => {
                        const n = new Set(x);
                        if (e.target.checked) n.add(s.kunci);
                        else n.delete(s.kunci);
                        return n;
                      })
                    }
                  />
                  <span>
                    {s.label} · <b className="font-medium">{s.nama}</b>
                    {s.jabatan ? <span className="text-[var(--text-muted)]"> ({s.jabatan})</span> : null}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-1">Yang tidak dicentang tetap bisa tanda tangan di aplikasi.</p>
          </div>
          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={`${btnSm} border border-[var(--border)] text-[var(--text-secondary)]`}>
              Batal
            </button>
            <button onClick={simpan} disabled={busy || !fotoAktif} className={`${btnSm} bg-[var(--primary)] text-white hover:opacity-90`}>
              {busy ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// On Persetujuan: the stok opnames naming this account as tim / saksi / pemegang gudang, waiting for its signature.
export function OpnameTtdSaya() {
  const [rows, setRows] = useState<TtdSayaRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const refreshJumlah = usePersetujuan((s) => s.refresh);
  const load = () =>
    api
      .opnameTtdSaya()
      .then((r) => setRows(r.data))
      .catch((e) => (setRows([]), setError(errorText(e, "Gagal memuat stok opname"))));
  useEffect(() => {
    load();
  }, []);
  const tandaTangan = async (id: number, slot: string) => {
    setBusy(`${id}:${slot}`);
    setError("");
    try {
      await api.opnameTtd(id, { slot, cara: "AKUN" });
      await load();
      refreshJumlah();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan tanda tangan"));
    } finally {
      setBusy("");
    }
  };
  if (!rows || !rows.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
        Tanda tangan Stok Opname <span className="ml-1 text-xs font-normal text-[var(--accent-amber)]">{rows.length} menunggu</span>
      </h2>
      <p className="text-xs text-[var(--text-muted)]">Anda tercatat sebagai tim penghitung / saksi / pemegang gudang di berita acara stok opname ini. Periksa hasilnya lalu tanda tangan dengan akun Anda.</p>
      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-zebra)] text-xs text-[var(--text-secondary)]">
            <tr className="text-left">
              <th className="px-3 py-2">Stok Opname</th>
              <th className="px-3 py-2">Tanggal</th>
              <th className="px-3 py-2 text-right">Item</th>
              <th className="px-3 py-2 text-right">Selisih</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ opname: o, slot }) => (
              <tr key={o.id} className="border-t border-[var(--border)] align-top">
                <td className="px-3 py-2 font-medium whitespace-nowrap">
                  #{o.id} · {OPNAME_MODULE_LABEL[o.module]} {o.estate}
                  <div className="text-[11px] font-normal text-[var(--text-muted)]">
                    {o.status === "APPROVED" ? "Sudah disetujui" : "Menunggu approval"}
                    {o.submitted_by_nama ? ` · diajukan ${o.submitted_by_nama}` : ""}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{isoDisplay(o.tanggal.slice(0, 10))}</td>
                <td className="px-3 py-2 text-right">{o.total}</td>
                <td className="px-3 py-2 text-right">{o.selisih}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {o.lihat && (
                      <Link to={`/stok-opname/${o.id}`} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-subtle)]">
                        Lihat
                      </Link>
                    )}
                    {slot.map((s) => (
                      <button
                        key={s.kunci}
                        disabled={!!busy}
                        onClick={() => tandaTangan(o.id, s.kunci)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50"
                      >
                        <PenLine size={13} /> {busy === `${o.id}:${s.kunci}` ? "Menyimpan..." : `Tanda tangan sebagai ${s.label}`}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
