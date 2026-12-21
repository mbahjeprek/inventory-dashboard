import { useState } from "react";
import { X } from "lucide-react";
import { api, errorText, type GudangStockItem } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export function EditGudangStockModal({
  item,
  onClose,
  onSuccess,
}: {
  item: GudangStockItem;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [bufferStock, setBufferStock] = useState(item.buffer_stock);
  const [stockTersedia, setStockTersedia] = useState(item.stock_tersedia);
  const { user } = useAuth();
  // Changing the stock is a Koreksi Stok: Super User only (other differences go through a Stok Opname).
  const bisaKoreksi = user?.role === "superuser";
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setSubmitting(true);
    setError("");
    try {
      await api.updateGudangStockItem(item.id, { buffer_stock: bufferStock, stock_tersedia: stockTersedia });
      onSuccess();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan perubahan"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">Edit Stok Barang</h3>
            <p className="text-xs text-[var(--text-secondary)] font-mono">{item.kode}</p>
          </div>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="text-xs text-[var(--text-secondary)] mb-1 block">Nama Barang</label>
            <div className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2 bg-[var(--bg-zebra)]">
              {item.nama} <span className="text-[var(--text-muted)]">({item.satuan})</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[var(--text-secondary)] mb-1 block">Buffer Stock</label>
              <input
                type="number"
                min={0}
                value={bufferStock}
                step="any"
                onChange={(e) => setBufferStock(parseFloat(e.target.value) || 0)}
                className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2"
              />
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)] mb-1 block">Stock Tersedia</label>
              <input
                type="number"
                min={0}
                value={stockTersedia}
                step="any"
                onChange={(e) => setStockTersedia(parseFloat(e.target.value) || 0)}
                disabled={!bisaKoreksi}
                className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2 disabled:bg-[var(--bg-zebra)] disabled:text-[var(--text-muted)]"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{bisaKoreksi ? "Perubahan stok dicatat sebagai Koreksi Stok" : "Selisih stok: tombol Transaksi > Koreksi (diajukan, berlaku setelah disetujui)"}</p>
            </div>
          </div>

          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

          <button
            onClick={submit}
            disabled={submitting}
            className="w-full py-2.5 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "Menyimpan..." : "Simpan Perubahan"}
          </button>
        </div>
      </div>
    </div>
  );
}
