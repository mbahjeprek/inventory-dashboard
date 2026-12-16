import { useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Loader2, X } from "lucide-react";
import { api, errorText, type ScanLine } from "../lib/api";
import { shrink } from "./EvidenceInput";

// Isi dari foto: the admin photographs / uploads a barang list (phone notes, a handwritten list, a nota), the server
// reads it (Claude) and matches each line to the master. Here each line is checked - the barang picked from the
// candidates when the match is wrong or missing, the jumlah corrected - and the ticked lines go into the Input Banyak
// table as Stock In rows. Nothing is saved until Simpan in that table.
export type ScanPick = { kode: string; qty: number; teks: string };

export function ScanFotoModal({ gudang, onClose, onApply }: { gudang: string; onClose: () => void; onApply: (rows: ScanPick[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lines, setLines] = useState<(ScanLine & { pakai: boolean; qtyText: string; pilih: string })[] | null>(null);

  const baca = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const image = await shrink(file);
      const res = await api.scanBarang(gudang, image);
      setLines(res.lines.map((l) => ({ ...l, pilih: l.kode ?? "", pakai: !!l.kode, qtyText: l.qty == null ? "" : String(l.qty).replace(".", ",") })));
    } catch (e) {
      setError(errorText(e, "Gagal membaca foto"));
    } finally {
      setBusy(false);
    }
  };

  const ubah = (i: number, patch: Partial<NonNullable<typeof lines>[number]>) =>
    setLines((ls) => ls && ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const num = (t: string) => Number(t.replace(/\./g, "").replace(",", "."));
  const siap = (lines ?? []).filter((l) => l.pakai && l.pilih && num(l.qtyText) > 0);
  const belumAda = (lines ?? []).filter((l) => !l.pilih);

  return createPortal(
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-lg w-full max-w-3xl shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">Isi dari Foto - Gudang {gudang}</h3>
            <p className="text-xs text-[var(--text-muted)]">Foto daftar barang (catatan HP, tulisan tangan, nota); tiap baris dicocokkan ke master barang.</p>
          </div>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {!lines && (
            <label
              className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--border)] py-10 text-sm cursor-pointer hover:bg-[#f8fafc] ${busy ? "pointer-events-none opacity-70" : ""}`}
            >
              {busy ? <Loader2 size={22} className="animate-spin text-[var(--primary)]" /> : <Camera size={22} className="text-[var(--text-muted)]" />}
              <span className="text-[var(--text-secondary)]">{busy ? "Membaca foto... (biasanya 10-30 detik)" : "Pilih / ambil foto daftar barang"}</span>
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => baca(e.target.files?.[0])} />
            </label>
          )}

          {lines && lines.length === 0 && <p className="text-sm text-[var(--text-secondary)]">Tidak ada baris barang yang terbaca di foto ini.</p>}

          {lines && lines.length > 0 && (
            <>
              <p className="text-xs text-[var(--text-secondary)]">
                Periksa tiap baris: barang yang dipilih otomatis bisa salah, terutama ukuran. Satuan di foto bisa beda dengan satuan master (mis. "10 meter 2 pcs") - sesuaikan jumlahnya.
              </p>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]">
                    <th className="py-1.5 w-6"></th>
                    <th className="py-1.5">Di foto</th>
                    <th className="py-1.5">Barang di master</th>
                    <th className="py-1.5 w-24 text-right">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const k = l.kandidat.find((x) => x.kode === l.pilih);
                    return (
                      <tr key={i} className="border-b border-[var(--border)] align-top">
                        <td className="py-2">
                          <input type="checkbox" checked={l.pakai} disabled={!l.pilih} onChange={(e) => ubah(i, { pakai: e.target.checked })} />
                        </td>
                        <td className="py-2 pr-2">
                          <div className="text-[var(--text-primary)]">{l.nama}</div>
                          <div className="text-[var(--text-muted)]">
                            {l.qty ?? "?"} {l.satuan}
                          </div>
                        </td>
                        <td className="py-2 pr-2">
                          <select
                            value={l.pilih}
                            onChange={(e) => ubah(i, { pilih: e.target.value, pakai: !!e.target.value })}
                            className={`w-full rounded-md border px-2 py-1 ${l.pilih ? "border-[var(--border)]" : "border-[var(--accent-amber)] bg-[var(--accent-amber-bg)]"}`}
                          >
                            <option value="">-- belum ada di master --</option>
                            {l.kandidat.map((x) => (
                              <option key={x.kode} value={x.kode}>
                                {x.kode} · {x.nama} ({x.satuan || "-"})
                              </option>
                            ))}
                          </select>
                          {k ? (
                            <div className="text-[var(--text-muted)] mt-0.5">satuan master: {k.satuan || "-"}</div>
                          ) : (
                            l.alasan && <div className="text-[var(--accent-amber)] mt-0.5">{l.alasan}</div>
                          )}
                        </td>
                        <td className="py-2">
                          <input
                            value={l.qtyText}
                            onChange={(e) => ubah(i, { qtyText: e.target.value })}
                            inputMode="decimal"
                            className="w-full rounded-md border border-[var(--border)] px-2 py-1 text-right"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {belumAda.length > 0 && (
                <p className="text-xs rounded-md px-3 py-2 bg-[var(--accent-amber-bg)] text-[var(--accent-amber)]">
                  {belumAda.length} barang belum ada di master ({belumAda.map((l) => l.nama).join(", ")}). Buat kodenya dulu di Master Barang, lalu baca foto lagi - atau
                  tambahkan barisnya manual nanti.
                </p>
              )}
            </>
          )}

          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
        </div>

        {lines && lines.length > 0 && (
          <div className="px-5 py-3 border-t border-[var(--border)] flex items-center justify-between gap-3">
            <button onClick={() => setLines(null)} className="text-xs text-[var(--accent-blue)] hover:underline">
              Foto lain
            </button>
            <button
              onClick={() => onApply(siap.map((l) => ({ kode: l.pilih, qty: num(l.qtyText), teks: l.teks || l.nama })))}
              disabled={!siap.length}
              className="px-4 py-2 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50"
            >
              Masukkan {siap.length} baris ke tabel
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
