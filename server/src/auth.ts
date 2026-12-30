import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import jwt from "jsonwebtoken";

export const COOKIE_NAME = "session";

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET env var is not set");
}

export type Role = "superuser" | "estate";
export const ESTATES = ["NILAM", "FIRUS", "ZAMRUD", "KNS", "WJA"] as const;
export type Estate = (typeof ESTATES)[number];

// Checkable permissions of an estate account (a superuser has all of them). Each inventory module
// has view / input / edit / delete, opname (create + count a Stok Opname) and approve (approve / send
// back an opname). A one-item Koreksi Stok is Super User only: every other difference goes through a
// Stok Opname (counted blind, witnessed, approved by someone else). Then the
// master data pages and monitoring. Keep in sync with MODULE_ACTIONS in src/lib/access.ts.
export const MODULE_ACTIONS: Record<string, string[]> = {
  gudang: ["view", "input", "edit", "delete", "opname", "approve"],
  bbm: ["view", "input", "edit", "delete", "opname", "approve"],
  pupuk: ["view", "input", "edit", "delete", "opname", "approve"],
  klinik: ["view", "input", "edit", "delete", "opname", "approve"],
  oli: ["view", "input", "edit", "delete", "opname", "approve"],
};
export const MODULE_PERMS: string[] = Object.entries(MODULE_ACTIONS).flatMap(([m, acts]) => acts.map((a) => `${m}.${a}`));
export const ALL_PERMS: string[] = [
  ...MODULE_PERMS,
  "master.barang",
  "master.obat",
  "master.oli",
  "master.pupuk",
  "master.karyawan",
  "master.alat",
  "master.blok",
  "master.peta",
  "master.peta_edit",
  "master.users",
  "monitor.log_user",
  // Dokumen & Link: add / edit / delete the links (seeing them needs no tick).
  "dokumen.edit",
  // Kelola semua: change / delete / lock every link, not only one's own.
  "dokumen.kelola",
  // Daftar SOP: Lihat; Ubah = add SOPs to a bagian, change / delete the ones not locked; Kunci = lock / unlock
  // an SOP or a whole bagian (and change the locked ones).
  // Approve Permintaan Obat: set an item's status approval (Sebagian / Ditolak with an alasan).
  "klinik.permintaan_approve",
  // Setujui Berita Acara Pemusnahan (Mengetahui / menyetujui) of the account's kliniks / koperasi.
  "ba.setujui",
  // Tanda tangan Permintaan Obat, one tick per box of the form, signed in this order.
  "klinik.ttd_dibuat",
  "klinik.ttd_diketahui",
  "klinik.ttd_disetujui1",
  "klinik.ttd_disetujui2",
  // Upload the Permintaan Obat / Barang Klinik signed on paper (all its boxes): the request is final with the photos as proof.
  "klinik.ttd_offline",
  // Tanda tangan Permintaan Barang Klinik (non-obat): Diperiksa Oleh, Disetujui Oleh (Dimohon Oleh = Input Klinik).
  "klinik.barang_ttd_diperiksa",
  "klinik.barang_ttd_disetujui",
  "sop.view",
  "sop.edit",
  "sop.kunci",
  // Koperasi karyawan: Lihat, Input (pengambilan / pembelian / rusak), Edit (hapus transaksi, master barang & anggota).
  "koperasi.view",
  "koperasi.input",
  "koperasi.edit",
  // Pelunasan: mark a karyawan's bill paid / not paid (HR only, not the koperasi admin).
  "koperasi.pelunasan",
  // Approve: check (Setujui / Tolak) a Barang Rusak / Expired entered by someone else.
  "koperasi.approve",
  // Setujui Koreksi Stok (Gudang / Klinik) asked by an admin of the account's estates - not one's own (HR, akunting...).
  "koreksi.approve",
  // Kendaraan & Alat Berat: Lihat, Input (kondisi harian, rusak / selesai), Edit (tambah / ubah unit).
  "kendaraan.view",
  "kendaraan.input",
  "kendaraan.edit",
  // Pruning PT.AKSS: Lihat (riwayat, rekap), Input (pruning baru), Edit (ubah / hapus, target blok).
  "pruning.view",
  "pruning.input",
  "pruning.edit",
  // Tenaga Kerja & Areal KNS / WJA: Lihat the dashboard; Ubah = upload a BKM, delete a month of it.
  "tk.view",
  "tk.edit",
  // Penjualan BBM ke kontraktor: Lihat; Input = nota, BBM masuk tangki, kontraktor baru; Keuangan = pembayaran,
  // batal nota, koreksi stok tangki, ubah kontraktor.
  "jualbbm.view",
  "jualbbm.input",
  "jualbbm.keuangan",
  // Lihat & atur harga jual BBM (tab Harga); without it the price list is hidden.
  "jualbbm.harga",
];

// Session: the token only identifies the account; estates and perms are re-read from the users
// table on every request (see loadSessionUser in app.ts) so a change applies without re-login.
export type SessionUser = {
  id: number;
  username: string;
  nama: string;
  role: Role;
  estate: Estate | null;
  estates: string[];
  perms: string[];
  // Modul per estate (users.estate_modul): for an estate listed here, only these modules apply there; an estate not
  // listed = every module ticked. Empty = no per-estate limit.
  estateModul?: Record<string, string[]>;
  // Lihat sebagai: the Super User (nama) viewing the app as this account - read-only.
  lihatOleh?: string;
  // Bertindak sebagai: the Super User (nama) acting for this account - saves allowed, its nama carries "(diwakili ...)".
  wakilOleh?: string;
  // Until when it may edit earlier months' transactions (users.edit_lampau_until), only while that is ahead.
  editLampauUntil?: string | null;
};

// The modules a per-estate limit can name (the prefix of their perms).
export const ESTATE_MODULES = ["gudang", "bbm", "pupuk", "oli", "klinik", "koperasi", "kendaraan", "pruning", "tk", "jualbbm"] as const;
// users.estate_modul "ZAMRUD:bbm;NILAM:gudang,bbm" -> { ZAMRUD: ["bbm"], NILAM: ["gudang", "bbm"] } (known values only).
export function parseEstateModul(v: string | null | undefined, estates: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of String(v ?? "").split(";")) {
    const [e, mods = ""] = part.split(":");
    const est = (e ?? "").trim().toUpperCase();
    if (!estates.includes(est)) continue;
    out[est] = mods.split(",").map((m) => m.trim()).filter((m) => (ESTATE_MODULES as readonly string[]).includes(m));
  }
  return out;
}
export function estateModulValue(v: unknown, estates: readonly string[]): string | null {
  if (!v || typeof v !== "object") return null;
  const parts = Object.entries(v as Record<string, unknown>)
    .filter(([e, mods]) => estates.includes(e) && Array.isArray(mods))
    .map(([e, mods]) => `${e}:${ESTATE_MODULES.filter((m) => (mods as unknown[]).includes(m)).join(",")}`);
  return parts.length ? parts.join(";") : null;
}
// May the account use `modul` in `estate`? (estate access itself is checked separately)
export function modulDiEstate(u: Pick<SessionUser, "role" | "estateModul">, estate: string, modul: string): boolean {
  if (u.role === "superuser") return true;
  const lim = u.estateModul?.[estate];
  return !lim || !(ESTATE_MODULES as readonly string[]).includes(modul) || lim.includes(modul);
}

// Comma separated users.estates / users.perms -> list of known values.
export function parseList(v: string | null | undefined, known: readonly string[]): string[] {
  return (v ?? "").split(",").map((s) => s.trim()).filter((s) => known.includes(s));
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const hashBuffer = Buffer.from(hash, "hex");
  const candidate = scryptSync(password, salt, hashBuffer.length);
  return candidate.length === hashBuffer.length && timingSafeEqual(candidate, hashBuffer);
}

// pv = which password the session was opened with (the start of its salt, new on every password set): a session
// opened before the password was changed / reset no longer counts.
export function signSession(user: Pick<SessionUser, "id" | "username" | "nama" | "role" | "estate">, pv: string): string {
  return jwt.sign({ id: user.id, username: user.username, nama: user.nama, role: user.role, estate: user.estate, pv }, JWT_SECRET!, { expiresIn: "7d" });
}

// iat = when the token was issued (seconds), so an active session can be renewed (see app.ts).
export function verifySession(token: string): (Pick<SessionUser, "id" | "username" | "nama" | "role" | "estate"> & { iat?: number; pv?: string }) | null {
  try {
    const user = jwt.verify(token, JWT_SECRET!) as SessionUser & { iat?: number; pv?: string };
    // Tokens issued before roles existed carry no role/estate; treat them as logged out so the
    // user signs in again and gets a current token, instead of the client bouncing between
    // "/" and "/login" with a user it can't route anywhere (a blank page).
    if (user.role !== "superuser" && user.role !== "estate") return null;
    return user;
  } catch {
    return null;
  }
}
