import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { btnBiasa } from "../lib/ui";

// "Lainnya ▾": the page's less used actions in one menu, so the header keeps one main action and a few others.
// The children (ActivityLogButton, DokumenButton ... - each a button with its own pop-up) stay mounted while the menu
// is shut: the menu is only folded to nothing, and their pop-ups (position: fixed) still show over the page. Each
// child's own button is drawn as a menu row; a click on one shuts the menu.
export function MenuLainnya({ children, label = "Lainnya" }: { children: ReactNode; label?: string }) {
  const [buka, setBuka] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!buka) return;
    const luar = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setBuka(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setBuka(false);
    document.addEventListener("mousedown", luar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", luar);
      document.removeEventListener("keydown", esc);
    };
  }, [buka]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setBuka((b) => !b)} className={btnBiasa} aria-expanded={buka}>
        <MoreHorizontal size={16} /> {label} <ChevronDown size={14} className={`transition-transform ${buka ? "rotate-180" : ""}`} />
      </button>
      <div
        ref={panel}
        onClickCapture={(e) => {
          const b = (e.target as HTMLElement).closest("button");
          if (b && b.parentElement === panel.current) setBuka(false);
        }}
        className={`${
          buka ? "absolute right-0 top-full mt-1.5 z-40 w-64 py-1.5 bg-white border border-[var(--border)] rounded-xl shadow-lg flex flex-col" : "absolute w-0 h-0 overflow-hidden"
        } [&>button]:w-full [&>button]:justify-start [&>button]:gap-2.5 [&>button]:rounded-none [&>button]:border-0 [&>button]:bg-transparent [&>button]:px-3.5 [&>button]:py-2 [&>button]:text-sm [&>button]:font-normal [&>button]:text-[var(--text-primary)] [&>button]:shadow-none [&>button:hover]:bg-[var(--bg-subtle)]`}
      >
        {children}
      </div>
    </div>
  );
}
