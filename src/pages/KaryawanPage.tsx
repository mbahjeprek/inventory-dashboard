import { useEffect, useState } from "react";
import { Search, ChevronLeft, ChevronRight, ArrowUp, ArrowDown, ArrowUpDown, Filter, Pencil, Plus, Trash2 } from "lucide-react";
import { api, type Karyawan } from "../lib/api";
import { EditKaryawanModal } from "../components/EditKaryawanModal";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ExportButtons } from "../components/ExportButtons";
import { fetchAllRows, type TableReport } from "../lib/printTable";

type SortKey = "nik" | "nama" | "status" | "estate" | "lokasi_kerja";

function SortableHeader({
  label,
  sortKey,
  currentSort,
  currentDir,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  currentSort: SortKey;
  currentDir: "asc" | "desc";
  onSort: (key: SortKey) => void;
}) {
  const active = currentSort === sortKey;
  const Icon = active ? (currentDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th className="px-4 py-2.5 text-left">
      <button
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 hover:text-[var(--text-primary)] ${
          active ? "text-[var(--accent-blue)]" : ""
        }`}
      >
        {label}
        <Icon size={12} />
      </button>
    </th>
  );
}

function FilterHeader({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <th className="px-4 py-2.5 text-left">
      <div className="flex items-center gap-1">
        <span>{label}</span>
        <div className="relative inline-flex">
          <select
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`appearance-none bg-transparent text-xs pl-1 pr-4 py-0.5 max-w-[8rem] truncate [field-sizing:content] rounded border cursor-pointer ${
              value
                ? "border-[var(--accent-blue-border)] text-[var(--accent-blue)] bg-[var(--accent-blue-bg)]"
                : "border-transparent text-[var(--text-muted)] hover:border-[var(--border)]"
            }`}
          >
            <option value="">Semua</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <Filter size={10} className="absolute right-1 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>
    </th>
  );
}

export function KaryawanPage() {
  const [rows, setRows] = useState<Karyawan[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [estate, setEstate] = useState("");
  const [statusOptions, setStatusOptions] = useState<string[]>([]);
  const [estateOptions, setEstateOptions] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("nama");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [editingKaryawan, setEditingKaryawan] = useState<Karyawan | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Karyawan | null>(null);
  const pageSize = 25;

  const load = () => {
    setLoading(true);
    api
      .karyawan({ search, status, estate, sortBy, sortDir, page, pageSize })
      .then((res) => {
        setRows(res.data);
        setTotal(res.total);
        setLoading(false);
      });
  };

  useEffect(() => {
    api.karyawanStatusOptions().then(setStatusOptions);
    api.karyawanEstateOptions().then(setEstateOptions);
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, estate, sortBy, sortDir]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      load();
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const totalPages = Math.max(Math.ceil(total / pageSize), 1);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key);
      setSortDir("asc");
    }
    setPage(1);
  };

  const remove = async (k: Karyawan) => {
    setDeleteError("");
    try {
      await api.deleteKaryawan(k.id);
      load();
    } catch {
      setDeleteError("Gagal menghapus karyawan");
    }
  };

  // Download follows the current search, filters and sort, like the table on screen.
  const buildReport = async (): Promise<TableReport> => {
    const all = await fetchAllRows((p, ps) => api.karyawan({ search, status, estate, sortBy, sortDir, page: p, pageSize: ps }));
    const active = [search && `Cari: "${search}"`, status && `Status: ${status}`, estate && `Estate: ${estate}`].filter(Boolean);
    return {
      title: "Master Data Karyawan",
      subtitle: active.length ? [`Filter: ${active.join(" · ")}`] : [],
      landscape: true,
      columns: [
        { label: "NIK / NPP", nowrap: true },
        { label: "Nama" },
        { label: "Status" },
        { label: "Estate" },
        { label: "Lokasi Kerja" },
        { label: "NIK KTP", nowrap: true },
      ],
      rows: all.map((k) => [k.nik, k.nama, k.status, k.estate, k.lokasi_kerja, k.nik_ktp]),
    };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Master Data Karyawan</h1>
          <p className="text-sm text-[var(--text-secondary)]">{total.toLocaleString("id-ID")} karyawan</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportButtons total={total} buildReport={buildReport} fileName="master-karyawan" />
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90"
          >
            <Plus size={16} />
            Tambah Karyawan
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari NIK, nama, atau NIK KTP..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-md border border-[var(--border)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-blue-border)]"
          />
        </div>
      </div>

      {deleteError && <p className="text-xs text-[var(--accent-red)]">{deleteError}</p>}

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg overflow-hidden">
        <div className="table-scroll">
          <table className="data-table text-sm">
            <thead>
              <tr className="bg-[var(--bg-zebra)] text-[var(--text-secondary)] text-xs uppercase">
                <SortableHeader label="NIK / NPP" sortKey="nik" currentSort={sortBy} currentDir={sortDir} onSort={toggleSort} />
                <SortableHeader label="Nama" sortKey="nama" currentSort={sortBy} currentDir={sortDir} onSort={toggleSort} />
                <FilterHeader label="Status" value={status} options={statusOptions} onChange={(v) => { setStatus(v); setPage(1); }} />
                <FilterHeader label="Estate" value={estate} options={estateOptions} onChange={(v) => { setEstate(v); setPage(1); }} />
                <SortableHeader label="Lokasi Kerja" sortKey="lokasi_kerja" currentSort={sortBy} currentDir={sortDir} onSort={toggleSort} />
                <th className="px-4 py-2.5 text-left">NIK KTP</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Memuat...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Tidak ada data
                  </td>
                </tr>
              ) : (
                rows.map((k) => (
                  <tr key={k.id} className="border-t border-[var(--border)] hover:bg-[var(--bg-zebra)]">
                    <td className="px-4 py-2.5 font-mono text-xs">{k.nik}</td>
                    <td className="col-grow px-4 py-2.5">{k.nama}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{k.status}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{k.estate}</td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{k.lokasi_kerja}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[var(--text-secondary)]">{k.nik_ktp}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => setEditingKaryawan(k)}
                          title="Edit data karyawan"
                          className="p-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => setConfirmDelete(k)}
                          title="Hapus karyawan"
                          className="p-1.5 rounded-md border border-[var(--accent-red-border)] text-[var(--accent-red)] hover:bg-[var(--accent-red-bg)]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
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

      {editingKaryawan && (
        <EditKaryawanModal
          karyawan={editingKaryawan}
          onClose={() => setEditingKaryawan(null)}
          onSuccess={() => {
            setEditingKaryawan(null);
            load();
          }}
        />
      )}

      {creating && (
        <EditKaryawanModal
          karyawan={null}
          onClose={() => setCreating(false)}
          onSuccess={() => {
            setCreating(false);
            load();
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          message={`Hapus karyawan "${confirmDelete.nama}" (${confirmDelete.nik})? Tindakan ini tidak bisa dibatalkan.`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            remove(confirmDelete);
            setConfirmDelete(null);
          }}
        />
      )}
    </div>
  );
}
