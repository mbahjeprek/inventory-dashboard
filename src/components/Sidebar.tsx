import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Package,
  Users,
  Fuel,
  Truck,
  ChevronDown,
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
  Check,
  ShoppingBasket,
  FolderOpen,
  HardHat,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useEstateFilter } from "../hooks/useEstateFilter";
import { usePersetujuan } from "../hooks/usePersetujuan";
import { useOpenPinjaman } from "../hooks/useOpenPinjaman";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { canModule, hasDashboard, pageAllowed, persetujuanMenu, userEstates, OPNAME_PATH, PINJAMAN_PATH, PASIEN_PATH, KOPERASI_PATH, KENDARAAN_PATH, TK_KEBUN, DOKUMEN_PATH, SOP_PATH, PERSETUJUAN_PATH, type Module } from "../lib/access";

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
      { to: PINJAMAN_PATH, label: "Pinjaman & Transfer", icon: ArrowLeftRight, subtitle: "Antar estate" },
    ],
  },
  { title: "Koperasi", items: [{ to: KOPERASI_PATH, label: "Koperasi PT.AKSS", icon: ShoppingBasket, subtitle: "Stock Out & Potong Gaji" }] },
  {
    title: "Tenaga Kerja & Areal",
    // One menu per PT; clicked, it shows its estates.
    items: (["WJA", "KNS"] as const).map((pt) => ({
      to: `#tk-${pt}`,
      label: pt,
      icon: HardHat,
      children: TK_KEBUN.filter((k) => k.pt === pt).map((k) => ({ to: k.path, label: k.kebun, icon: MapPin, subtitle: `${pt} · Pekerja & areal sejak awal` })),
    })),
  },
  { title: "Kendaraan", items: [{ to: KENDARAAN_PATH, label: "Kendaraan & Alat Berat", icon: Truck, subtitle: "Unit, kondisi & downtime PT.AKSS" }] },
  {
    title: "Master Data",
    collapsible: true,
    items: [
      { to: "/master-barang", label: "Barang", icon: Package, subtitle: "Daftar barang gudang" },
      { to: "/master-obat", label: "Obat", icon: Pill, subtitle: "Daftar obat klinik" },
      { to: PASIEN_PATH, label: "Pasien", icon: Contact, subtitle: "Data pasien klinik" },
      { to: "/master-oli", label: "Oli", icon: Droplet, subtitle: "Jenis oli" },
      { to: "/master-pupuk", label: "Pupuk", icon: Sprout, subtitle: "Jenis pupuk" },
      { to: "/karyawan", label: "Karyawan", icon: Users, subtitle: "Data karyawan" },
      { to: "/alat-berat", label: "Alat Berat", icon: Truck, subtitle: "Unit & kendaraan" },
      { to: "/master-blok", label: "Blok", icon: Grid3x3, subtitle: "Blok kebun" },
      { to: "/peta-blok", label: "Peta Blok", icon: MapIcon, subtitle: "Peta kebun" },
      { to: DOKUMEN_PATH, label: "Dokumen & Link", icon: FolderOpen, subtitle: "No, nama, PIC & link" },
      { to: SOP_PATH, label: "Daftar SOP", icon: ClipboardCheck, subtitle: "SOP per bagian & status" },
      { to: "/users", label: "Pengguna", icon: KeyRound, subtitle: "Akun & hak akses" },
    ],
  },
  {
    title: "Monitoring",
    collapsible: true,
    items: [{ to: "/log-user", label: "Log Aktivitas User", icon: Activity, subtitle: "Riwayat aksi pengguna" }],
  },
];

// Each section has its own accent - the icon tiles and the mark before its title - so a section is found by
// colour at a glance; the active menu stays the gold card.
const SECTION_TONE: Record<string, string> = {
  Inventory: "#2dd4bf",
  Koperasi: "#f472b6",
  "Tenaga Kerja & Areal": "#fb923c",
  Kendaraan: "#a78bfa",
  "Master Data": "#7dd3fc",
  Monitoring: "#fb7185",
};
const ITEM_TONE: Record<string, string> = { "/": "#7dd3fc", [PERSETUJUAN_PATH]: "#fbbf24" };
const toneOf = (section: string | undefined, to?: string) => (to && ITEM_TONE[to]) || (section && SECTION_TONE[section]) || "#b9f0c9";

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
  tone = "#b9f0c9",
}: NavItem & { active: boolean; minimized: boolean; badge?: number; tone?: string }) {
  return (
    <NavLink
      to={to}
      end={to === "/"}
      title={minimized ? label : undefined}
      className={`group relative flex items-center rounded-xl transition-all duration-200 ease-out ${
        minimized ? "justify-center p-1.5" : `gap-3 px-2 ${active ? "py-2.5" : "py-1.5"}`
      } ${active ? "bg-gradient-to-r from-[#f8d25c] to-[#f2b92e] text-[#1f3d12] shadow-lg shadow-black/20 ring-1 ring-white/40" : "text-white/85 hover:bg-white/[0.08] hover:text-white"}`}
    >
      <span
        className={`relative shrink-0 flex items-center justify-center rounded-lg transition-all duration-200 ${
          active ? "w-9 h-9 bg-[#1f3d12] shadow-inner" : "w-8 h-8 ring-1 ring-white/10 group-hover:scale-105"
        }`}
        style={active ? undefined : { background: `${tone}2e` }}
      >
        <Icon size={17} className="transition-colors duration-200" style={{ color: active ? "#f8d25c" : tone }} />
        {minimized && !!badge && (
          <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-[#ef4444] text-[10px] font-bold leading-4 text-center text-white ring-2 ring-[var(--bg-sidebar)]">
            {badge}
          </span>
        )}
      </span>
      {!minimized && (
        <span className="flex-1 min-w-0">
          <span className={`block leading-tight transition-all duration-200 ${active ? "text-[15px] font-bold" : "text-sm font-semibold"}`}>
            {label}
          </span>
          {subtitle && (
            <span className={`grid transition-all duration-200 ease-out ${active ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
              <span className="overflow-hidden">
                <span className="block text-[11px] leading-tight mt-0.5 text-[#1f3d12]/75">{subtitle}</span>
              </span>
            </span>
          )}
        </span>
      )}
      {!minimized && !!badge && (
        <span className="relative shrink-0">
          {!active && <span className="absolute inset-0 rounded-full bg-[#ef4444] animate-ping opacity-40" />}
          <span className="relative block min-w-5 h-5 px-1.5 rounded-full bg-[#ef4444] text-[11px] font-bold leading-5 text-center text-white shadow">{badge}</span>
        </span>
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
  const activeEstateLabel = activeEstate === ALL ? "Semua estate" : (ESTATES.find((e) => e.code === activeEstate)?.label ?? "");
  const [estateMenuOpen, setEstateMenuOpen] = useState(false);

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
        minimized ? "w-[68px]" : "w-[260px] md:w-[220px]"
      } shrink-0 bg-[var(--bg-sidebar)] bg-[linear-gradient(180deg,#1f6b45_0%,#195a3a_55%,#134a2f_100%)] text-white flex flex-col shadow-xl h-screen top-0 z-50 fixed left-0 md:sticky transition-[width,transform] duration-200 ${
        mobileOpen ? "translate-x-0" : "-translate-x-full"
      } md:translate-x-0`}
    >
      <div
        className={`flex items-center py-5 mb-2 border-b border-white/10 ${
          minimized ? "flex-col gap-3 justify-center px-0" : "justify-between px-5 gap-2"
        }`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${minimized ? "flex-col" : ""}`}>
          <span className="w-9 h-9 shrink-0 rounded-xl bg-white shadow-md ring-2 ring-[#f5c542]/60 flex items-center justify-center">
            <img src="/logo-agro.png" alt="Agro" className="w-6 h-6 object-contain" />
          </span>
          {!minimized && (
            <div className="min-w-0 leading-tight">
              <div className="text-[10px] font-bold tracking-[0.18em] text-[#f5c542] uppercase">Management</div>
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

      <nav className="flex-1 px-3 space-y-4 overflow-y-auto overflow-x-hidden">
        {visibleSections.map((section, i) => {
          // Sections start closed (except Inventory, or the only section an account has, e.g. Koperasi) so the
          // sidebar stays short; a closed section that holds the current page shows a dot so it's still clear where you are.
          const isOpen =
            minimized || !section.collapsible
              ? true
              : !(groupCollapsed[section.title!] ?? (section.title !== "Inventory" && visibleSections.filter((x) => x.title).length > 1));
          const hasActive =
            section.items.some((it) => isPathActive(it.to, location.pathname) || !!it.children?.some((c) => isPathActive(c.to, location.pathname))) ||
            (section.title === "Inventory" && !!current);

          return (
            <div key={section.title ?? i} className="space-y-1">
              {section.title && !minimized && !section.collapsible && (
                <div className="flex items-center gap-2 px-2 pt-1 pb-1 text-[10px] font-bold tracking-[0.14em] text-white/75 uppercase">
                  <span className="w-1 h-3.5 rounded-full" style={{ background: toneOf(section.title) }} />
                  <span className="shrink-0">{section.title}</span>
                  <span className="flex-1 h-px bg-white/10" />
                </div>
              )}

              {section.title && !minimized && section.collapsible && (
                <button
                  onClick={() =>
                    setGroupCollapsed((c) => ({ ...c, [section.title!]: isOpen }))
                  }
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-[10px] font-bold tracking-[0.14em] text-white/75 uppercase hover:text-white hover:bg-white/5"
                >
                  <span className="flex items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full" style={{ background: toneOf(section.title) }} />
                    {section.title}
                    {!isOpen && hasActive && <span className="w-1.5 h-1.5 rounded-full bg-[#f5c542]" />}
                  </span>
                  <span className="flex-1 h-px bg-white/10" />
                  <ChevronDown size={12} className={`transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                </button>
              )}

              {isOpen && section.title === "Inventory" && shownEstateList.length > 1 && (
                <div className="pb-1">
                  <button
                    onClick={() => setEstateMenuOpen((o) => !o)}
                    title="Pilih estate"
                    className={`w-full flex items-center rounded-md bg-white/10 hover:bg-white/15 text-white transition-colors ${
                      minimized ? "flex-col gap-0.5 py-1.5" : "gap-2 px-3 py-2"
                    }`}
                  >
                    <MapPin size={minimized ? 14 : 16} className="shrink-0 text-[#b9f0c9]" />
                    {minimized ? (
                      <span className="text-[10px] font-semibold">{activeEstate === ALL ? "ALL" : activeEstateLabel.slice(0, 3).toUpperCase()}</span>
                    ) : (
                      <>
                        <span className="flex-1 text-left text-sm">
                          <span className="text-white/55 text-xs">Estate </span>
                          <span className="font-semibold">{activeEstateLabel}</span>
                        </span>
                        <ChevronDown size={14} className={`transition-transform ${estateMenuOpen ? "rotate-180" : ""}`} />
                      </>
                    )}
                  </button>
                  {estateMenuOpen && (
                    <div className="mt-1 py-1 rounded-md bg-black/15">
                      {[{ code: ALL, label: "Semua estate" }, ...shownEstateList].map((e) => (
                        <button
                          key={e.code}
                          onClick={() => {
                            pickEstate(e.code);
                            setEstateMenuOpen(false);
                          }}
                          className={`w-full flex items-center py-1.5 text-sm transition-colors ${
                            minimized ? "justify-center text-[11px]" : "gap-2 pl-9 pr-3"
                          } ${
                            e.code === activeEstate
                              ? "text-white font-semibold"
                              : "text-white/65 hover:bg-white/10 hover:text-white"
                          }`}
                        >
                          <span className={`flex-1 ${minimized ? "text-center" : "text-left"} ${e.code === ALL && !minimized ? "italic" : ""}`}>
                            {minimized ? (e.code === ALL ? "ALL" : e.label.slice(0, 3).toUpperCase()) : e.label}
                          </span>
                          {!minimized && e.code === activeEstate && <Check size={14} className="text-[#b9f0c9]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isOpen &&
                section.title === "Inventory" &&
                activeEstate &&
                moduleLinks.map((m) => (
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
                  const anakAktif = it.children.some((c) => isPathActive(c.to, location.pathname));
                  const buka = minimized || (subOpen[it.to] ?? anakAktif);
                  return (
                    <div key={it.to}>
                      {!minimized && (
                        <button
                          onClick={() => setSubOpen((o) => ({ ...o, [it.to]: !buka }))}
                          className={`group w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-sm font-semibold transition-colors ${
                            anakAktif || buka ? "text-white bg-white/[0.06]" : "text-white/85 hover:bg-white/[0.08] hover:text-white"
                          }`}
                        >
                          <span className="w-8 h-8 shrink-0 rounded-lg ring-1 ring-white/10 flex items-center justify-center group-hover:scale-105 transition-transform" style={{ background: `${toneOf(section.title)}2e` }}>
                            <it.icon size={17} style={{ color: toneOf(section.title) }} />
                          </span>
                          <span className="flex-1 text-left">{it.label}</span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-white/10 text-white/70">{it.children.length} estate</span>
                          {!buka && anakAktif && <span className="w-1.5 h-1.5 rounded-full bg-[#f5c542]" />}
                          <ChevronDown size={14} className={`transition-transform ${buka ? "" : "-rotate-90"}`} />
                        </button>
                      )}
                      {buka && (
                        <div className={minimized ? "space-y-1" : "ml-6 pl-2 mt-1 mb-1 border-l-2 space-y-0.5"} style={minimized ? undefined : { borderColor: `${toneOf(section.title)}55` }}>
                          {it.children.map((c) => (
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
                section.items.filter((it) => !it.children).map((it) => (
                  <NavRow
                    key={it.to}
                    {...it}
                    active={isPathActive(it.to, location.pathname)}
                    minimized={minimized}
                    tone={toneOf(section.title, it.to)}
                    badge={it.to === PINJAMAN_PATH && openLoans > 0 ? openLoans : it.to === PERSETUJUAN_PATH && menunggu > 0 ? menunggu : undefined}
                  />
                ))}
            </div>
          );
        })}
      </nav>

      <div className={`px-3 py-3 border-t border-white/10 bg-black/10 ${minimized ? "flex flex-col items-center" : ""}`}>
        {!minimized && (
          <div className="flex items-center gap-2.5 px-2 py-2 mb-1 rounded-xl bg-white/[0.07] ring-1 ring-white/10" title={user?.nama}>
            <span className="w-8 h-8 shrink-0 rounded-full bg-[#f5c542] text-[#1f3d12] text-sm font-bold flex items-center justify-center">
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
