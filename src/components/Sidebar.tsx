import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Package,
  Users,
  Fuel,
  Truck,
  ChevronDown,
  Search,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
  X,
  KeyRound,
  LayoutDashboard,
  Sprout,
  Pill,
  Stethoscope,
  Activity,
  ClipboardCheck,
  Signature,
  Droplet,
  ArrowLeftRight,
  Contact,
  MapPin,
  Grid3x3,
  Map as MapIcon,
  ShoppingBasket,
  FolderOpen,
  HardHat,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useEstateFilter } from "../hooks/useEstateFilter";
import { usePersetujuan } from "../hooks/usePersetujuan";
import { useOpenPinjaman } from "../hooks/useOpenPinjaman";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { canModule, modulDiEstate, hasDashboard, pageAllowed, persetujuanMenu, userEstates, OPNAME_PATH, PINJAMAN_PATH, PASIEN_PATH, KOPERASI_PATH, KENDARAAN_PATH, TK_KEBUN, DOKUMEN_PATH, PENJUALAN_BBM_PATH, SOP_PATH, PERSETUJUAN_PATH, type Module } from "../lib/access";

// subtitle: shown only on the active menu, which grows into a gold card (see NavRow). children: a menu that opens
// its own sub-menus when clicked (e.g. WJA > Lubakan, Tagul); `to` is then unused.
type NavItem = { to: string; label: string; icon: typeof Package; subtitle?: string; children?: NavItem[] };
type NavSection = { title?: string; collapsible?: boolean; items: NavItem[] };

// Every inventory module has one page per estate. The sidebar shows one estate picker plus one link
// per module, so switching estate (same module) or module (same estate) is a single click.
const ESTATES = [
  { code: "NILAM", label: "Nilam", suffix: "" },
  { code: "FIRUS", label: "Firus", suffix: "-firus" },
  { code: "ZAMRUD", label: "Zamrud", suffix: "-zamrud" },
  { code: "KNS", label: "KNS", suffix: "-kns" },
  { code: "WJA", label: "WJA", suffix: "-wja" },
];

type ModuleLink = { key: Module; icon: typeof Package; title: string; base: string; subtitle: string; slug: string };

const MODULE_LINKS: ModuleLink[] = [
  { key: "GUDANG", icon: Package, title: "Gudang", base: "/inventory", subtitle: "Stok barang · In & Out", slug: "gudang" },
  { key: "BBM", icon: Fuel, title: "BBM", base: "/inventory-bbm", subtitle: "Solar · Pemakaian", slug: "bbm" },
  { key: "PUPUK", icon: Sprout, title: "Pupuk", base: "/inventory-pupuk", subtitle: "Stok & penyaluran", slug: "pupuk" },
  { key: "OLI", icon: Droplet, title: "Oli", base: "/inventory-oli", subtitle: "Stok & pemakaian", slug: "oli" },
  { key: "KLINIK", icon: Stethoscope, title: "Klinik", base: "/inventory-klinik", subtitle: "Obat · Pasien", slug: "klinik" },
];

// "Semua estate" in the picker: the module links open that menu's all-estate page (SemuaEstatePage).
const ALL = "ALL";
const pathFor = (m: ModuleLink, estate: string) =>
  estate === ALL ? `/semua-estate/${m.slug}` : m.base + (ESTATES.find((e) => e.code === estate)?.suffix ?? "");

// "/inventory-bbm-kns" -> { BBM, KNS }, "/semua-estate/bbm" -> { BBM, ALL }; null for any other page.
function pageOf(pathname: string): { module: ModuleLink; estate: string } | null {
  for (const m of MODULE_LINKS) {
    if (pathFor(m, ALL) === pathname) return { module: m, estate: ALL };
    for (const e of ESTATES) if (pathFor(m, e.code) === pathname) return { module: m, estate: e.code };
  }
  return null;
}

const LAST_ESTATE_KEY = "sidebar-estate";

const navSections: NavSection[] = [
  {
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, subtitle: "Ringkasan semua estate" },
      { to: PERSETUJUAN_PATH, label: "Persetujuan", icon: Signature, subtitle: "Permintaan Obat, Barang & Berita Acara" },
    ],
  },
  {
    title: "Inventory",
    collapsible: true,
    items: [
      { to: OPNAME_PATH, label: "Stok Opname", icon: ClipboardCheck, subtitle: "Hitung fisik vs sistem" },
      { to: PINJAMAN_PATH, label: "Pinjaman", icon: ArrowLeftRight, subtitle: "Pinjaman & transfer antar estate" },
    ],
  },
  // Usaha: what the company sells (Koperasi; Penjualan BBM later).
  {
    title: "Usaha",
    items: [
      { to: KOPERASI_PATH, label: "Koperasi PT.AKSS", icon: ShoppingBasket, subtitle: "Stock Out & Potong Gaji" },
      { to: PENJUALAN_BBM_PATH, label: "Penjualan BBM", icon: Fuel, subtitle: "Station AKSS · WJA · KNS ke kontraktor" },
    ],
  },
  {
    title: "Operasional",
    // Tenaga Kerja & Areal: one menu per PT that opens its estates; then the vehicles.
    items: [
      ...(["WJA", "KNS"] as const).map((pt) => ({
        to: `#tk-${pt}`,
        label: `Tenaga Kerja ${pt}`,
        icon: HardHat,
        children: TK_KEBUN.filter((k) => k.pt === pt).map((k) => ({ to: k.path, label: k.kebun, icon: MapPin, subtitle: `${pt} · Pekerja & areal sejak awal` })),
      })),
      { to: KENDARAAN_PATH, label: "Kendaraan & Alat Berat", icon: Truck, subtitle: "Unit, kondisi & downtime PT.AKSS" },
    ],
  },
  {
    title: "Data Master",
    collapsible: true,
    items: [
      { to: "/master-barang", label: "Barang", icon: Package, subtitle: "Daftar barang gudang" },
      { to: "/master-obat", label: "Obat", icon: Pill, subtitle: "Daftar obat klinik" },
      { to: PASIEN_PATH, label: "Pasien", icon: Contact, subtitle: "Data pasien klinik" },
      { to: "/master-oli", label: "Oli", icon: Droplet, subtitle: "Jenis oli" },
      { to: "/master-pupuk", label: "Pupuk", icon: Sprout, subtitle: "Jenis pupuk" },
      { to: "/karyawan", label: "Karyawan", icon: Users, subtitle: "Data karyawan" },
      { to: "/alat-berat", label: "Kode Unit BBM", icon: Truck, subtitle: "Daftar unit yang dipilih saat input BBM" },
      { to: "/master-blok", label: "Blok", icon: Grid3x3, subtitle: "Blok kebun" },
      { to: "/peta-blok", label: "Peta Blok", icon: MapIcon, subtitle: "Peta kebun" },
    ],
  },
  {
    title: "Administrasi",
    collapsible: true,
    items: [
      { to: "/users", label: "Pengguna", icon: KeyRound, subtitle: "Akun & hak akses" },
      { to: "/log-user", label: "Log Aktivitas User", icon: Activity, subtitle: "Riwayat aksi pengguna" },
      { to: DOKUMEN_PATH, label: "Dokumen & Link", icon: FolderOpen, subtitle: "No, nama, PIC & link" },
      { to: SOP_PATH, label: "Daftar SOP", icon: ClipboardCheck, subtitle: "SOP per bagian & status" },
    ],
  },
];

// Clean: one colour for every section (white icons on the green); only the active menu stands out, as a white pill.
// The tones stay listed for a section mark that may come back, but toneOf gives the one quiet colour.
const SECTION_TONE: Record<string, string> = {
  Inventory: "#2dd4bf",
  Koperasi: "#f472b6",
  "Tenaga Kerja & Areal": "#fb923c",
  Kendaraan: "#a78bfa",
  "Master Data": "#7dd3fc",
  Monitoring: "#fb7185",
};
const ITEM_TONE: Record<string, string> = { "/": "#7dd3fc", [PERSETUJUAN_PATH]: "#fbbf24" };
void SECTION_TONE;
void ITEM_TONE;
const toneOf = (_section?: string, _to?: string) => "#ffffff";

const isPathActive = (to: string, pathname: string) => to === pathname || (to !== "/" && pathname.startsWith(`${to}/`));

// One menu row. Idle: a compact icon + label line. Active: it grows into a gold card - the icon in a round
// badge, a bolder label and the subtitle sliding open - so moving between menus visibly moves the card.
function NavRow({
  to,
  label,
  icon: Icon,
  subtitle,
  active,
  minimized,
  badge,
  badgeInfo,
  tone = "#b9f0c9",
}: NavItem & { active: boolean; minimized: boolean; badge?: number; badgeInfo?: boolean; tone?: string }) {
  return (
    <NavLink
      to={to}
      end={to === "/"}
      title={minimized ? label : subtitle}
      className={`group relative flex items-center rounded-lg transition-colors duration-150 ${minimized ? "justify-center h-10" : "gap-2.5 pl-3 pr-2 h-9"} ${
        active ? "bg-white/[0.14] text-white" : "text-white/75 hover:bg-white/[0.07] hover:text-white"
      }`}
    >
      {/* the open page: a gold bar on the left edge */}
      {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#e0b84c]" />}
      <span className="relative shrink-0 flex items-center justify-center">
        <Icon size={17} strokeWidth={active ? 2.2 : 1.9} style={{ color: active ? "#f3d27a" : tone, opacity: active ? 1 : 0.8 }} />
        {minimized && !!badge && (
          <span className={`absolute -top-2 -right-2.5 min-w-4 h-4 px-1 rounded-full text-[10px] font-bold leading-4 text-center text-white ${badgeInfo ? "bg-white/25" : "bg-[#d9483b]"}`}>{badge}</span>
        )}
      </span>
      {!minimized && <span className={`flex-1 min-w-0 truncate text-[13.5px] ${active ? "font-semibold" : "font-medium"}`}>{label}</span>}
      {!minimized && !!badge && (
        <span className={`shrink-0 min-w-5 h-5 px-1.5 rounded-full text-[11px] leading-5 text-center ${badgeInfo ? "bg-white/15 text-white/80 font-semibold" : "bg-[#d9483b] text-white font-bold"}`}>{badge}</span>
      )}
    </NavLink>
  );
}

const SIDEBAR_COLLAPSED_KEY = "sidebar-collapsed";

const DESKTOP_QUERY = "(min-width: 768px)";

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

export function Sidebar({ mobileOpen = false, onMobileClose }: { mobileOpen?: boolean; onMobileClose?: () => void }) {
  const { user, logout } = useAuth();
  const [changingPassword, setChangingPassword] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [groupCollapsed, setGroupCollapsed] = useState<Record<string, boolean>>({});
  // A menu with sub-menus (Tenaga Kerja > WJA / KNS): open while one of its pages is open, or when clicked.
  const [subOpen, setSubOpen] = useState<Record<string, boolean>>({});
  const isDesktop = useIsDesktop();
  const [minimizedPref, setMinimized] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, minimizedPref ? "1" : "0");
    } catch {
      // ignore
    }
  }, [minimizedPref]);

  // The phone drawer always shows full labels; the icon-only mode is a desktop preference.
  const minimized = minimizedPref && isDesktop;

  const pickedEstates = useEstateFilter((s) => s.picked);
  const openLoans = useOpenPinjaman((s) => s.loans.length);
  const menunggu = usePersetujuan((s) => s.jumlah?.total ?? 0);

  // Inventory menus list the estates the account may open (narrowed to the ones picked on the
  // dashboard, if any) and only the modules it may view. Master data / monitoring pages follow their
  // own permission. Stock In / Stock Out live as tabs inside each Gudang/Klinik page. The server
  // enforces the same rules (app.ts requiredPerms / estateAllowed).
  const ownEstates = userEstates(user);
  const picked = pickedEstates.filter((e) => ownEstates.includes(e));
  const shownEstates = picked.length ? picked : ownEstates;
  const shownEstateList = ESTATES.filter((e) => shownEstates.includes(e.code));
  const moduleLinks = MODULE_LINKS.filter((m) => canModule(user, m.key));

  const visibleSections = navSections
    // An account without an inventory module has no main Dashboard: only the pages it can open show.
    .map((s) => ({
      ...s,
      items: s.items
        .map((it) => (it.children ? { ...it, children: it.children.filter((c) => pageAllowed(user, c.to)) } : it))
        .filter((it) =>
          it.children ? it.children.length > 0 : it.to === "/" ? hasDashboard(user) : it.to === PERSETUJUAN_PATH ? persetujuanMenu(user) || menunggu > 0 : pageAllowed(user, it.to)
        ),
    }))
    .filter((s) => (s.title === "Inventory" ? moduleLinks.length > 0 || s.items.length > 0 : s.items.length > 0));

  // The estate the module links point at: the current page's estate, else the last one used (while
  // it's still one of this account's estates), else the first.
  const current = pageOf(location.pathname);
  const [chosenEstate, setChosenEstate] = useState(() => {
    try {
      return localStorage.getItem(LAST_ESTATE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const multi = shownEstateList.length > 1;
  const usable = (code: string) => shownEstates.includes(code) || (code === ALL && multi);
  const activeEstate = current && usable(current.estate) ? current.estate : usable(chosenEstate) ? chosenEstate : shownEstateList[0]?.code;
  // Modul per estate: the module links of the chosen estate are only the modules allowed there.
  const linksHere = moduleLinks.filter((m) => !activeEstate || activeEstate === ALL || modulDiEstate(user, activeEstate, m.key));
  const activeEstateLabel = activeEstate === ALL ? "Semua estate" : (ESTATES.find((e) => e.code === activeEstate)?.label ?? "");
  // Cari menu: narrows every section to the menus whose name (or note) has the words typed.
  const [cariMenu, setCariMenu] = useState("");
  const cocok = (it: NavItem) => {
    const q = cariMenu.trim().toLowerCase();
    return !q || `${it.label} ${it.subtitle ?? ""}`.toLowerCase().includes(q);
  };
  const cariRef = useRef<HTMLInputElement>(null);
  // Every menu this account can open, flat: Enter in Cari menu opens the first match; the open one names the browser tab.
  const semuaMenu: NavItem[] = [
    ...linksHere.map((m) => ({ to: pathFor(m, activeEstate ?? ""), label: m.title, icon: m.icon, subtitle: m.subtitle })),
    ...visibleSections.flatMap((s) => s.items.flatMap((it) => (it.children ? it.children : [it]))),
  ];
  const bukaHasilPertama = () => {
    const first = semuaMenu.find(cocok);
    if (!first) return;
    setCariMenu("");
    cariRef.current?.blur();
    navigate(first.to);
  };
  // Ctrl+K (or "/" outside a field) jumps to Cari menu, opening the sidebar first when it is small.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const diField = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !diField)) {
        if (!isDesktop) return;
        e.preventDefault();
        setMinimized(false);
        setTimeout(() => cariRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDesktop]);
  // Browser tab title: the open menu (and estate), so several open tabs can be told apart.
  useEffect(() => {
    const nama = current
      ? `${current.module.title} ${current.estate === ALL ? "Semua Estate" : (ESTATES.find((e) => e.code === current.estate)?.label ?? "")}`
      : semuaMenu.filter((it) => isPathActive(it.to, location.pathname)).sort((a, b) => b.to.length - a.to.length)[0]?.label;
    document.title = nama ? `${nama.trim()} · Inventory Agro` : "Inventory Agro Barokah";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, semuaMenu.length]);

  useEffect(() => {
    if (!current) return;
    setChosenEstate(current.estate);
    try {
      localStorage.setItem(LAST_ESTATE_KEY, current.estate);
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // On an inventory page, picking another estate opens the same module (and tab) there; elsewhere
  // it only changes where the module links go.
  const pickEstate = (code: string) => {
    setChosenEstate(code);
    try {
      localStorage.setItem(LAST_ESTATE_KEY, code);
    } catch {
      // ignore
    }
    if (current) {
      const tab = new URLSearchParams(location.search).get("tab");
      navigate(pathFor(current.module, code) + (tab ? `?tab=${tab}` : ""));
    }
  };

  return (
    <>
    {mobileOpen && <div className="md:hidden fixed inset-0 z-40 bg-black/40" onClick={onMobileClose} />}
    <aside
      className={`${
        minimized ? "w-[68px]" : "w-[260px] md:w-[240px]"
      } shrink-0 bg-[var(--bg-sidebar)] text-white flex flex-col h-screen top-0 z-50 fixed left-0 md:sticky transition-[width,transform] duration-200 ${
        mobileOpen ? "translate-x-0" : "-translate-x-full"
      } md:translate-x-0`}
    >
      <div
        className={`flex items-center py-4 mb-3 border-b border-white/10 ${
          minimized ? "flex-col gap-3 justify-center px-0" : "justify-between px-5 gap-2"
        }`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${minimized ? "flex-col" : ""}`}>
          <span className="w-9 h-9 shrink-0 rounded-xl bg-white flex items-center justify-center">
            <img src="/logo-agro.png" alt="Agro" className="w-6 h-6 object-contain" />
          </span>
          {!minimized && (
            <div className="min-w-0 leading-tight">
              <div className="text-[10px] font-semibold tracking-[0.16em] text-white/60 uppercase">Management</div>
              <div className="font-bold text-[15px] truncate">Inventory Agro</div>
            </div>
          )}
        </div>
        <button onClick={onMobileClose} title="Tutup menu" className="md:hidden p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10 shrink-0">
          <X size={18} />
        </button>
        <button
          onClick={() => setMinimized((m) => !m)}
          title={minimized ? "Perbesar sidebar" : "Perkecil sidebar"}
          className="hidden md:block p-1.5 rounded-md text-white/50 hover:text-white hover:bg-white/10 shrink-0"
        >
          {minimized ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
        </button>
      </div>

      {!minimized && (
        <div className="px-3 pb-2">
          <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-white/[0.08] focus-within:bg-white/[0.12] focus-within:ring-1 focus-within:ring-white/25">
            <Search size={15} className="shrink-0 text-white/50" />
            <input
              ref={cariRef}
              value={cariMenu}
              onChange={(e) => setCariMenu(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setCariMenu("");
                if (e.key === "Enter") bukaHasilPertama();
              }}
              placeholder="Cari menu... (Ctrl+K)"
              title="Ketik nama menu lalu Enter untuk membukanya"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-white/45 outline-none !border-0 focus-visible:!outline-none"
            />
            {cariMenu && (
              <button onClick={() => setCariMenu("")} title="Hapus" className="text-white/50 hover:text-white">
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}
      <nav className="flex-1 px-3 pb-3 space-y-3 overflow-y-auto overflow-x-hidden [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.2)_transparent]">
        {visibleSections.map((section, i) => {
          // Sections start closed (except Inventory, or the only section an account has, e.g. Koperasi) so the
          // sidebar stays short; a closed section that holds the current page shows a dot so it's still clear where you are.
          const isOpen =
            minimized || !!cariMenu || !section.collapsible
              ? true
              : !(groupCollapsed[section.title!] ?? (section.title !== "Inventory" && visibleSections.filter((x) => x.title).length > 1));
          const hasActive =
            section.items.some((it) => isPathActive(it.to, location.pathname) || !!it.children?.some((c) => isPathActive(c.to, location.pathname))) ||
            (section.title === "Inventory" && !!current);

          if (
            cariMenu &&
            !section.items.some((it) => cocok(it) || it.children?.some(cocok)) &&
            !(section.title === "Inventory" && moduleLinks.some((m) => cocok({ to: "", label: m.title, icon: m.icon, subtitle: m.subtitle })))
          )
            return null;
          return (
            <div key={section.title ?? i} className="space-y-0.5">
              {section.title && !minimized && !section.collapsible && (
                <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-[10px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                  <span className="shrink-0">{section.title}</span>
                  <span className="flex-1 h-px bg-white/10" />
                </div>
              )}

              {section.title && !minimized && section.collapsible && (
                <button
                  onClick={() =>
                    setGroupCollapsed((c) => ({ ...c, [section.title!]: isOpen }))
                  }
                  className="w-full flex items-center justify-between gap-2 px-3 pt-2 pb-1 rounded-md text-[10px] font-semibold tracking-[0.14em] text-white/45 uppercase hover:text-white"
                >
                  <span className="flex items-center gap-2">
                      {section.title}
                    {!isOpen && hasActive && <span className="w-1.5 h-1.5 rounded-full bg-[#f3d27a]" />}
                  </span>
                  <span className="flex-1" />
                  <ChevronDown size={12} className={`transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                </button>
              )}

              {isOpen && !cariMenu && section.title === "Inventory" && shownEstateList.length > 1 && (
                <div className={minimized ? "pb-1 space-y-0.5" : "flex flex-wrap gap-1 px-1 pb-1.5"}>
                  {[{ code: ALL, label: "Semua" }, ...shownEstateList].map((e) => {
                    const on = e.code === activeEstate;
                    return (
                      <button
                        key={e.code}
                        onClick={() => pickEstate(e.code)}
                        title={e.code === ALL ? "Semua estate" : `Estate ${e.label}`}
                        className={`rounded-md text-[11px] font-semibold transition-colors ${minimized ? "w-full py-1" : "px-2 py-1"} ${
                          on ? "bg-[#f3d27a] text-[var(--primary-dark)]" : "bg-white/[0.08] text-white/70 hover:bg-white/15 hover:text-white"
                        }`}
                      >
                        {minimized ? (e.code === ALL ? "ALL" : e.label.slice(0, 3).toUpperCase()) : e.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {isOpen &&
                section.title === "Inventory" &&
                activeEstate &&
                linksHere.filter((m) => cocok({ to: "", label: m.title, icon: m.icon, subtitle: m.subtitle })).map((m) => (
                  <NavRow
                    key={m.key}
                    to={pathFor(m, activeEstate)}
                    label={m.title}
                    icon={m.icon}
                    subtitle={`${activeEstateLabel} · ${m.subtitle}`}
                    active={current?.module.key === m.key}
                    minimized={minimized}
                    tone={toneOf(section.title)}
                  />
                ))}

              {isOpen &&
                section.items.map((it) => {
                  if (!it.children) return null;
                  const anak = cocok(it) ? it.children : it.children.filter(cocok);
                  if (!anak.length) return null;
                  const anakAktif = it.children.some((c) => isPathActive(c.to, location.pathname));
                  const buka = minimized || !!cariMenu || (subOpen[it.to] ?? anakAktif);
                  return (
                    <div key={it.to}>
                      {!minimized && (
                        <button
                          onClick={() => setSubOpen((o) => ({ ...o, [it.to]: !buka }))}
                          title={`${it.label} · ${it.children.length} estate`}
                          className={`group w-full flex items-center gap-2.5 pl-3 pr-2 h-9 rounded-lg text-[13.5px] font-medium transition-colors ${
                            anakAktif || buka ? "text-white" : "text-white/75 hover:bg-white/[0.07] hover:text-white"
                          }`}
                        >
                          <it.icon size={17} strokeWidth={1.9} className="shrink-0 text-white/80" />
                          <span className="flex-1 text-left truncate">{it.label}</span>
                                                    {!buka && anakAktif && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          <ChevronDown size={14} className={`transition-transform ${buka ? "" : "-rotate-90"}`} />
                        </button>
                      )}
                      {buka && (
                        <div className={minimized ? "space-y-1" : "ml-6 pl-2 mt-1 mb-1 border-l-2 space-y-0.5"} style={minimized ? undefined : { borderColor: "rgba(255,255,255,0.18)" }}>
                          {anak.map((c) => (
                            <NavRow
                              key={c.to}
                              {...c}
                              label={minimized ? `${it.label} ${c.label}` : c.label}
                              active={isPathActive(c.to, location.pathname)}
                              minimized={minimized}
                              tone={toneOf(section.title)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

              {isOpen &&
                section.items.filter((it) => !it.children && cocok(it)).map((it) => (
                  <NavRow
                    key={it.to}
                    {...it}
                    active={isPathActive(it.to, location.pathname)}
                    minimized={minimized}
                    tone={toneOf(section.title, it.to)}
                    badge={it.to === PINJAMAN_PATH && openLoans > 0 ? openLoans : it.to === PERSETUJUAN_PATH && menunggu > 0 ? menunggu : undefined}
                    // Open loans are a count to know, not a task: a quiet badge. Red stays for Persetujuan (waiting on you).
                    badgeInfo={it.to === PINJAMAN_PATH}
                  />
                ))}
            </div>
          );
        })}
      </nav>

      <div className={`px-3 py-3 border-t border-white/10 ${minimized ? "flex flex-col items-center" : ""}`}>
        {!minimized && (
          <div className="flex items-center gap-2.5 px-2 py-2 mb-1" title={user?.nama}>
            <span className="w-8 h-8 shrink-0 rounded-full bg-white/15 text-white text-sm font-semibold flex items-center justify-center">
              {(user?.nama ?? "?").trim().charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold truncate">{user?.nama}</span>
              <span className="block text-[11px] text-white/60 truncate">{user?.role === "superuser" ? "Superuser" : user?.estates?.join(", ") || "Pengguna"}</span>
            </span>
          </div>
        )}
        <button
          onClick={() => setChangingPassword(true)}
          title="Ganti Password"
          className={`flex items-center gap-2 py-2 rounded-md text-sm text-white/60 hover:bg-white/10 hover:text-white ${
            minimized ? "justify-center px-0 w-full" : "px-2 w-full"
          }`}
        >
          <KeyRound size={16} className="shrink-0" />
          {!minimized && "Ganti Password"}
        </button>
        <button
          onClick={async () => {
            await logout();
            navigate("/login", { replace: true });
          }}
          title="Keluar"
          className={`flex items-center gap-2 py-2 rounded-md text-sm text-white/60 hover:bg-white/10 hover:text-white ${
            minimized ? "justify-center px-0 w-full" : "px-2 w-full"
          }`}
        >
          <LogOut size={16} className="shrink-0" />
          {!minimized && "Keluar"}
        </button>
      </div>
    </aside>
    {changingPassword && <ChangePasswordModal onClose={() => setChangingPassword(false)} />}
    </>
  );
}
