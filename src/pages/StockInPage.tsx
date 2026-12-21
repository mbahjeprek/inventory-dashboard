import { useEffect, useState, useRef } from "react";
import { Search, ChevronLeft, ChevronRight, ArrowDownCircle, Pencil, Trash2 } from "lucide-react";
import { api, errorText, type StockInRecord } from "../lib/api";
import { EditStockInModal } from "../components/EditStockInModal";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useAuth } from "../context/AuthContext";
import { can, canEditRow } from "../lib/access";
import { ExportButtons } from "../components/ExportButtons";
import { PeriodeFilter, bulanIni } from "../components/PeriodeFilter";
import { fetchAllRows, type TableReport } from "../lib/printTable";
import { EvidenceLink } from "../components/EvidenceInput";
import { tanggalWaktu } from "../lib/datetime";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { SOROT_ROW, useGulirKeTx, useSorotTx } from "../lib/logRef";
import { SorotTxBanner } from "../components/SorotTxBanner";

const TUJUAN_OPTIONS = ["NILAM", "FIRUS", "ZAMRUD", "KNS", "WJA"];

// Nilam's gudang Stock In history, shown as a tab of Inventory Gudang - Nilam
// (`embedded` drops the page title there).
export function StockInPage({ embedded = false }: { embedded?: boolean }) {
  const [items, setItems] = useState<StockInRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [qtySum, setQtySum] = useState(0);
  const [search, setSearch] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [vendor, setVendor] = useState("");
  const [vendors, setVendors] = useState<string[]>([]);
  // The running month by default, so the list, Cetak and Excel show 1st - today.
  const [dateFrom, setDateFrom] = useState(() => bulanIni()[0]);
  const [dateTo, setDateTo] = useState(() => bulanIni()[1]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  // Opened from the activity log (?tx=): only that transaction, marked.
  const [tx, lepasTx] = useSorotTx();
  const { user } = useAuth();
  // Edit / delete buttons follow the account's ticked permissions (Pengguna); the Aksi column shows
  // when it may do either.
  const canEdit = can(user, "gudang.edit");
  const canDelete = can(user, "gudang.delete");
  const showActions = canEdit || canDelete;
  const [editing, setEditing] = useState<StockInRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StockInRecord | null>(null);
  const pageSize = 25;

  // diam: the background refresh (useAutoRefresh) keeps the rows on screen.
  const urutLoad = useRef(0);
  const load = (diam = false) => {
    if (!diam) setLoading(true);
    const n = ++urutLoad.current;
    api.stockIn(tx ? { id: tx, page: 1, pageSize } : { search, tujuan, vendor, dateFrom, dateTo, page, pageSize }).then((res) => {
      // An older request (e.g. a background refresh with the filters before) answering late is ignored.
      if (n !== urutLoad.current) return;
      setItems(res.data);
      setTotal(res.total);
      setQtySum(res.qtySum);
      setLoading(false);
    });
  };
  useAutoRefresh(() => load(true));
  useGulirKeTx(tx, items);

  useEffect(() => {
    api.stockInVendors().then(setVendors);
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, tujuan, vendor, dateFrom, dateTo, tx]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      load();
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const totalPages = Math.max(Math.ceil(total / pageSize), 1);

  const buildReport = async (): Promise<TableReport> => {
    const all = await fetchAllRows((p, ps) => api.stockIn({ search, tujuan, vendor, dateFrom, dateTo, page: p, pageSize: ps }));
    const tgl = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");
    const active = [
      search && `Cari: "${search}"`,
      tujuan && `Tujuan: ${tujuan}`,
      vendor && `Vendor: ${vendor}`,
    ].filter(Boolean);
    return {
      title: "Stock In Gudang - Nilam",
      subtitle: [`Periode: ${dateFrom || dateTo ? `${tgl(dateFrom) || "awal"} s/d ${tgl(dateTo) || "sekarang"}` : "semua tanggal"}`, ...(active.length ? [`Filter: ${active.join(" · ")}`] : [])],
      landscape: true,
      columns: [
        { label: "Tgl Terima", nowrap: true },
        { label: "Kode", nowrap: true },
        { label: "Nama Barang" },
        { label: "Vendor" },
        { label: "PO / PR" },
        { label: "Qty", align: "right" },
        { label: "Satuan" },
        { label: "Tujuan" },
        { label: "Keterangan" },
      ],
      // The list shows the newest first; the printout / Excel read from the 1st of the period down.
      rows: [...all].reverse().map((r) => [tanggalWaktu(r.tanggal_terima_iso, r.input_at ?? r.created_at, r.tanggal_terima), r.kode, r.nama, r.nama_vendor, r.po_in_akss || r.no_pr, r.qty, r.satuan, r.tujuan, r.keterangan]),
    };
  };

  const handleDelete = async (r: StockInRecord) => {
    try {
      await api.deleteStockIn(r.id);
    } catch (e) {
      // e.g. bulan lalu (supervisor only) or stock already used: say why instead of leaving the row silently.
      window.alert(errorText(e, "Gagal menghapus stock in", true));
    }
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && (
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
              <ArrowDownCircle size={20} className="text-[var(--accent-green)]" /> Stock In
            </h1>
          )}
          <p className="text-sm text-[var(--text-secondary)]">
            {total.toLocaleString("id-ID")} transaksi · total {qtySum.toLocaleString("id-ID")} unit masuk
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari barang, vendor, tujuan, no. PR/PO, atau keterangan..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-md border border-[var(--border)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-blue-border)]"
          />
        </div>

        <select
          value={tujuan}
          onChange={(e) => {
            setTujuan(e.target.value);
            setPage(1);
          }}
          className="text-sm rounded-md border border-[var(--border)] px-3 py-2"
        >
          <option value="">Semua Tujuan</option>
          {TUJUAN_OPTIONS.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>

        <select
          value={vendor}
          onChange={(e) => {
            setVendor(e.target.value);
            setPage(1);
          }}
          className="text-sm rounded-md border border-[var(--border)] px-3 py-2 max-w-[200px]"
        >
          <option value="">Semua Vendor</option>
          {vendors.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>

        {/* Periode (Bulan ini by default) with Cetak / Excel of exactly that period next to it */}
        <PeriodeFilter
          from={dateFrom}
          to={dateTo}
          onChange={(f, t) => {
            setDateFrom(f);
            setDateTo(t);
            setPage(1);
          }}
        >
          <ExportButtons total={total} buildReport={buildReport} fileName="stock-in-gudang-nilam" />
        </PeriodeFilter>
      </div>

      {tx && <SorotTxBanner tx={tx} onLepas={lepasTx} ada={loading || items.length > 0} />}
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="table-scroll">
          <table className="grid-table data-table text-sm">
            <thead>
              <tr className="bg-[var(--bg-zebra)] text-left text-[var(--text-secondary)] text-xs uppercase">
                <th className="px-4 py-2.5 whitespace-nowrap">Tgl Terima</th>
                <th className="px-4 py-2.5">Kode</th>
                <th className="px-4 py-2.5">Nama Barang</th>
                <th className="px-4 py-2.5">Vendor</th>
                <th className="px-4 py-2.5">PO / PR</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5">Tujuan</th>
                <th className="px-4 py-2.5">Keterangan</th>
                <th className="px-4 py-2.5 text-center">Bukti</th>
                {showActions && <th className="px-4 py-2.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={showActions ? 10 : 9} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Memuat...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={showActions ? 10 : 9} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Tidak ada data
                  </td>
                </tr>
              ) : (
                items.map((r) => (
                  <tr key={r.id} id={`tx-${r.id}`} className={`border-t border-[var(--border)] hover:bg-[var(--bg-zebra)] ${r.id === tx ? SOROT_ROW : ""}`}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-[var(--text-secondary)]">{tanggalWaktu(r.tanggal_terima_iso, r.input_at ?? r.created_at, r.tanggal_terima)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[var(--text-secondary)]">{r.kode}</td>
                    <td className="col-grow px-4 py-2.5">{r.nama}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{r.nama_vendor === "-" ? "-" : r.nama_vendor}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)] text-xs">{r.po_in_akss || r.no_pr || "-"}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-[var(--accent-green)] whitespace-nowrap">
                      +{r.qty} {r.satuan}
                      {r.saldo !== null && r.saldo !== undefined && (
                        <div className="text-[11px] font-normal text-[var(--text-muted)]" title="Stok setelah transaksi ini">stok {r.saldo.toLocaleString("id-ID", { maximumFractionDigits: 3 })} {r.satuan}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{r.tujuan || <span className="text-[var(--text-muted)]">-</span>}</td>
                    <td className="col-grow px-4 py-2.5 text-[var(--text-secondary)] text-xs whitespace-normal break-words" title={r.keterangan}>
                      {r.keterangan || "-"}
                    </td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      {r.evidence_id ? <EvidenceLink id={r.evidence_id} label="Lihat" /> : <span className="text-[var(--text-muted)]">-</span>}
                    </td>
                    {showActions && (
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          {canEditRow(user, "GUDANG", r) && (<button
                            onClick={() => setEditing(r)}
                            title="Edit"
                            className="p-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Pencil size={14} />
                          </button>)}
                          {canEditRow(user, "GUDANG", r, "delete") && (<button
                            onClick={() => setConfirmDelete(r)}
                            title="Hapus"
                            className="p-1.5 rounded-md border border-[var(--accent-red-border)] text-[var(--accent-red)] hover:bg-[var(--accent-red-bg)]"
                          >
                            <Trash2 size={14} />
                          </button>)}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--border)] text-sm text-[var(--text-secondary)]">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="p-1.5 rounded-md border border-[var(--border)] disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-md border border-[var(--border)] disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {editing && (
        <EditStockInModal
          record={editing}
          onClose={() => setEditing(null)}
          onSuccess={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          message={`Hapus record stock in ${confirmDelete.kode} - ${confirmDelete.nama} (${confirmDelete.qty})? Tindakan ini tidak bisa dibatalkan.`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            handleDelete(confirmDelete);
            setConfirmDelete(null);
          }}
        />
      )}
    </div>
  );
}
