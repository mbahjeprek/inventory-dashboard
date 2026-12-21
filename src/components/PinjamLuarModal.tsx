import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, errorText, type OpnameModule, type PinjamanBarang } from "../lib/api";
import { EvidenceInput, useEvidenceEnabled } from "./EvidenceInput";
import { OPNAME_MODULE_LABEL, fmtQty, localToday } from "../lib/opname";
import { parseNum } from "./BatchGrid";

// Pinjaman Pihak Luar: the estate lends stock to someone outside the company (a koperasi, a contractor) who gives the
// same item back later. Only the estate's stock moves (out now, in at the return), not counted as pemakaian; it stays
// under Pinjaman & Transfer until lunas.
export function PinjamLuarModal({
  modules,
  estates,
  initial,
  onClose,
  onSuccess,
}: {
  modules: OpnameModule[];
  estates: string[];
  // From the Stock Out form (TransferShortcut): its barang, jumlah and keterangan.
  initial?: { kode?: string; qty?: number; alasan?: string };
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [module, setModule] = useState<OpnameModule>(modules.includes("BBM") ? "BBM" : modules[0]);
  const [estate, setEstate] = useState(estates[0] ?? "");
  const [search, setSearch] = useState(initial?.kode && modules[0] !== "BBM" ? initial.kode : "");
  const [options, setOptions] = useState<PinjamanBarang[]>([]);
  const [kode, setKode] = useState(initial?.kode ?? "");
  const [pihak, setPihak] = useState("");
  const [qty, setQty] = useState(initial?.qty ? String(initial.qty) : "");
  const [alasan, setAlasan] = useState(initial?.alasan ?? "");
  const [tanggal, setTanggal] = useState(localToday());
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const evidenceOn = useEvidenceEnabled();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const cariBarang = module === "GUDANG" || module === "KLINIK";

  useEffect(() => {
    if (!estate || !module) return;
    const t = setTimeout(() => {
      api
        .pinjamanBarang(module, estate, cariBarang ? search.trim() : "")
        .then((o) => {
          setOptions(o);
          setKode((k) => (o.some((x) => x.kode === k) ? k : (o[0]?.kode ?? "")));
        })
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [module, estate, search, cariBarang]);

  const n = parseNum(qty);
  const barang = options.find((o) => o.kode === kode);
  const submit = async () => {
    setError("");
    if (!pihak.trim()) return setError("Isi nama peminjam (mis. Koperasi ...)");
    if (!barang) return setError("Pilih barang");
    if (!(n > 0)) return setError("Jumlah harus lebih dari 0");
    if (n > barang.stok) return setError(`Stok ${estate} hanya ${fmtQty(barang.stok)} ${barang.satuan}`);
    if (!alasan.trim()) return setError("Alasan wajib diisi");
    if (evidenceOn && !evidenceId) return setError("Foto bukti wajib diupload");
    setSubmitting(true);
    try {
      await api.createPinjamanLuar({ module, dari: estate, kode: barang.kode, qty: n, pihak: pihak.trim(), alasan: alasan.trim(), tanggal_iso: tanggal, evidence_id: evidenceId ?? "" });
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan pinjaman"));
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = "w-full text-sm rounded-md border border-[var(--border)] px-3 py-1.5 bg-white";
  const labelCls = "text-xs text-[var(--text-secondary)] mb-1 block";
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-2 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div className="bg-[var(--bg-card)] rounded-lg shadow-xl w-full max-w-lg mt-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">Pinjamkan ke Pihak Luar</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">Untuk peminjam di luar perusahaan (koperasi, kontraktor). Mereka mengembalikan barang yang sama nanti.</p>
          </div>
          <button onClick={onClose} title="Tutup" className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]">
            <X size={18} />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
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
            <div>
              <label className={labelCls}>Dipinjamkan oleh</label>
              <select value={estate} onChange={(e) => setEstate(e.target.value)} className={inputCls}>
                {estates.map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Dipinjam oleh (nama pihak luar)</label>
              <input value={pihak} onChange={(e) => setPihak(e.target.value)} placeholder="mis. Koperasi Sejahtera" className={inputCls} />
            </div>
            {cariBarang && (
              <div className="col-span-2">
                <label className={labelCls}>Cari barang</label>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="kode / nama" className={inputCls} />
              </div>
            )}
            <div className="col-span-2">
              <label className={labelCls}>
                {cariBarang ? "Barang" : "Jenis"} (stok {estate})
              </label>
              <select value={kode} onChange={(e) => setKode(e.target.value)} className={inputCls}>
                {options.length === 0 && <option value="">Tidak ada stok</option>}
                {options.map((o) => (
                  <option key={o.kode} value={o.kode}>
                    {o.nama} · stok {fmtQty(o.stok)} {o.satuan}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Jumlah ({barang?.satuan || "-"})</label>
              <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className={`${inputCls} text-right`} />
            </div>
            <div>
              <label className={labelCls}>Tanggal pinjam</label>
              <input type="date" value={tanggal} max={localToday()} onChange={(e) => e.target.value && setTanggal(e.target.value)} className={inputCls} />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Alasan</label>
              <input value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. stok koperasi habis, dikembalikan minggu depan" className={inputCls} />
            </div>
          </div>
          <p className="text-xs rounded-md px-3 py-2 bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Stok {estate} berkurang{n > 0 && barang ? ` ${fmtQty(n)} ${barang.satuan}` : ""}, tidak dihitung pemakaian. Tercatat belum kembali sampai dicatat
            Kembalikan.
          </p>
          <EvidenceInput value={evidenceId} onChange={setEvidenceId} label="Foto bukti (serah terima)" />
          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-[var(--border)] text-[var(--text-secondary)]">
              Batal
            </button>
            <button onClick={submit} disabled={submitting} className="px-4 py-2 text-sm rounded-md bg-[var(--primary)] text-white disabled:opacity-50">
              {submitting ? "Menyimpan..." : "Simpan pinjaman"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
