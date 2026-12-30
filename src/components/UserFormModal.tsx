import { useState, type ReactNode } from "react";
import { Boxes, Briefcase, Database, KeyRound, ShieldCheck, Stethoscope, UserRound, X } from "lucide-react";
import { api, ESTATES, type UserAccount, type Role } from "../lib/api";
import {
  ACTIONS,
  MODULES,
  MODULE_ACTIONS,
  MODULE_LABELS,
  OTHER_PERMS,
  PERM_TEMPLATES,
  OPNAME_TEMPLATES,
  addOpnamePerm,
  modulePerm,
  ESTATE_MODULES,
  permLihat,
  type Action,
  type Module,
  type PermTab,
} from "../lib/access";
import { PasswordInput } from "./PasswordInput";
import { useAuth } from "../context/AuthContext";

// Add / edit a login account. A superuser gets everything; an estate account gets the estates and permissions ticked
// here (server/src/app.ts enforces them on every request). The ticks are split in tabs in the order of the sidebar, each
// with how many are ticked, and each group lists its ticks one under another (name, then what it allows).
type Tab = "akun" | PermTab;
const TABS: { key: Tab; label: string; icon: typeof Boxes }[] = [
  { key: "akun", label: "Akun & Estate", icon: UserRound },
  { key: "inventory", label: "Inventory", icon: Boxes },
  { key: "klinik", label: "Klinik & Persetujuan", icon: Stethoscope },
  { key: "usaha", label: "Usaha", icon: Briefcase },
  { key: "operasional", label: "Operasional", icon: ShieldCheck },
  { key: "master", label: "Data Master", icon: Database },
  { key: "admin", label: "Administrasi", icon: KeyRound },
];
const isModulePerm = (p: string) => MODULES.some((m) => p.startsWith(`${m.toLowerCase()}.`));

export function UserFormModal({ user, onClose, onSuccess }: { user: UserAccount | null; onClose: () => void; onSuccess: () => void }) {
  const isEdit = !!user;
  // Only a superuser can make or change Super User accounts (enforced in app.ts too).
  const { user: me } = useAuth();
  const meSuper = me?.role === "superuser";
  const [tab, setTab] = useState<Tab>("akun");
  const [username, setUsername] = useState(user?.username ?? "");
  const [nama, setNama] = useState(user?.nama ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>(user?.role ?? "estate");
  const [estates, setEstates] = useState<string[]>((user?.estates ?? "").split(",").filter(Boolean));
  const [perms, setPerms] = useState<string[]>((user?.perms ?? "").split(",").filter(Boolean));
  // Modul per estate: estate -> the modules allowed there; an estate not in it = every ticked module.
  const [estateModul, setEstateModul] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      String(user?.estate_modul ?? "")
        .split(";")
        .filter((x) => x.includes(":"))
        .map((x) => {
          const [e, m] = x.split(":");
          return [e, m.split(",").filter(Boolean)];
        })
    )
  );
  const toggleBatasi = (e: string) =>
    setEstateModul((cur) => {
      const next = { ...cur };
      if (next[e]) delete next[e];
      else next[e] = ESTATE_MODULES.map((m) => m.key).filter((m) => perms.some((p) => p.startsWith(`${m}.`)));
      return next;
    });
  const toggleEstateModul = (e: string, m: string) =>
    setEstateModul((cur) => ({ ...cur, [e]: cur[e]?.includes(m) ? cur[e].filter((x) => x !== m) : [...(cur[e] ?? []), m] }));
  // Edit bulan lalu sementara (Super User): the last day (WIB) it may edit earlier months; "" = closed.
  const wibDay = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  const today = wibDay(new Date().toISOString());
  const lampauAwal = user?.edit_lampau_until && new Date(user.edit_lampau_until) > new Date() ? wibDay(user.edit_lampau_until) : "";
  const [lampau, setLampau] = useState(lampauAwal);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const toggleEstate = (e: string) => setEstates((cur) => (cur.includes(e) ? cur.filter((x) => x !== e) : [...cur, e]));
  // Input/Edit/Hapus/Opname only make sense with Lihat: ticking one ticks Lihat, unticking Lihat clears the module.
  const toggleModule = (m: Module, a: Action) =>
    setPerms((cur) => {
      const key = modulePerm(m, a);
      const view = modulePerm(m, "view");
      if (cur.includes(key)) return a === "view" ? cur.filter((p) => !p.startsWith(`${m.toLowerCase()}.`) && permLihat(p) !== key) : cur.filter((p) => p !== key);
      return [...new Set([...cur, key, view])];
    });
  const toggleRow = (m: Module) =>
    setPerms((cur) => {
      const all = MODULE_ACTIONS[m].map((a) => modulePerm(m, a));
      return all.every((p) => cur.includes(p)) ? cur.filter((p) => !all.includes(p)) : [...new Set([...cur, ...all])];
    });
  // A tick that needs another (Input needs Lihat, Ubah Peta needs Lihat Peta, TTD Klinik needs Lihat Klinik) ticks it
  // too; unticking the needed one clears what depends on it - no tick that silently does nothing.
  const togglePerm = (key: string) =>
    setPerms((cur) => {
      if (cur.includes(key)) return cur.filter((p) => p !== key && permLihat(p) !== key);
      const need = permLihat(key);
      return [...new Set([...cur, key, ...(need ? [need] : [])])];
    });
  const toggleGroup = (keys: string[]) =>
    setPerms((cur) =>
      keys.every((k) => cur.includes(k))
        ? cur.filter((p) => !keys.includes(p) && !keys.includes(permLihat(p) ?? ""))
        : [...new Set([...cur, ...keys, ...keys.map(permLihat).filter((x): x is string => !!x)])]
    );
  // Ticks that do nothing for this account: a feature of estates it doesn't have.
  const percuma = OTHER_PERMS.filter((g) => g.butuh && g.items.some((i) => perms.includes(i.key)) && !g.butuh.some((e) => estates.includes(e)));

  // How many ticks each tab holds (the badge on the tab).
  const jumlah = (t: Tab) =>
    t === "akun"
      ? estates.length
      : perms.filter((p) => (t === "inventory" && isModulePerm(p)) || OTHER_PERMS.some((g) => g.tab === t && g.items.some((i) => i.key === p))).length;

  const submit = async () => {
    if (!username.trim() || !nama.trim() || (!isEdit && !password)) {
      setTab("akun");
      setError("Username, nama, dan password wajib diisi");
      return;
    }
    if (role === "estate" && estates.length === 0) {
      setTab("akun");
      setError("Pilih minimal satu estate");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const payload = {
        username: username.trim(),
        nama: nama.trim(),
        role,
        estates: role === "estate" ? estates : undefined,
        perms: role === "estate" ? perms : undefined,
        estate_modul: role === "estate" ? Object.fromEntries(Object.entries(estateModul).filter(([e]) => estates.includes(e))) : undefined,
      };
      if (isEdit) {
        await api.updateUser(user.id, { ...payload, password: password || undefined, ...(meSuper && role === "estate" ? { edit_lampau_until: lampau || null } : {}) });
      } else {
        await api.createUser({ ...payload, password });
      }
      onSuccess();
    } catch (e: any) {
      setError(e?.message?.includes("409") ? "Username sudah digunakan" : "Gagal menyimpan perubahan");
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = "w-full text-sm rounded-lg border border-[var(--border)] px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25";
  const labelCls = "text-xs font-medium text-[var(--text-secondary)] mb-1 block";
  const superAkun = role === "superuser";

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-3 sm:p-6">
      <div className="bg-white rounded-xl w-full max-w-5xl shadow-2xl h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-soft)]">
          <div>
            <h3 className="font-bold text-base text-[var(--text-primary)]">{isEdit ? `Edit Akun: ${user.nama}` : "Tambah Akun Pengguna"}</h3>
            <p className="text-xs text-[var(--text-muted)]">Hak akses dibagi per bagian seperti menu di sidebar. Angka di tiap bagian = jumlah yang dicentang.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Tabs */}
          <nav className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-[var(--border-soft)] bg-[#f8fafb] p-2 flex sm:flex-col gap-1 overflow-x-auto">
            {TABS.map((t) => {
              const n = jumlah(t.key);
              const mati = superAkun && t.key !== "akun";
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  disabled={mati}
                  className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition ${
                    tab === t.key ? "bg-white shadow-sm border border-[var(--border-soft)] font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-white/70"
                  } ${mati ? "opacity-40 cursor-not-allowed" : ""}`}
                >
                  <t.icon size={16} className={tab === t.key ? "text-[var(--primary)]" : ""} />
                  <span className="flex-1 whitespace-nowrap">{t.label}</span>
                  {!superAkun && n > 0 && <span className="text-[11px] font-semibold min-w-5 text-center px-1.5 py-0.5 rounded-full bg-[#e8f3ec] text-[var(--primary)]">{n}</span>}
                </button>
              );
            })}
          </nav>

          {/* Content */}
          <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
            {tab === "akun" && (
              <>
                <Bagian judul="Data akun">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Username</label>
                      <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Nama lengkap</label>
                      <input value={nama} onChange={(e) => setNama(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Password{isEdit ? " (kosongkan kalau tidak ganti)" : ""}</label>
                      <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" className={inputCls} />
                    </div>
                  </div>
                </Bagian>
                <Bagian judul="Jenis akun">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ["estate", "Akses sesuai centang", "Hanya estate dan hak akses yang dicentang di bagian-bagian kiri"],
                        ["superuser", "Super User", "Semua estate dan semua hak akses, termasuk hapus data"],
                      ] as [Role, string, string][]
                    )
                      .filter(([r]) => meSuper || r !== "superuser")
                      .map(([r, label, ket]) => (
                        <label
                          key={r}
                          className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border cursor-pointer ${role === r ? "border-[var(--primary)] bg-[#f1f8f4]" : "border-[var(--border)]"}`}
                        >
                          <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} className="mt-0.5" />
                          <span>
                            <span className="block text-sm font-semibold">{label}</span>
                            <span className="block text-xs text-[var(--text-muted)]">{ket}</span>
                          </span>
                        </label>
                      ))}
                  </div>
                </Bagian>
                {!superAkun && (
                  <Bagian judul="Estate yang bisa diakses" ket="Semua hak akses di bagian lain hanya berlaku untuk estate yang dicentang di sini.">
                    <div className="flex flex-wrap gap-2">
                      {ESTATES.map((e) => (
                        <label
                          key={e}
                          className={`flex items-center gap-2 text-sm px-3.5 py-2 rounded-lg border cursor-pointer ${estates.includes(e) ? "border-[var(--primary)] bg-[#f1f8f4] font-semibold" : "border-[var(--border)]"}`}
                        >
                          <input type="checkbox" checked={estates.includes(e)} onChange={() => toggleEstate(e)} />
                          {e}
                        </label>
                      ))}
                    </div>
                  </Bagian>
                )}
                {!superAkun && estates.length > 1 && (
                  <Bagian
                    judul="Modul per estate"
                    ket="Biarkan 'Semua modul' bila hak akses yang dicentang berlaku sama di setiap estate. Matikan untuk memilih modul apa saja yang boleh dibuka di estate itu (mis. di ZAMRUD hanya BBM)."
                  >
                    <div className="rounded-lg border border-[var(--border)] divide-y divide-[var(--border-soft)]">
                      {ESTATES.filter((e) => estates.includes(e)).map((e) => {
                        const lim = estateModul[e];
                        const dipakai = ESTATE_MODULES.filter((m) => perms.some((p) => p.startsWith(`${m.key}.`)));
                        return (
                          <div key={e} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
                            <span className="w-20 text-sm font-semibold">{e}</span>
                            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                              <input type="checkbox" checked={!lim} onChange={() => toggleBatasi(e)} />
                              Semua modul
                            </label>
                            {lim && (
                              <div className="flex flex-wrap gap-1.5">
                                {dipakai.map((m) => (
                                  <label
                                    key={m.key}
                                    className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border cursor-pointer ${lim.includes(m.key) ? "border-[var(--primary)] bg-[#f1f8f4] font-semibold" : "border-[var(--border)] text-[var(--text-secondary)]"}`}
                                  >
                                    <input type="checkbox" checked={lim.includes(m.key)} onChange={() => toggleEstateModul(e, m.key)} />
                                    {m.label}
                                  </label>
                                ))}
                                {!lim.length && <span className="text-xs text-[var(--accent-red)]">Tidak ada modul - estate ini tidak bisa dibuka</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Bagian>
                )}
                {superAkun && <p className="text-sm rounded-lg bg-[#f1f8f4] text-[var(--primary)] px-4 py-3">Super User otomatis punya semua estate dan semua hak akses - bagian lain tidak perlu diisi.</p>}
              </>
            )}

            {tab === "inventory" && !superAkun && (
              <>
                <Bagian
                  judul="Gudang, BBM, Pupuk, Oli & Klinik"
                  ket="Lihat = buka halaman & data · Input = Stock In / Out & tambah data · Edit / Hapus = ubah atau hapus transaksi · Opname = buat & isi Stok Opname · Approve Opname = setujui / kembalikan Stok Opname"
                >
                  <div className="flex flex-wrap items-center gap-1.5 mb-3">
                    <span className="text-xs text-[var(--text-muted)] mr-1">Isi cepat:</span>
                    {PERM_TEMPLATES.map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() => setPerms((cur) => [...cur.filter((p) => !isModulePerm(p)), ...t.perms])}
                        className="text-xs px-2.5 py-1 rounded-full border border-[var(--border)] bg-white hover:bg-[var(--bg-subtle)]"
                      >
                        {t.label}
                      </button>
                    ))}
                    {OPNAME_TEMPLATES.map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        title="Tambahkan ke modul yang sudah dicentang (atau semua modul kalau belum ada)"
                        onClick={() => setPerms((cur) => addOpnamePerm(cur, t.action))}
                        className="text-xs px-2.5 py-1 rounded-full border border-[var(--border)] bg-white hover:bg-[var(--bg-subtle)]"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="overflow-x-auto border border-[var(--border-soft)] rounded-lg">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-[var(--bg-subtle)] text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">
                          <th className="text-left px-3 py-2 font-semibold">Modul</th>
                          {ACTIONS.map((a) => (
                            <th key={a.key} className="px-2 py-2 font-semibold text-center">
                              {a.label}
                            </th>
                          ))}
                          <th className="px-2 py-2 font-semibold text-center">Semua</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-soft)]">
                        {MODULES.map((m) => (
                          <tr key={m} className="hover:bg-[var(--bg-zebra)]">
                            <td className="px-3 py-2.5 font-semibold text-[var(--text-primary)]">{MODULE_LABELS[m]}</td>
                            {ACTIONS.map((a) => (
                              <td key={a.key} className="px-2 py-2.5 text-center">
                                {MODULE_ACTIONS[m].includes(a.key) ? (
                                  <input
                                    type="checkbox"
                                    aria-label={`${MODULE_LABELS[m]} ${a.label}`}
                                    checked={perms.includes(modulePerm(m, a.key))}
                                    onChange={() => toggleModule(m, a.key)}
                                    className="w-4 h-4 cursor-pointer accent-[var(--primary)]"
                                  />
                                ) : (
                                  <span className="text-[var(--text-muted)]">-</span>
                                )}
                              </td>
                            ))}
                            <td className="px-2 py-2.5 text-center">
                              <input
                                type="checkbox"
                                aria-label={`${MODULE_LABELS[m]} semua`}
                                checked={MODULE_ACTIONS[m].every((a) => perms.includes(modulePerm(m, a)))}
                                onChange={() => toggleRow(m)}
                                className="w-4 h-4 cursor-pointer accent-[var(--primary)]"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Bagian>
                <Grup tab="inventory" perms={perms} estates={estates} onToggle={togglePerm} onToggleGroup={toggleGroup} />
                {isEdit && meSuper && (
                  <Bagian judul="Edit & hapus transaksi bulan lalu (sementara)">
                    <div className="rounded-lg border border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] p-3 space-y-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Sampai tanggal ini akun boleh <b>mengedit</b> dan <b>menghapus</b> transaksi bulan-bulan sebelumnya di modul dan estate yang dicentang (sesuai hak Edit / Hapus-nya).
                        Tidak termasuk approve. Tertutup sendiri setelah tanggal itu; setiap edit tetap tercatat di Log.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input type="date" value={lampau} min={today} onChange={(e) => setLampau(e.target.value)} className="text-sm rounded-md border border-[var(--border)] px-3 py-1.5 bg-white" />
                        {lampau && (
                          <button type="button" onClick={() => setLampau("")} className="text-xs text-[var(--accent-red)] hover:underline">
                            Tutup sekarang
                          </button>
                        )}
                        <span className="text-[11px] text-[var(--text-muted)]">{lampau ? `terbuka s/d ${lampau.split("-").reverse().join("/")} pukul 23.59 WIB` : "tertutup (hanya bulan berjalan)"}</span>
                      </div>
                    </div>
                  </Bagian>
                )}
              </>
            )}

            {tab === "klinik" && !superAkun && (
              <p className="text-xs rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)] px-3 py-2">
                Lihat / Input / Edit / Hapus / Opname <b>Klinik</b> ada di bagian <b>Inventory</b>. Tanda tangan di sini otomatis mencentang Lihat Klinik.
              </p>
            )}
            {tab !== "akun" && tab !== "inventory" && !superAkun && <Grup tab={tab} perms={perms} estates={estates} onToggle={togglePerm} onToggleGroup={toggleGroup} />}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-soft)] flex flex-wrap items-center gap-3">
          {error ? (
            <p className="flex-1 text-sm text-[var(--accent-red)]">{error}</p>
          ) : (
            <p className="flex-1 text-xs text-[var(--text-muted)]">
              {superAkun ? "Super User: semua akses" : `${estates.length} estate · ${perms.length} hak akses dicentang`}
              {!superAkun && percuma.length > 0 && (
                <span className="ml-2 text-[var(--accent-amber)] font-medium">
                  · {percuma.map((g) => g.group).join(", ")} tidak berlaku (butuh estate {[...new Set(percuma.flatMap((g) => g.butuh!))].join(" / ")})
                </span>
              )}
            </p>
          )}
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-lg border border-[var(--border)] bg-white hover:bg-[var(--bg-subtle)]">
            Batal
          </button>
          <button onClick={submit} disabled={submitting} className="text-sm font-semibold px-5 py-2 rounded-lg bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50">
            {submitting ? "Menyimpan..." : "Simpan"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Bagian({ judul, ket, children, aksi }: { judul: string; ket?: string; children: ReactNode; aksi?: ReactNode }) {
  return (
    <section>
      <div className="flex items-end justify-between gap-3 mb-2">
        <div>
          <h4 className="text-sm font-bold text-[var(--text-primary)]">{judul}</h4>
          {ket && <p className="text-xs text-[var(--text-muted)]">{ket}</p>}
        </div>
        {aksi}
      </div>
      {children}
    </section>
  );
}

// The groups of one tab: each a card with its ticks one under another, how many are ticked, and select all.
function Grup({ tab, perms, estates, onToggle, onToggleGroup }: { tab: PermTab; perms: string[]; estates: string[]; onToggle: (k: string) => void; onToggleGroup: (keys: string[]) => void }) {
  return (
    <>
      {OTHER_PERMS.filter((g) => g.tab === tab).map((g) => {
        const keys = g.items.map((i) => i.key);
        const n = keys.filter((k) => perms.includes(k)).length;
        return (
          <Bagian
            key={g.group}
            judul={g.group}
            aksi={
              keys.length > 1 && (
                <button type="button" onClick={() => onToggleGroup(keys)} className="text-xs font-medium text-[var(--primary)] hover:underline whitespace-nowrap">
                  {n === keys.length ? "Kosongkan" : "Pilih semua"} ({n}/{keys.length})
                </button>
              )
            }
          >
            {g.butuh && !g.butuh.some((e) => estates.includes(e)) && (
              <p className="mb-2 text-xs rounded-md px-3 py-1.5 bg-[var(--accent-amber-bg)] border border-[var(--accent-amber-border)] text-[var(--text-secondary)]">
                Fitur ini hanya ada di estate <b>{g.butuh.join(" / ")}</b>. Centang estatenya di Akun & Estate{" "}
                (bisa dibatasi hanya modul ini lewat Modul per estate), kalau tidak centang di sini tidak berlaku.
              </p>
            )}
            <div className="border border-[var(--border-soft)] rounded-lg divide-y divide-[var(--border-soft)]">
              {g.items.map((i) => (
                <label key={i.key} className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-[var(--bg-zebra)] ${perms.includes(i.key) ? "bg-[#f6fbf8]" : ""}`}>
                  <input type="checkbox" checked={perms.includes(i.key)} onChange={() => onToggle(i.key)} className="mt-0.5 w-4 h-4 cursor-pointer accent-[var(--primary)]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-[var(--text-primary)]">{i.label}</span>
                    {i.ket && <span className="block text-xs text-[var(--text-muted)]">{i.ket}</span>}
                  </span>
                </label>
              ))}
            </div>
          </Bagian>
        );
      })}
    </>
  );
}
