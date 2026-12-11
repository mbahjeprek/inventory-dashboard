import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import type { ActivityLog } from "./api";

// Opening the record an activity-log entry is about (server: tautanLog in app.ts). The page of that module and estate
// opens with ?tx=<id> (and the Stock In / Stock Out tab), shows only that transaction and marks it.
const SUFFIX: Record<string, string> = { NILAM: "", KNS: "-kns", WJA: "-wja", ZAMRUD: "-zamrud", FIRUS: "-firus" };

export function tautanLog(r: ActivityLog): string | null {
  if (!r.ref_ada || !r.ref_id || !r.ref_tabel) return null;
  if (r.ref_tabel === "opname") return `/stok-opname/${r.ref_id}`;
  if (r.ref_tabel === "sop") return `/sop/${r.ref_id}`;
  if (r.ref_tabel === "jual_bbm_nota") return `/penjualan-bbm?pt=${r.estate}&tx=${r.ref_id}`;
  const sfx = SUFFIX[r.estate ?? ""];
  if (sfx === undefined) return null;
  const tab = r.ref_tipe === "IN" ? "in" : "out";
  switch (r.ref_tabel) {
    case "pupuk_log":
      return `/inventory-pupuk${sfx}?tx=${r.ref_id}`;
    case "oli_log":
      return `/inventory-oli${sfx}?tx=${r.ref_id}`;
    case "bbm_log":
      return `/inventory-bbm${sfx}?tx=${r.ref_id}`;
    case "gudang_stock_tx":
      return `/inventory${sfx}?tab=${tab}&tx=${r.ref_id}`;
    case "klinik_stock_tx":
      return `/inventory-klinik${sfx}?tab=${tab}&tx=${r.ref_id}`;
    case "stock_in_log":
      return `/inventory?tab=in&tx=${r.ref_id}`;
    case "stock_out_log":
      return `/inventory?tab=out&tx=${r.ref_id}`;
    case "klinik_permintaan":
      return `/inventory-klinik${sfx}?tab=permintaan&tx=${r.ref_id}`;
    case "klinik_kunjungan":
      return `/inventory-klinik${sfx}?tab=laporan&tx=${r.ref_id}`;
    case "berita_acara":
      return r.ref_tipe === "KLINIK" ? `/inventory-klinik${sfx}?tab=rusak&tx=${r.ref_id}` : null;
    case "pinjaman":
      return `/pinjaman?status=${r.ref_tipe === "TRANSFER" ? "TRANSFER" : ""}&tx=${r.ref_id}`;
    default:
      return null;
  }
}

// On a transaction page: the transaction to show alone and mark (?tx=), and how to go back to the whole list.
export function useSorotTx(): [number | null, () => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tx");
  const tx = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  const lepas = () =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("tx");
        return n;
      },
      { replace: true }
    );
  return [tx, lepas];
}

// The marked row's look.
export const SOROT_ROW = "!bg-[#fff3c4] outline outline-2 outline-[#f5c542] -outline-offset-2";

// Brings the marked row (id="tx-<id>") into view once the list has it.
export function useGulirKeTx(tx: number | null, rows: unknown[]) {
  useEffect(() => {
    if (!tx) return;
    const t = setTimeout(() => document.getElementById(`tx-${tx}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 150);
    return () => clearTimeout(t);
  }, [tx, rows]);
}
