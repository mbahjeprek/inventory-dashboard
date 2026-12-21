import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

type Tone = "blue" | "green" | "amber" | "red";

// Clean and firm: a white card, the figure big, bold and dark; colour only in the small icon circle (what kind) and in
// the in / out lines (green in, red out).
const TONE: Record<Tone, { main: string; soft: string }> = {
  blue: { main: "#1e5bb5", soft: "#eaf1fc" },
  green: { main: "#15803d", soft: "#e8f6ed" },
  amber: { main: "#b45309", soft: "#fdf2e4" },
  red: { main: "#b91c1c", soft: "#fdeded" },
};

// The word of a label that should stand out (e.g. the BBM jenis): bold, in the card's colour.
export const StatSorot = ({ tone = "blue", children }: { tone?: Tone; children: ReactNode }) => (
  <span className="font-bold" style={{ color: TONE[tone].main }}>
    {children}
  </span>
);

// A card's in / out over a period: two short lines, the numbers bold (in green, out red).
export function StatArus({ periode, masuk, keluar, satuan }: { periode?: ReactNode; masuk: number; keluar: number; satuan: string }) {
  const n = (x: number) => x.toLocaleString("id-ID");
  return (
    <div className="space-y-1">
      {periode && <div className="text-[11px] text-[var(--text-muted)]">{periode}</div>}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[13px]">
        <span className="text-[var(--text-secondary)]">
          <span className="text-[#15803d]">▲</span> Masuk{" "}
          <b className="tabular-nums text-[#15803d]">
            {n(masuk)} {satuan}
          </b>
        </span>
        <span className="text-[var(--text-secondary)]">
          <span className="text-[#b91c1c]">▼</span> Keluar{" "}
          <b className="tabular-nums text-[#b91c1c]">
            {n(keluar)} {satuan}
          </b>
        </span>
      </div>
    </div>
  );
}

export function StatCard({
  label,
  labelNode,
  value,
  icon: Icon,
  tone = "blue",
  suffix,
  onClick,
  active = false,
  footer,
  title,
}: {
  label: string;
  // Shown instead of label (which stays the tooltip text), e.g. with a StatSorot.
  labelNode?: ReactNode;
  value: string | number;
  icon: LucideIcon;
  tone?: Tone;
  suffix?: string;
  onClick?: () => void;
  active?: boolean;
  footer?: ReactNode;
  // Tooltip for a clickable card (default: show / clear its list).
  title?: string;
}) {
  const Tag = onClick ? "button" : "div";
  const t = TONE[tone];
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, title: title ?? (active ? "Tampilkan semua barang" : `Lihat daftar ${label}`) } : {})}
      className={`bg-white border rounded-xl p-4 text-left w-full min-w-0 transition ${
        active ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/25 shadow-sm" : "border-[var(--border-soft)] shadow-[0_1px_2px_rgba(16,24,40,0.05)]"
      } ${onClick ? "cursor-pointer hover:border-[var(--border)] hover:shadow-md" : ""}`}
    >
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: t.soft, color: t.main }}>
          <Icon size={16} />
        </span>
        <div className="min-w-0 text-[13px] font-medium leading-snug text-[var(--text-secondary)]">{labelNode ?? label}</div>
      </div>
      <div
        className={`mt-2.5 leading-tight font-bold tracking-tight tabular-nums text-[var(--text-primary)] break-words ${
          String(value).length > 11 ? "text-[20px] sm:text-[22px]" : "text-[26px] sm:text-[28px]"
        }`}
      >
        {value}
        {suffix && <span className="text-sm font-medium text-[var(--text-muted)] ml-1.5">{suffix}</span>}
      </div>
      {footer && <div className="mt-3 pt-3 border-t border-[var(--border-soft)]">{footer}</div>}
    </Tag>
  );
}
