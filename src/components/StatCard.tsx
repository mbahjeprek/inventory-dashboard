import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

type Tone = "blue" | "green" | "amber" | "red";

const toneClasses: Record<Tone, string> = {
  blue: "bg-[var(--accent-blue-bg)] border-[var(--accent-blue-border)] text-[var(--accent-blue)]",
  green: "bg-[var(--accent-green-bg)] border-[var(--accent-green-border)] text-[var(--accent-green)]",
  amber: "bg-[var(--accent-amber-bg)] border-[var(--accent-amber-border)] text-[var(--accent-amber)]",
  red: "bg-[var(--accent-red-bg)] border-[var(--accent-red-border)] text-[var(--accent-red)]",
};

// The card's strong colour (left edge, icon badge, value) and its soft tint (label band) - the same look as the
// Tenaga Kerja & Areal headline tiles.
const TONE: Record<Tone, { main: string; soft: string }> = {
  blue: { main: "#1e5bb5", soft: "#e8f0fc" },
  green: { main: "#15803d", soft: "#e7f6ec" },
  amber: { main: "#b45309", soft: "#fdf1e2" },
  red: { main: "#b91c1c", soft: "#fdecec" },
};

// A pill in the card's colour, for the word of a label that should stand out (e.g. the BBM jenis).
export const StatSorot = ({ tone = "blue", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={`inline-block px-1.5 py-px rounded border font-bold text-[13px] leading-tight ${toneClasses[tone]}`}>{children}</span>
);

// A card's in / out over a period, as two tinted boxes with the numbers in bold (Stock In green, Stock Out red).
export function StatArus({ periode, masuk, keluar, satuan }: { periode?: ReactNode; masuk: number; keluar: number; satuan: string }) {
  const n = (x: number) => x.toLocaleString("id-ID");
  return (
    <div>
      {periode && <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">{periode}</div>}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg px-2.5 py-1.5 bg-[#e7f6ec] border border-[#bfe5cc]">
          <div className="text-[11px] font-semibold text-[#15803d]">▲ Stock In</div>
          <div className="text-[15px] font-extrabold tabular-nums text-[#15803d]">
            {n(masuk)} <span className="text-[11px] font-semibold">{satuan}</span>
          </div>
        </div>
        <div className="rounded-lg px-2.5 py-1.5 bg-[#fdecec] border border-[#f5c6c6]">
          <div className="text-[11px] font-semibold text-[#b91c1c]">▼ Stock Out</div>
          <div className="text-[15px] font-extrabold tabular-nums text-[#b91c1c]">
            {n(keluar)} <span className="text-[11px] font-semibold">{satuan}</span>
          </div>
        </div>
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
      className={`bg-[var(--bg-card)] border rounded-xl overflow-hidden text-left w-full min-w-0 shadow-sm ${
        active ? "ring-2 ring-offset-1" : "border-[var(--border)]"
      } ${onClick ? "cursor-pointer hover:shadow-md hover:-translate-y-0.5 transition" : ""}`}
      style={{ borderLeft: `5px solid ${t.main}`, ...(active ? { borderColor: t.main, ["--tw-ring-color" as string]: t.main } : {}) }}
    >
      <div className="flex items-center gap-3 px-3 sm:px-4 py-2.5" style={{ background: t.soft }}>
        <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0 text-white shadow-sm" style={{ background: t.main }}>
          <Icon size={20} />
        </span>
        <div className="min-w-0 text-[13px] font-semibold leading-snug text-[var(--text-primary)]">{labelNode ?? label}</div>
      </div>
      <div className="px-3 sm:px-4 pt-2 pb-3">
        <div
          className={`leading-tight font-extrabold tabular-nums break-words ${String(value).length > 11 ? "text-[20px] sm:text-[22px]" : "text-[26px] sm:text-[30px]"}`}
          style={{ color: t.main }}
        >
          {value}
          {suffix && <span className="text-sm font-semibold text-[var(--text-secondary)] ml-1.5">{suffix}</span>}
        </div>
        {footer && <div className="mt-2 pt-2 border-t border-[var(--border)]">{footer}</div>}
      </div>
    </Tag>
  );
}
