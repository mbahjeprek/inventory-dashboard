import type { AuthUser } from "./api";

// Checkbox access of an account. A superuser has every estate and permission; an estate account
// only what is ticked for it in Pengguna. Mirrors ALL_PERMS / requiredPerms() in server/src/app.ts,
// which is the actual security boundary - this only decides what to show.
export const MODULES = ["GUDANG", "BBM", "PUPUK", "KLINIK", "OLI"] as const;
export type Module = (typeof MODULES)[number];
export const MODULE_LABELS: Record<Module, string> = { GUDANG: "Gudang", BBM: "BBM", PUPUK: "Pupuk", KLINIK: "Klinik", OLI: "Oli" };

export const ACTIONS = [
  { key: "view", label: "Lihat" },
  { key: "input", label: "Input" },
  { key: "edit", label: "Edit" },
  { key: "delete", label: "Hapus" },
  { key: "opname", label: "Opname" },
  { key: "approve", label: "Approve Opname" },
] as const;
export type Action = (typeof ACTIONS)[number]["key"];

// Which actions each module has: Stok Opname (Opname = create + count, Approve Opname = approve / send
// back). A one-item Koreksi Stok is Super User only; every other difference goes through a Stok Opname.
export const MODULE_ACTIONS: Record<Module, Action[]> = {
  GUDANG: ["view", "input", "edit", "delete", "opname", "approve"],
  BBM: ["view", "input", "edit", "delete", "opname", "approve"],
  PUPUK: ["view", "input", "edit", "delete", "opname", "approve"],
  KLINIK: ["view", "input", "edit", "delete", "opname", "approve"],
  OLI: ["view", "input", "edit", "delete", "opname", "approve"],
};
export const modulePerm = (m: Module, a: Action) => `${m.toLowerCase()}.${a}`;

// The other ticks of an account, by the tab of the Pengguna form they are on (the order of the sidebar). label: the
// short name (also the account's access summary, after ringkas); ket: what it allows, shown small under it.
export type PermTab = "inventory" | "klinik" | "usaha" | "operasional" | "master" | "admin";
export type PermItem = { key: string; label: string; ket?: string };
// butuh: the estates the feature lives in - ticked without one of them, the ticks do nothing (the form warns).
export const OTHER_PERMS: { tab: PermTab; group: string; ringkas?: string; butuh?: string[]; items: PermItem[] }[] = [
  {
    tab: "inventory",
    group: "Koreksi Stok",
    items: [
      { key: "koreksi.approve", label: "Setujui Koreksi Stok", ket: "Koreksi Gudang / Klinik yang diajukan admin estate-nya (mis. HR / akunting) - bukan pengajuan sendiri" },
    ],
  },
  {
    tab: "klinik",
    group: "Permintaan Obat - tanda tangan",
    ringkas: "TTD Permintaan Obat: ",
    items: [
      { key: "klinik.ttd_dibuat", label: "Dibuat oleh", ket: "Manager Estate" },
      { key: "klinik.ttd_diketahui", label: "Diketahui", ket: "GM Finance & Audit" },
      { key: "klinik.ttd_disetujui1", label: "Disetujui 1", ket: "Corporate GM Plantation" },
      { key: "klinik.ttd_disetujui2", label: "Disetujui 2", ket: "Head of Business Unit" },
    ],
  },
  {
    tab: "klinik",
    group: "Permintaan Obat - persetujuan lain",
    ringkas: "Permintaan Obat: ",
    items: [
      { key: "klinik.permintaan_approve", label: "Approve per item tanpa tanda tangan", ket: "Diketahui / Disetujui otomatis boleh; sebagian & tolak wajib alasan" },
      { key: "klinik.ttd_offline", label: "Upload surat bertanda tangan kertas", ket: "Permintaan Obat / Barang Klinik yang sudah ditandatangani lengkap di kertas - langsung Disetujui" },
    ],
  },
  {
    tab: "klinik",
    group: "Permintaan Barang Klinik (non-obat)",
    ringkas: "TTD Barang Klinik: ",
    items: [
      { key: "klinik.barang_ttd_diperiksa", label: "Diperiksa oleh" },
      { key: "klinik.barang_ttd_disetujui", label: "Disetujui oleh" },
    ],
  },
  {
    tab: "klinik",
    group: "Berita Acara Pemusnahan",
    items: [{ key: "ba.setujui", label: "Setujui Berita Acara Pemusnahan", ket: "Mengetahui / menyetujui: Estate Manager / Ketua Koperasi" }],
  },
  {
    tab: "usaha",
    group: "Koperasi PT.AKSS",
    ringkas: "Koperasi: ",
    butuh: ["NILAM"],
    items: [
      { key: "koperasi.view", label: "Lihat" },
      { key: "koperasi.input", label: "Input", ket: "Pengambilan, pembelian, barang rusak" },
      { key: "koperasi.edit", label: "Edit", ket: "Hapus transaksi, barang, anggota" },
      { key: "koperasi.pelunasan", label: "Pelunasan & Setujui Permintaan Barang", ket: "Untuk HR" },
      { key: "koperasi.approve", label: "Approve", ket: "Periksa barang rusak / expired & koreksi stok, selesaikan stok opname - bukan yang menginput" },
    ],
  },
  {
    tab: "usaha",
    group: "Penjualan BBM ke Kontraktor",
    ringkas: "Penjualan BBM: ",
    items: [
      { key: "jualbbm.view", label: "Lihat", ket: "Station PT dari estate yang dicentang (AKSS = Nilam / Firus / Zamrud)" },
      { key: "jualbbm.input", label: "Petugas Station", ket: "Buat nota penjualan, catat BBM masuk tangki, tambah kontraktor" },
      { key: "jualbbm.keuangan", label: "Admin Keuangan", ket: "Catat pembayaran, batalkan nota, koreksi stok tangki, ubah kontraktor" },
      { key: "jualbbm.harga", label: "Lihat & Atur Harga", ket: "Buka tab Harga: lihat daftar harga jual dan ubah harga per liter" },
    ],
  },
  {
    tab: "operasional",
    group: "Tenaga Kerja & Areal (KNS / WJA)",
    ringkas: "Tenaga Kerja: ",
    butuh: ["KNS", "WJA"],
    items: [
      { key: "tk.view", label: "Lihat", ket: "Dashboard tenaga kerja & areal estate yang dicentang" },
      { key: "tk.edit", label: "Ubah", ket: "Upload BKM per bulan, hapus BKM satu bulan, hubungkan Google Sheet" },
    ],
  },
  {
    tab: "operasional",
    group: "Kendaraan & Alat Berat",
    ringkas: "Kendaraan: ",
    items: [
      { key: "kendaraan.view", label: "Lihat" },
      { key: "kendaraan.input", label: "Input", ket: "Kondisi harian, unit rusak / selesai" },
      { key: "kendaraan.edit", label: "Edit", ket: "Tambah / ubah data unit" },
    ],
  },
  {
    tab: "master",
    group: "Data Master",
    ringkas: "Master ",
    items: [
      { key: "master.barang", label: "Barang" },
      { key: "master.obat", label: "Obat" },
      { key: "master.oli", label: "Oli" },
      { key: "master.pupuk", label: "Pupuk" },
      { key: "master.karyawan", label: "Karyawan" },
      { key: "master.alat", label: "Alat Berat" },
      { key: "master.blok", label: "Blok" },
      { key: "master.peta", label: "Lihat Peta Blok" },
      { key: "master.peta_edit", label: "Ubah Peta Blok" },
    ],
  },
  {
    tab: "admin",
    group: "Pengguna & Monitoring",
    items: [
      { key: "master.users", label: "Kelola Pengguna", ket: "Tambah / ubah akun dan hak aksesnya" },
      { key: "monitor.log_user", label: "Log Aktivitas User", ket: "Riwayat aksi semua pengguna" },
    ],
  },
  {
    tab: "admin",
    group: "Dokumen & Link",
    ringkas: "Dokumen: ",
    items: [
      { key: "dokumen.edit", label: "Tambah & ubah dokumen sendiri", ket: "Ubah / hapus hanya dokumen buatan sendiri" },
      { key: "dokumen.kelola", label: "Kelola semua dokumen", ket: "Ubah / hapus / kunci dokumen siapa pun" },
    ],
  },
  {
    tab: "admin",
    group: "Daftar SOP",
    ringkas: "SOP: ",
    items: [
      { key: "sop.view", label: "Lihat" },
      { key: "sop.edit", label: "Ubah", ket: "Tambah SOP di tiap bagian, ubah / hapus SOP yang tidak dikunci" },
      { key: "sop.kunci", label: "Kunci", ket: "Kunci / buka kunci SOP atau satu bagian, ubah SOP yang dikunci" },
    ],
  },
];

// Ticks that only work with another one: ticking it ticks that one too, unticking that one clears it.
export const PERM_BUTUH: Record<string, string> = {
  "master.peta_edit": "master.peta",
  "klinik.ttd_dibuat": "klinik.view",
  "klinik.ttd_diketahui": "klinik.view",
  "klinik.ttd_disetujui1": "klinik.view",
  "klinik.ttd_disetujui2": "klinik.view",
  "klinik.permintaan_approve": "klinik.view",
  "klinik.ttd_offline": "klinik.view",
  "klinik.barang_ttd_diperiksa": "klinik.view",
  "klinik.barang_ttd_disetujui": "klinik.view",
};
// The "Lihat" a group's other ticks need (koperasi.input -> koperasi.view); Penjualan BBM's roles already include it.
export function permLihat(key: string): string | null {
  if (PERM_BUTUH[key]) return PERM_BUTUH[key];
  const [m, a] = key.split(".");
  if (a === "view" || m === "jualbbm" || m === "dokumen" || m === "master" || m === "monitor" || m === "koreksi" || m === "ba") return null;
  return ALL_PERMS_SET.has(`${m}.view`) ? `${m}.view` : null;
}

export const ALL_PERMS: string[] = [
  ...MODULES.flatMap((m) => MODULE_ACTIONS[m].map((a) => modulePerm(m, a))),
  ...OTHER_PERMS.flatMap((g) => g.items.map((i) => i.key)),
];
const ALL_PERMS_SET = new Set(ALL_PERMS);

// Quick presets for the Pengguna form; the boxes stay editable afterwards.
const viewInput = (mods: Module[]) => mods.flatMap((m) => [modulePerm(m, "view"), modulePerm(m, "input")]);
export const PERM_TEMPLATES: { label: string; perms: string[] }[] = [
  { label: "Admin Gudang/BBM/Pupuk/Oli", perms: viewInput(["GUDANG", "BBM", "PUPUK", "OLI"]) },
  { label: "Admin Klinik", perms: viewInput(["KLINIK"]) },
  { label: "Hanya Lihat", perms: MODULES.map((m) => modulePerm(m, "view")) },
  { label: "Semua modul (penuh)", perms: MODULES.flatMap((m) => MODULE_ACTIONS[m].map((a) => modulePerm(m, a))) },
];

// Add-on presets for Stok Opname: add the action (with Lihat) to every module the account already
// has something ticked in, or to every module when nothing is ticked yet. Other boxes stay as they are.
export const OPNAME_TEMPLATES: { label: string; action: "opname" | "approve" }[] = [
  { label: "+ Hitung Opname", action: "opname" },
  { label: "+ Approve Opname", action: "approve" },
];
export function addOpnamePerm(perms: string[], action: "opname" | "approve"): string[] {
  const held = MODULES.filter((m) => perms.some((p) => p.startsWith(`${m.toLowerCase()}.`)));
  const mods = held.length ? held : [...MODULES];
  return [...new Set([...perms, ...mods.flatMap((m) => [modulePerm(m, "view"), modulePerm(m, action)])])];
}

export function can(user: AuthUser | null, perm: string): boolean {
  if (!user) return false;
  return user.role === "superuser" || (user.perms ?? []).includes(perm);
}

// Edit / hapus bulan berjalan (same as the server's editTooLate): without the module's Approve, a
// transaction can be edited / deleted only while its date is in the current month.
const rowDay = (row: Record<string, any>): string => {
  const d = row.tanggal_iso ?? row.tanggal_keluar_iso ?? row.tanggal_terima_iso;
  if (d) return String(d);
  if (!row.created_at) return "";
  const t = new Date(row.created_at);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};
export function canEditRow(user: AuthUser | null, m: Module, row: object, action: "edit" | "delete" = "edit"): boolean {
  if (!can(user, modulePerm(m, action))) return false;
  if (user!.role === "superuser") return true;
  // A Koreksi Stok is made, changed and deleted by a Super User only (as on the server).
  const r = row as { is_correction?: unknown; koreksi?: unknown };
  if (r.is_correction || (r.koreksi !== undefined && r.koreksi !== null)) return false;
  if (can(user, modulePerm(m, "approve"))) return true;
  // Edit bulan lalu, given for a while by a Super User: edit and delete (still per the Edit / Hapus perm).
  if (user!.editLampauUntil && new Date(user!.editLampauUntil) > new Date()) return true;
  const now = new Date();
  return rowDay(row as Record<string, any>).slice(0, 7) === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// Tambah Bukti on older transactions without a photo: open for these estates (as on the server's
// EVIDENCE_ANYTIME) to an account with Input or Edit of the module.
export const EVIDENCE_ANYTIME_ESTATES = ["KNS"];
export function canAttachEvidence(user: AuthUser | null, m: Module, estate: string | null | undefined): boolean {
  if (!user || !estate) return false;
  if (user.role === "superuser") return true;
  return EVIDENCE_ANYTIME_ESTATES.includes(estate) && (can(user, modulePerm(m, "input")) || can(user, modulePerm(m, "edit")));
}

export function canModule(user: AuthUser | null, m: Module): boolean {
  return can(user, modulePerm(m, "view"));
}

// Modules a per-estate limit can name (as the server's ESTATE_MODULES), with their labels.
export const ESTATE_MODULES: { key: string; label: string }[] = [
  { key: "gudang", label: "Gudang" },
  { key: "bbm", label: "BBM" },
  { key: "pupuk", label: "Pupuk" },
  { key: "oli", label: "Oli" },
  { key: "klinik", label: "Klinik" },
  { key: "koperasi", label: "Koperasi" },
  { key: "kendaraan", label: "Kendaraan" },
  { key: "pruning", label: "Pruning" },
  { key: "tk", label: "Tenaga Kerja" },
  { key: "jualbbm", label: "Penjualan BBM" },
];
// May the account use `modul` (e.g. "bbm" or "BBM") in `estate`? Estate access itself is checked separately.
export function modulDiEstate(user: AuthUser | null, estate: string, modul: string): boolean {
  if (!user) return false;
  if (user.role === "superuser") return true;
  const lim = user.estateModul?.[estate];
  const m = modul.toLowerCase();
  return !lim || !ESTATE_MODULES.some((x) => x.key === m) || lim.includes(m);
}

// Estates this account can open (all five for a superuser); with `modul`, only those where that module is allowed.
export function userEstates(user: AuthUser | null, modul?: string): string[] {
  if (!user) return [];
  const all = user.estates ?? (user.estate ? [user.estate] : []);
  return modul ? all.filter((e) => modulDiEstate(user, e, modul)) : all;
}

// Which module an inventory page path belongs to ("/inventory-bbm-kns" -> BBM).
export function moduleOfPath(path: string): Module | null {
  if (path.startsWith("/inventory-bbm")) return "BBM";
  if (path.startsWith("/inventory-pupuk")) return "PUPUK";
  if (path.startsWith("/inventory-klinik")) return "KLINIK";
  if (path.startsWith("/inventory-oli")) return "OLI";
  if (path.startsWith("/inventory")) return "GUDANG";
  return null;
}

// Which estate an inventory page path belongs to ("/inventory-bbm-kns" -> KNS, "/inventory" -> NILAM).
export function estateOfPath(path: string): string | null {
  if (!moduleOfPath(path)) return null;
  const m = path.match(/-(kns|wja|zamrud|firus)$/);
  return m ? m[1].toUpperCase() : "NILAM";
}

// Permission needed for the non-inventory pages in the sidebar / router.
export const PAGE_PERMS: Record<string, string> = {
  "/master-barang": "master.barang",
  "/master-obat": "master.obat",
  "/master-oli": "master.oli",
  "/master-pupuk": "master.pupuk",
  "/karyawan": "master.karyawan",
  "/alat-berat": "master.alat",
  "/master-blok": "master.blok",
  "/peta-blok": "master.blok",
  "/users": "master.users",
  "/log-user": "monitor.log_user",
};

// Stok Opname of a module: seen with its Lihat, Opname or Approve permission (as on the server).
export function canOpname(user: AuthUser | null, m: Module, a: "view" | "opname" | "approve" = "view"): boolean {
  return (a === "view" ? (["view", "opname", "approve"] as const) : [a]).some((x) => can(user, modulePerm(m, x)));
}

// The Stok Opname page is open to anyone with an opname permission of some module.
export const OPNAME_PATH = "/stok-opname";
const hasOpnameAccess = (user: AuthUser | null) => MODULES.some((m) => can(user, modulePerm(m, "opname")) || can(user, modulePerm(m, "approve")));

// Pinjaman antar estate: seen with any module's Lihat, recorded with that module's Input.
export const PINJAMAN_PATH = "/pinjaman";

// Master Pasien: the patients of the account's clinics, with Klinik Lihat (Input / Edit / Hapus to change).
export const PASIEN_PATH = "/master-pasien";

// Koperasi karyawan: only Nilam runs one for now; seen with Lihat Koperasi by an account with Nilam.
export const KOPERASI_PATH = "/koperasi";
// Kendaraan & Alat Berat (PT.AKSS): seen with Lihat Kendaraan.
export const KENDARAAN_PATH = "/kendaraan";
// Penjualan BBM ke kontraktor: one station per PT; a PT opens with one of its estates (AKSS = Nilam / Firus / Zamrud).
export const PENJUALAN_BBM_PATH = "/penjualan-bbm";
export const JUAL_PT: Record<string, string[]> = { AKSS: ["NILAM", "FIRUS", "ZAMRUD"], WJA: ["WJA"], KNS: ["KNS"] };
// Tenaga Kerja & Areal: one page per estate of PT WJA / KNS (each has its own BKM, Data Karyawan and Data Blok, never
// mixed), seen with Lihat / Ubah Tenaga Kerja by an account with that PT (users.estates has WJA / KNS).
// kebun = the estate as its BKM's Estate column writes it. Mirrors TK_KEBUN in server/src/app.ts.
export const TK_KEBUN: { pt: "WJA" | "KNS"; kebun: string; path: string }[] = [
  { pt: "WJA", kebun: "Lubakan", path: "/tenaga-kerja-wja-lubakan" },
  { pt: "WJA", kebun: "Tagul", path: "/tenaga-kerja-wja-tagul" },
  { pt: "KNS", kebun: "Malapiak", path: "/tenaga-kerja-kns-malapiak" },
  { pt: "KNS", kebun: "Tagang", path: "/tenaga-kerja-kns-tagang" },
];

// Pruning PT.AKSS: the menu was removed (its data stays in the database, its server routes Super User only);
// nobody opens it, the Peta Blok has no Pruning tab and Pengguna no Pruning ticks.
export const PRUNING_PATH = "/pruning";
export const KEBUN_HANYA_SUPER = true;
export const kebunTerlihat = (_user: AuthUser | null) => false;

// Dokumen & Link: every account sees the links of its estates; Kelola Dokumen adds / edits them.
export const DOKUMEN_PATH = "/dokumen";
// Persetujuan: what waits for the account's signature - a box of a Permintaan Obat, a Berita Acara Pemusnahan to approve.
export const PERSETUJUAN_PATH = "/persetujuan";
export const persetujuanMenu = (user: AuthUser | null) =>
  !!user && (user.role === "superuser" || [...TTD_PERMS, "klinik.barang_ttd_diperiksa", "klinik.barang_ttd_disetujui", "ba.setujui", "koperasi.pelunasan", "koreksi.approve"].some((p) => can(user, p)));
export const TTD_PERMS = ["klinik.ttd_dibuat", "klinik.ttd_diketahui", "klinik.ttd_disetujui1", "klinik.ttd_disetujui2"];
// Daftar SOP: seen with Lihat, Ubah or Kunci Daftar SOP.
export const SOP_PATH = "/sop";
export const KOPERASI_ESTATE = "NILAM";

// The main Dashboard only shows inventory modules. An account without any module (e.g. the koperasi
// admin, HR, a Kendaraan-only account) has nothing there, so it lands on the first page it can open
// instead - Koperasi first, Dokumen & Link (open to everyone) last.
const LANDING_PAGES = [
  "/persetujuan",
  KOPERASI_PATH,
  KENDARAAN_PATH,
  "/log-user",
  "/users",
  "/karyawan",
  "/master-barang",
  "/master-obat",
  "/master-oli",
  "/master-pupuk",
  "/alat-berat",
  "/master-blok",
  "/peta-blok",
  DOKUMEN_PATH,
];
export function hasDashboard(user: AuthUser | null): boolean {
  if (!user) return false;
  return user.role === "superuser" || MODULES.some((m) => canModule(user, m));
}
export function landingPath(user: AuthUser | null): string {
  if (hasDashboard(user)) return "/";
  return LANDING_PAGES.find((p) => pageAllowed(user, p)) ?? DOKUMEN_PATH;
}

// Whether a non-inventory page (sidebar / router) may be opened.
export function pageAllowed(user: AuthUser | null, path: string): boolean {
  if (!user) return false;
  if (path === PRUNING_PATH) return false;
  if (user.role === "superuser") return true;
  if (path === OPNAME_PATH || path.startsWith(`${OPNAME_PATH}/`)) return hasOpnameAccess(user);
  if (path === PINJAMAN_PATH) return MODULES.some((m) => canModule(user, m));
  if (path === PASIEN_PATH) return canModule(user, "KLINIK");
  if (path === DOKUMEN_PATH) return true;
  // Persetujuan opens for every account (a Berita Acara may name anyone as pelaksana / saksi); the sidebar shows it
  // to the accounts with an approval tick, and to the others while something waits for them (persetujuanMenu).
  if (path === PERSETUJUAN_PATH) return true;
  if (path === SOP_PATH || path.startsWith(`${SOP_PATH}/`)) return ["sop.view", "sop.edit", "sop.kunci"].some((p) => can(user, p));
  if (path === KOPERASI_PATH) return can(user, "koperasi.view") && userEstates(user).includes(KOPERASI_ESTATE);
  if (path === KENDARAAN_PATH) return can(user, "kendaraan.view");
  if (path === PENJUALAN_BBM_PATH)
    return ["jualbbm.view", "jualbbm.input", "jualbbm.keuangan", "jualbbm.harga"].some((p) => can(user, p)) && Object.values(JUAL_PT).some((es) => es.some((e) => userEstates(user).includes(e)));
  {
    const tk = TK_KEBUN.find((k) => k.path === path);
    if (tk) return ["tk.view", "tk.edit"].some((p) => can(user, p)) && userEstates(user).includes(tk.pt);
  }
  if (path === PRUNING_PATH) return !KEBUN_HANYA_SUPER && ["pruning.view", "pruning.input", "pruning.edit"].some((p) => can(user, p));
  // Peta Blok: seen with Lihat Peta Blok, Ubah Peta Blok or Master Blok.
  if (path === "/peta-blok") return ["master.peta", "master.peta_edit", "master.blok"].some((p) => can(user, p));
  return !!PAGE_PERMS[path] && can(user, PAGE_PERMS[path]);
}

// One-line summary of an account's access for lists and reports, e.g.
// "ZAMRUD, FIRUS · Gudang (Lihat, Input) · BBM (Lihat) · Master Obat".
export function accessSummary(u: { role: string; estates: string | null; perms: string | null; temp_full_until?: string | null; edit_lampau_until?: string | null }): string {
  if (u.role === "superuser") return "Super User (semua akses)";
  const temp = u.temp_full_until && new Date(u.temp_full_until) > new Date() ? new Date(u.temp_full_until) : null;
  const perms = (u.perms ?? "").split(",").filter(Boolean);
  const parts = MODULES.map((m) => {
    const acts = MODULE_ACTIONS[m].filter((a) => perms.includes(modulePerm(m, a)));
    return acts.length ? `${MODULE_LABELS[m]} (${acts.map((a) => ACTIONS.find((x) => x.key === a)!.label).join(", ")})` : "";
  }).filter(Boolean);
  for (const g of OTHER_PERMS) for (const i of g.items) if (perms.includes(i.key)) parts.push(`${g.ringkas ?? ""}${i.label}`);
  const estates = (u.estates ?? "").split(",").filter(Boolean).join(", ") || "tanpa estate";
  const tempNote = temp ? ` · AKSES PENUH SEMENTARA (modul di atas) s/d ${temp.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}` : "";
  const lampau = u.edit_lampau_until && new Date(u.edit_lampau_until) > new Date() ? new Date(u.edit_lampau_until) : null;
  const lampauNote = lampau ? ` · EDIT BULAN LALU s/d ${lampau.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })}` : "";
  return `${estates} · ${parts.join(" · ") || "tanpa hak akses"}${tempNote}${lampauNote}`;
}

// An account's access by part (the tabs of the Pengguna form): its estates, then per part how many ticks and which
// (for a label "Inventory 8" with the list on hover), and the temporary openings. Empty parts are left out.
export const BAGIAN_AKSES: { tab: PermTab; label: string }[] = [
  { tab: "inventory", label: "Inventory" },
  { tab: "klinik", label: "Klinik & Persetujuan" },
  { tab: "usaha", label: "Usaha" },
  { tab: "operasional", label: "Operasional" },
  { tab: "master", label: "Data Master" },
  { tab: "admin", label: "Administrasi" },
];
export function aksesPerBagian(u: { role: string; estates: string | null; perms: string | null; temp_full_until?: string | null; edit_lampau_until?: string | null }) {
  const perms = (u.perms ?? "").split(",").filter(Boolean);
  const tgl = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
  const bagian = BAGIAN_AKSES.map(({ tab, label }) => {
    const isi: string[] = [];
    if (tab === "inventory")
      for (const m of MODULES) {
        const acts = MODULE_ACTIONS[m].filter((a) => perms.includes(modulePerm(m, a)));
        if (acts.length) isi.push(`${MODULE_LABELS[m]}: ${acts.map((a) => ACTIONS.find((x) => x.key === a)!.label).join(", ")}`);
      }
    for (const g of OTHER_PERMS.filter((x) => x.tab === tab)) for (const i of g.items) if (perms.includes(i.key)) isi.push(`${g.ringkas ?? ""}${i.label}`);
    const n = perms.filter((p) => (tab === "inventory" && MODULES.some((m) => p.startsWith(`${m.toLowerCase()}.`))) || OTHER_PERMS.some((g) => g.tab === tab && g.items.some((i) => i.key === p))).length;
    return { label, n, isi };
  }).filter((b) => b.n > 0);
  const temp = u.temp_full_until && new Date(u.temp_full_until) > new Date() ? new Date(u.temp_full_until) : null;
  const lampau = u.edit_lampau_until && new Date(u.edit_lampau_until) > new Date() ? new Date(u.edit_lampau_until) : null;
  return {
    estates: (u.estates ?? "").split(",").filter(Boolean),
    bagian,
    catatan: [temp && `Akses penuh sementara s/d ${tgl(temp)}`, lampau && `Edit bulan lalu s/d ${tgl(lampau)}`].filter(Boolean) as string[],
  };
}
