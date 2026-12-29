import { useSearchParams } from "react-router-dom";
import { Boxes, ArrowDownCircle, ArrowUpCircle, ClipboardList, HeartPulse, PackageX } from "lucide-react";

// laporan = Laporan Harian pasien, rusak = obat expired / rusak / retur and permintaan = Permintaan Obat / Barang (non-obat),
// only on the Klinik pages.
export type InventoryTab = "stok" | "in" | "out" | "rusak" | "laporan" | "permintaan";

const TABS: { key: InventoryTab; label: string; icon: typeof Boxes; warna: string }[] = [
  { key: "stok", label: "Stok", icon: Boxes, warna: "var(--accent-blue)" },
  { key: "in", label: "Stock In", icon: ArrowDownCircle, warna: "var(--accent-green)" },
  { key: "out", label: "Stock Out", icon: ArrowUpCircle, warna: "var(--accent-red)" },
  { key: "rusak", label: "Expired & Rusak", icon: PackageX, warna: "var(--accent-amber)" },
  { key: "laporan", label: "Laporan Harian", icon: HeartPulse, warna: "#db2777" },
  { key: "permintaan", label: "Permintaan Obat/Barang", icon: ClipboardList, warna: "#7c3aed" },
];

// The look of a page's main tabs (here and Koperasi): underlined, like the other pages' tabs - the open one green with a
// green line, the rest quiet grey. Sub-tabs inside a tab use SEG_BAR / segCls (smaller, grey segmented control), so
// the two levels never look alike.
export const TAB_BAR = "flex flex-wrap gap-x-1 border-b border-[var(--border)]";
export const tabCls = (active: boolean) =>
  `inline-flex items-center gap-1.5 px-3.5 py-2.5 -mb-px text-sm font-medium border-b-2 transition-colors ${
    active
      ? "border-[var(--primary)] text-[var(--primary)]"
      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border)]"
  }`;
export const SEG_BAR = "inline-flex flex-wrap gap-0.5 p-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-soft)]";
export const segCls = (active: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition ${
    active ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
  }`;

// The active tab lives in the URL (?tab=in / ?tab=out) so a tab can be linked and survives a reload.
export function useInventoryTab(): [InventoryTab, (t: InventoryTab) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: InventoryTab = raw === "in" || raw === "out" || raw === "laporan" || raw === "rusak" || raw === "permintaan" ? raw : "stok";
  const setTab = (t: InventoryTab) =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        // A transaction opened from the activity log (?tx=) is on its own tab only.
        next.delete("tx");
        if (t === "stok") next.delete("tab");
        else next.set("tab", t);
        return next;
      },
      { replace: true }
    );
  return [tab, setTab];
}

// Switching tab: the page keeps its height for a moment while the new tab loads, so a shorter (still loading) tab
// doesn't make the page jump up and down. Also used by the Koperasi tabs.
let lepasTinggi: ReturnType<typeof setTimeout> | undefined;
export function tahanTinggiHalaman() {
  const root = document.documentElement;
  root.style.minHeight = `${root.scrollHeight}px`;
  clearTimeout(lepasTinggi);
  lepasTinggi = setTimeout(() => (root.style.minHeight = ""), 1500);
}

// Stok · Stock In · Stock Out switcher shown under an inventory page's title.
export function InventoryTabs({ value, onChange, laporan = false }: { value: InventoryTab; onChange: (t: InventoryTab) => void; laporan?: boolean }) {
  return (
    <div className={TAB_BAR} role="tablist">
      {TABS.filter((t) => laporan || (t.key !== "laporan" && t.key !== "rusak" && t.key !== "permintaan")).map(({ key, label, icon: Icon }) => {
        const active = value === key;
        return (
          <button key={key} role="tab" aria-selected={active} onClick={() => (key !== value && tahanTinggiHalaman(), onChange(key))} className={tabCls(active)}>
            <Icon size={16} /> {label}
          </button>
        );
      })}
    </div>
  );
}
