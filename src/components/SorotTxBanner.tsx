import { Link2, X } from "lucide-react";

// Above a transaction list opened from the activity log: only that transaction is shown (and marked).
export function SorotTxBanner({ tx, onLepas, ada = true }: { tx: number; onLepas: () => void; ada?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#f5c542] bg-[#fff8e1] px-3 py-2 text-sm text-[#5c4300]">
      <Link2 size={16} className="shrink-0" />
      <span className="flex-1 min-w-0">
        {ada ? (
          <>
            Menampilkan <b>transaksi #{tx}</b> dari Log Aktivitas (ditandai kuning).
          </>
        ) : (
          <>
            Transaksi #{tx} dari Log Aktivitas <b>tidak ditemukan</b> - mungkin sudah dihapus.
          </>
        )}
      </span>
      <button onClick={onLepas} className="inline-flex items-center gap-1 rounded-md border border-[#e0b93b] bg-white px-2.5 py-1 text-xs font-semibold hover:bg-[#fffdf5]">
        <X size={13} /> Tampilkan semua transaksi
      </button>
    </div>
  );
}
