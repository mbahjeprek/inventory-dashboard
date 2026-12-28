import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, type Item } from "../lib/api";
import { rapikanUkuran } from "../lib/ukuran";

const BARU = "__baru__";

export function EditItemModal({
  item,
  namaAwal,
  onClose,
  onSuccess,
}: {
  item: Item | null;
  /** Tambah Barang: the name typed in the search box, so it doesn't have to be typed again. */
  namaAwal?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const isEdit = !!item;
  const [kode, setKode] = useState(item?.kode ?? "");
  const [nama, setNama] = useState(item?.nama ?? (namaAwal ?? "").trim().toUpperCase());
  const [satuan, setSatuan] = useState(item?.satuan ?? "");
  const [bufferStock, setBufferStock] = useState(item?.buffer_stock ?? 0);
  const [alias, setAlias] = useState(item?.alias ?? "");
  // Satuan: picked from the ones already used; "+ Tambah satuan baru" switches to typing one.
  const [satuanList, setSatuanList] = useState<string[]>([]);
  const [satuanBaru, setSatuanBaru] = useState(false);
  useEffect(() => {
    api
      .satuanOptions()
      .then((l) => {
        const list = [...new Set(l.map((x) => x.trim().toUpperCase()).filter(Boolean))].sort();
        setSatuanList(list);
        const cur = (item?.satuan ?? "").trim().toUpperCase();
        if (cur && list.includes(cur)) setSatuan(cur);
        else if (cur) setSatuanBaru(true);
      })
      .catch(() => setSatuanList([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Barang yang namanya mirip (two first words of the name), so a new kode isn't made for something already there.
  const [mirip, setMirip] = useState<Item[]>([]);
  // One way of writing inch sizes (1 1/2", not 1,5" / 1.5 IN), so a search for one finds them all.
  const saranNama = rapikanUkuran(nama.trim());
  useEffect(() => {
    const words = nama.trim().split(/\s+/).filter((w) => w.replace(/[^a-z0-9]/gi, "").length >= 3).slice(0, 2);
    if (!words.length) return setMirip([]);
    const t = setTimeout(() => {
      api
        .items({ search: words.join(" "), page: 1, pageSize: 6 })
        .then((r) => setMirip(r.data.filter((x) => x.id !== item?.id)))
        .catch(() => setMirip([]));
    }, 350);
    return () => clearTimeout(t);
  }, [nama, item?.id]);

  // Tambah Barang: the next kode is filled in already (it can still be changed).
  useEffect(() => {
    if (isEdit) return;
    api.kodeBarangBaru().then((r) => setKode((k) => k || r.kode)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!kode.trim()) {
      setError("Kode barang tidak boleh kosong");
      return;
    }
    if (!nama.trim()) {
      setError("Nama barang tidak boleh kosong");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      if (isEdit) {
        await api.updateItem(item.id, { kode, nama, satuan, buffer_stock: bufferStock, alias });
      } else {
        await api.createItem({ kode, nama, satuan, buffer_stock: bufferStock, alias });
      }
      onSuccess();
    } catch (e: any) {
      setError(
        e?.message?.includes("409")
          ? "Kode sudah dipakai barang lain, atau masih dipakai di stok gudang"
          : "Gagal menyimpan perubahan"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">
              {isEdit ? "Edit Data Barang" : "Tambah Barang"}
            </h3>
          </div>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="text-xs text-[var(--text-secondary)] mb-1 block">Kode Barang</label>
            <input
              value={kode}
              onChange={(e) => setKode(e.target.value)}
              placeholder={isEdit ? "" : "Memuat kode..."}
              className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2 font-mono"
            />
            {!isEdit && <p className="text-[11px] text-[var(--text-muted)] mt-1">Terisi otomatis kode berikutnya. Kalau keduluan orang lain, sistem memberi kode berikutnya saat disimpan.</p>}
          </div>

          <div>
            <label className="text-xs text-[var(--text-secondary)] mb-1 block">Nama Barang</label>
            <input
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2"
            />
          </div>

          {saranNama !== nama.trim() && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-2">
              <p className="text-xs text-[var(--text-primary)]">
                Saran penulisan ukuran: <b>{saranNama}</b>
              </p>
              <button onClick={() => setNama(saranNama)} className="text-xs text-[var(--accent-blue)] hover:underline shrink-0">
                Pakai
              </button>
            </div>
          )}

          {mirip.length > 0 && (
            <div className="rounded-md border border-[var(--accent-amber-border,#fcd34d)] bg-[var(--accent-amber-bg)] px-3 py-2">
              <p className="text-xs font-medium text-[var(--accent-amber)]">Sudah ada barang dengan nama mirip - pastikan bukan barang yang sama:</p>
              <ul className="mt-1 space-y-0.5">
                {mirip.map((m) => (
                  <li key={m.id} className="text-xs text-[var(--text-primary)]">
                    <span className="font-mono text-[var(--text-secondary)]">{m.kode}</span> {m.nama}
                    {m.satuan ? <span className="text-[var(--text-muted)]"> · {m.satuan}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[var(--text-secondary)] mb-1 block">Satuan</label>
              {satuanBaru || !satuanList.length ? (
                <div className="flex gap-1">
                  <input
                    autoFocus={satuanBaru}
                    value={satuan}
                    onChange={(e) => setSatuan(e.target.value.toUpperCase())}
                    placeholder="Satuan baru, mis. KALENG"
                    className="w-full min-w-0 text-sm rounded-md border border-[var(--border)] px-3 py-2"
                  />
                  {satuanList.length > 0 && (
                    <button type="button" onClick={() => (setSatuanBaru(false), setSatuan(""))} title="Pilih dari daftar" className="shrink-0 px-2 text-xs rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
                      Daftar
                    </button>
                  )}
                </div>
              ) : (
                <select
                  value={satuan}
                  onChange={(e) => (e.target.value === BARU ? (setSatuanBaru(true), setSatuan("")) : setSatuan(e.target.value))}
                  className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2 bg-[var(--bg-card)]"
                >
                  <option value="">-- Pilih satuan --</option>
                  {satuanList.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                  <option value={BARU}>+ Tambah satuan baru...</option>
                </select>
              )}
            </div>
            <div>
              <label className="text-xs text-[var(--text-secondary)] mb-1 block">Buffer Stock</label>
              <input
                type="number"
                min={0}
                value={bufferStock}
                onChange={(e) => setBufferStock(parseInt(e.target.value) || 0)}
                className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-[var(--text-secondary)] mb-1 block">Nama lain (opsional)</label>
            <input
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="mis. SOK, SAMBUNGAN, KRAN AIR - pisahkan dengan koma"
              className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-2"
            />
            <p className="text-[11px] text-[var(--text-muted)] mt-1">Barang ini juga ketemu saat dicari dengan nama lain ini.</p>
          </div>

          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

          <button
            onClick={submit}
            disabled={submitting}
            className="w-full py-2.5 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Barang"}
          </button>
        </div>
      </div>
    </div>
  );
}
