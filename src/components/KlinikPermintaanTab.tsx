import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CircleDashed, FilePlus2, FileUp, Printer, Save, Search, Send, Trash2, Wand2, X } from "lucide-react";
import {
  api,
  errorText,
  type Permintaan,
  type PermintaanLine,
  type PermintaanLineStatus,
  type PermintaanRekapRow,
  type PermintaanRingkas,
  type PermintaanSaran,
  type PermintaanTtd,
  type PermintaanUrgensi,
} from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useSorotTx } from "../lib/logRef";
import { can } from "../lib/access";
import { localToday } from "../lib/opname";
import { printDocument, type TableReport } from "../lib/printTable";
import { ExportButtons } from "./ExportButtons";
import { EvidenceInput, EvidenceLink, useEvidenceEnabled } from "./EvidenceInput";
import { KlinikSuratBarang } from "./KlinikSuratBarang";
import { KonfirmasiTtd } from "./KonfirmasiTtd";
import { CatatJawabanWa, WaKotak, WaTombol } from "./WaPersetujuan";
import { kotakTtd } from "../lib/mewakili";
import { TTD_DEFAULT, TTD_LABEL, ttdLengkap, TTD_LEVEL_LABEL, TTD_URUT, URGENSI_LABEL, estateLabel, permintaanHtml, waktuTtd } from "../lib/permintaanSurat";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

// Klinik > Permintaan Obat: the "Form Permintaan Obat, BMHP dan Alat Medis" of the klinik, drafted from its
// stock (saran = enough for N months of use, at least the buffer, in kemasan), edited, printed with the
// kop and signatures, sent (DIAJUKAN), signed in the app box by box in any order (Dibuat oleh, Diketahui,
// Disetujui 1, Disetujui 2, each by an account with that box's tick; DISETUJUI once all four) - the Diketahui /
// Disetujui signers may approve / refuse single items meanwhile - then fulfilled; and the Rekap of every
// requested item like the request spreadsheet.

const fmt = (n: number | null | undefined, d = 0) => (n === null || n === undefined ? "-" : n.toLocaleString("id-ID", { maximumFractionDigits: d }));
const tgl = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "-");
const inputCls = "text-sm rounded-md border border-[var(--border)] px-3 py-2 bg-white";
const cellIn = "w-full rounded border border-[var(--border)] px-1.5 py-1 text-xs bg-white";
const btn = "inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)] disabled:opacity-50";
const btnBlue = "inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-md bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50";
const URG_CLS: Record<PermintaanUrgensi, string> = {
  HIGH: "text-[var(--accent-red)] font-semibold",
  MEDIUM: "text-[var(--accent-amber)] font-medium",
  LOW: "text-[var(--text-secondary)]",
};
// Who decided an item, by rank (a higher rank may change a lower one's decision).
const RANK_LABEL = ["Approve", "Finance", "GM", "Head", "Super User"];
const STATUS_LABEL: Record<PermintaanLineStatus, string> = { MENUNGGU: "Menunggu", APPROVED: "Approved", SEBAGIAN: "Sebagian", DITOLAK: "Ditolak" };

const cetak = async (id: number) => printDocument(permintaanHtml(await api.permintaanGet(id)));

type View = { kind: "list" } | { kind: "edit"; id: number | null } | { kind: "detail"; id: number } | { kind: "rekap" };

// Permintaan Obat (the form above) or Permintaan Barang (non-obat, the klinik's letter: KlinikSuratBarang).
export function KlinikPermintaanTab({ klinik }: { klinik: string }) {
  const [jenis, setJenis] = useState<"obat" | "barang">("obat");
  const pilih = (j: typeof jenis, label: string) => (
    <button
      onClick={() => setJenis(j)}
      className={`px-3 py-1.5 text-sm border-b-2 -mb-px ${jenis === j ? "border-[var(--primary)] text-[var(--primary)] font-medium" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="flex gap-1 border-b border-[var(--border)]">
        {pilih("obat", "Permintaan Obat")}
        {pilih("barang", "Permintaan Barang (non-obat)")}
      </div>
      {jenis === "obat" ? <PermintaanObat klinik={klinik} /> : <KlinikSuratBarang klinik={klinik} />}
    </div>
  );
}

function PermintaanObat({ klinik }: { klinik: string }) {
  // Opened from the activity log (?tx=): that permintaan's detail.
  const [tx] = useSorotTx();
  const [view, setView] = useState<View>(() => (tx ? { kind: "detail", id: tx } : { kind: "list" }));
  if (view.kind === "edit") return <Editor klinik={klinik} id={view.id} onDone={(id) => setView(id ? { kind: "detail", id } : { kind: "list" })} onBack={() => setView({ kind: "list" })} />;
  if (view.kind === "detail") return <Detail id={view.id} onBack={() => setView({ kind: "list" })} onEdit={(id) => setView({ kind: "edit", id })} />;
  return <Daftar klinik={klinik} rekap={view.kind === "rekap"} setView={setView} />;
}

function Daftar({ klinik, rekap, setView }: { klinik: string; rekap: boolean; setView: (v: View) => void }) {
  const { user } = useAuth();
  const canInput = can(user, "klinik.input");
  const [rows, setRows] = useState<PermintaanRingkas[] | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    api
      .permintaanList(klinik)
      .then((r) => (setRows(r.rows), setError("")))
      .catch((e) => setError(errorText(e, "Gagal memuat permintaan")));
  useEffect(() => {
    if (!rekap) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klinik, rekap]);
  useAutoRefresh(() => !rekap && load());
  const hapus = async (p: PermintaanRingkas) => {
    if (!window.confirm(`Hapus permintaan ${p.nomor}?`)) return;
    try {
      await api.permintaanDelete(p.id);
      load();
    } catch (e) {
      setError(errorText(e, "Gagal menghapus"));
    }
  };
  const tabBtn = (on: boolean, label: string, onClick: () => void) => (
    <button onClick={onClick} className={`px-3 py-1.5 text-sm rounded-md border ${on ? "border-[var(--primary)] text-[var(--primary)] bg-[var(--accent-blue-bg)] font-medium" : "border-[var(--border)]"}`}>
      {label}
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {tabBtn(!rekap, "Daftar Surat", () => setView({ kind: "list" }))}
        {tabBtn(rekap, "Rekap Permintaan", () => setView({ kind: "rekap" }))}
        {canInput && (
          <button onClick={() => setView({ kind: "edit", id: null })} className={`${btnBlue} ml-auto`}>
            <FilePlus2 size={16} /> Buat Permintaan
          </button>
        )}
      </div>
      {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
      {rekap ? (
        <Rekap klinik={klinik} />
      ) : (
        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-zebra)] text-xs text-[var(--text-secondary)]">
              <tr className="text-left">
                <th className="px-3 py-2">Nomor</th>
                <th className="px-3 py-2">Tanggal</th>
                <th className="px-3 py-2">Periode</th>
                <th className="px-3 py-2 text-right">Item</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Hasil approval</th>
                <th className="px-3 py-2">Dibuat oleh</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {!rows ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    Memuat...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    Belum ada permintaan obat. {canInput && "Klik Buat Permintaan: daftar obat yang perlu diminta disusun otomatis dari stok."}
                  </td>
                </tr>
              ) : (
                rows.map((p) => (
                  <tr key={p.id} className="border-t border-[var(--border)] hover:bg-[var(--bg-zebra)]">
                    <td className="px-3 py-2 font-medium">
                      <button onClick={() => setView(p.status === "DRAFT" ? { kind: "edit", id: p.id } : { kind: "detail", id: p.id })} className="text-[var(--accent-blue)] hover:underline">
                        {p.nomor}
                      </button>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{tgl(p.tanggal)}</td>
                    <td className="px-3 py-2">{p.periode}</td>
                    <td className="px-3 py-2 text-right">
                      {p.items}
                      {p.high > 0 && <span className="ml-1 text-[11px] text-[var(--accent-red)]">({p.high} high)</span>}
                    </td>
                    <td className="px-3 py-2">
                      <StatusSurat p={p} />
                    </td>
                    <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                      {p.status === "DRAFT"
                        ? "-"
                        : [p.approved && `${p.approved} disetujui`, p.sebagian && `${p.sebagian} sebagian`, p.ditolak && `${p.ditolak} ditolak`].filter(Boolean).join(" · ") || "belum diputuskan"}
                    </td>
                    <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{p.created_by}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-right">
                      <button onClick={() => cetak(p.id).catch((e) => setError(errorText(e, "Gagal mencetak")))} title="Cetak" className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-blue)]">
                        <Printer size={15} />
                      </button>
                      {(p.status === "DRAFT" || user?.role === "superuser") && can(user, "klinik.delete") && (
                        <button onClick={() => hapus(p)} title="Hapus" className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-red)]">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- Buat / ubah (draft) ----
type Pilih = { jumlah: string; satuan: string; urgensi: PermintaanUrgensi; keterangan: string; stok_text: string; stok: number | null; nama: string };
type Manual = { nama: string; satuan: string; jumlah: string; urgensi: PermintaanUrgensi; keterangan: string };
type Filter = "saran" | "kosong" | "dipilih" | "semua";

function Editor({ klinik, id, onDone, onBack }: { klinik: string; id: number | null; onDone: (id: number | null) => void; onBack: () => void }) {
  const [bulan, setBulan] = useState(2);
  const [saran, setSaran] = useState<PermintaanSaran[] | null>(null);
  const [head, setHead] = useState({ tanggal: localToday(), periode: localToday().slice(0, 4), departemen: `Klinik ${estateLabel(klinik)}`, catatan: "" });
  const [ttd, setTtd] = useState<PermintaanTtd>(TTD_DEFAULT(klinik));
  const [pilih, setPilih] = useState<Record<string, Pilih>>({});
  const [manual, setManual] = useState<Manual[]>([]);
  const [nomor, setNomor] = useState("");
  const [filter, setFilter] = useState<Filter>("saran");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [tolak, setTolak] = useState<Permintaan["tolak"]>(null);

  // An existing draft: its data; a new one: the klinik's last signatories, and the saran ticked.
  useEffect(() => {
    (async () => {
      try {
        const s = await api.permintaanSaran(klinik, bulan);
        setSaran(s.rows);
        if (id) {
          const p = await api.permintaanGet(id);
          setNomor(p.nomor);
          setTolak(p.tolak);
          setHead({ tanggal: p.tanggal, periode: p.periode, departemen: p.departemen, catatan: p.catatan });
          setTtd(ttdLengkap(klinik, p.ttd));
          const pl: Record<string, Pilih> = {};
          const man: Manual[] = [];
          for (const l of p.lines) {
            if (l.obat_kode)
              pl[l.obat_kode] = { jumlah: String(l.jumlah), satuan: l.satuan, urgensi: l.urgensi, keterangan: l.keterangan, stok_text: l.stok_text, stok: l.stok, nama: l.nama };
            else man.push({ nama: l.nama, satuan: l.satuan, jumlah: String(l.jumlah), urgensi: l.urgensi, keterangan: l.keterangan });
          }
          setPilih(pl);
          setManual(man);
          setFilter("dipilih");
        } else {
          const list = await api.permintaanList(klinik);
          if (list.ttd) setTtd(ttdLengkap(klinik, list.ttd));
          setPilih(Object.fromEntries(s.rows.filter((r) => r.saran > 0).map((r) => [r.kode, pilihDari(r)])));
        }
      } catch (e) {
        setError(errorText(e, "Gagal memuat data"));
      } finally {
        setLoaded(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klinik, id]);

  const pilihDari = (r: PermintaanSaran): Pilih => ({
    jumlah: r.saran ? String(r.saran) : "",
    satuan: r.satuan_minta,
    urgensi: r.urgensi,
    keterangan: "",
    stok_text: r.stok_text,
    stok: r.stok,
    nama: r.nama,
  });
  // Cakupan stok changed: the saran again (the ticked rows keep what was typed).
  const hitungUlang = async (n: number) => {
    setBulan(n);
    try {
      const s = await api.permintaanSaran(klinik, n);
      setSaran(s.rows);
    } catch (e) {
      setError(errorText(e, "Gagal menghitung saran"));
    }
  };
  const isiSaran = () => {
    if (!saran) return;
    setPilih((p) => {
      const n = { ...p };
      for (const r of saran) if (r.saran > 0) n[r.kode] = { ...pilihDari(r), keterangan: n[r.kode]?.keterangan ?? "" };
      return n;
    });
  };

  const q = search.trim().toLowerCase();
  const tampil = (saran ?? []).filter((r) => {
    if (q && !r.nama.toLowerCase().includes(q) && !r.kode.toLowerCase().includes(q)) return false;
    if (filter === "saran") return r.saran > 0 || !!pilih[r.kode];
    if (filter === "kosong") return r.terdaftar && r.stok <= 0;
    if (filter === "dipilih") return !!pilih[r.kode];
    return true;
  });
  const count = useMemo(
    () => ({
      saran: (saran ?? []).filter((r) => r.saran > 0).length,
      kosong: (saran ?? []).filter((r) => r.terdaftar && r.stok <= 0).length,
      dipilih: Object.keys(pilih).length,
    }),
    [saran, pilih]
  );
  const toggle = (r: PermintaanSaran) =>
    setPilih((p) => {
      const n = { ...p };
      if (n[r.kode]) delete n[r.kode];
      else n[r.kode] = pilihDari(r);
      return n;
    });
  const setP = (kode: string, patch: Partial<Pilih>) => setPilih((p) => ({ ...p, [kode]: { ...p[kode], ...patch } }));

  const lines = (): PermintaanLine[] => [
    ...(saran ?? [])
      .filter((r) => pilih[r.kode])
      .map((r) => {
        const x = pilih[r.kode];
        return { obat_kode: r.kode, nama: r.nama, satuan: x.satuan, jumlah: Number(x.jumlah), urgensi: x.urgensi, stok: r.stok, stok_text: r.stok_text, keterangan: x.keterangan };
      }),
    // A ticked obat no longer in the list (renamed) keeps its own data.
    ...Object.entries(pilih)
      .filter(([k]) => !(saran ?? []).some((r) => r.kode === k))
      .map(([k, x]) => ({ obat_kode: k, nama: x.nama, satuan: x.satuan, jumlah: Number(x.jumlah), urgensi: x.urgensi, stok: x.stok, stok_text: x.stok_text, keterangan: x.keterangan })),
    ...manual.filter((m) => m.nama.trim()).map((m) => ({ obat_kode: null, nama: m.nama.trim(), satuan: m.satuan.trim(), jumlah: Number(m.jumlah), urgensi: m.urgensi, stok: null, stok_text: "", keterangan: m.keterangan })),
  ];

  const simpan = async (ajukan: boolean) => {
    setError("");
    const ls = lines();
    if (!ls.length) return setError("Pilih minimal satu obat");
    const bad = ls.find((l) => !(l.jumlah > 0));
    if (bad) return setError(`${bad.nama}: isi jumlah permintaan`);
    if (ajukan && !window.confirm(`Ajukan permintaan ${ls.length} item? Setelah diajukan isinya tidak bisa diubah lagi; permintaan lalu ditandatangani Dibuat oleh, Diketahui, Disetujui 1 dan Disetujui 2.`)) return;
    setSaving(true);
    try {
      const payload = { klinik, ...head, ttd, lines: ls, ajukan };
      if (id) {
        await api.permintaanUpdate(id, payload);
        onDone(ajukan ? id : null);
      } else {
        const r = await api.permintaanCreate(payload);
        onDone(ajukan ? r.id : null);
      }
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };
  // Pratinjau: the letter as it will print (the number is given when it is saved).
  const pratinjau = () =>
    printDocument(
      permintaanHtml({
        id: id ?? 0,
        klinik,
        nomor: nomor || "(nomor diberikan saat disimpan)",
        ...head,
        status: "DRAFT",
        ttd,
        approval: {},
        tolak: null,
        created_by: "",
        created_at: "",
        diajukan_at: null,
        lines: lines(),
      })
    );

  if (!loaded) return <p className="p-4 text-sm text-[var(--text-muted)]">Menyusun daftar obat dari stok...</p>;
  const nItem = lines().length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onBack} className={btn}>
          <ArrowLeft size={15} /> Kembali
        </button>
        <h2 className="font-semibold text-[var(--text-primary)]">{id ? `Ubah draft ${nomor}` : "Permintaan obat baru"}</h2>
      </div>
      {tolak && (
        <div className="rounded-lg border border-[var(--accent-red-border)] bg-[var(--accent-red-bg)] px-4 py-3 text-sm">
          <p className="font-medium text-[var(--accent-red)]">
            Ditolak oleh {tolak.nama}
            {tolak.jabatan && ` (${tolak.jabatan})`} di kotak {TTD_LEVEL_LABEL[tolak.level]} · {waktuTtd(tolak.at)}
          </p>
          <p className="text-[var(--text-primary)] mt-0.5">Alasan: {tolak.alasan}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">Perbaiki permintaan lalu ajukan lagi; tanda tangan diulang dari Dibuat oleh.</p>
        </div>
      )}

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-[var(--text-secondary)] space-y-1">
          <span className="block">Tanggal</span>
          <input type="date" value={head.tanggal} onChange={(e) => setHead({ ...head, tanggal: e.target.value })} className={`${inputCls} w-full`} />
        </label>
        <label className="text-xs text-[var(--text-secondary)] space-y-1">
          <span className="block">Periode</span>
          <input value={head.periode} onChange={(e) => setHead({ ...head, periode: e.target.value })} className={`${inputCls} w-full`} placeholder="cth. 2026 / Oktober 2026" />
        </label>
        <label className="text-xs text-[var(--text-secondary)] space-y-1">
          <span className="block">Departemen</span>
          <input value={head.departemen} onChange={(e) => setHead({ ...head, departemen: e.target.value })} className={`${inputCls} w-full`} />
        </label>
        <label className="text-xs text-[var(--text-secondary)] space-y-1">
          <span className="block">Stok untuk berapa bulan (saran otomatis)</span>
          <select value={bulan} onChange={(e) => hitungUlang(Number(e.target.value))} className={`${inputCls} w-full`}>
            {[1, 2, 3, 4, 6].map((n) => (
              <option key={n} value={n}>
                {n} bulan pemakaian
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg">
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-[var(--border)]">
          {(
            [
              ["saran", `Disarankan ${count.saran}`],
              ["kosong", `Stok kosong ${count.kosong}`],
              ["dipilih", `Dipilih ${count.dipilih}`],
              ["semua", "Semua obat"],
            ] as [Filter, string][]
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-2.5 py-1 text-xs rounded border ${filter === k ? "border-[var(--primary)] text-[var(--primary)] bg-[var(--accent-blue-bg)]" : "border-[var(--border)]"}`}
            >
              {l}
            </button>
          ))}
          <div className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari obat" className="text-xs rounded-md border border-[var(--border)] pl-7 pr-2 py-1.5 w-44" />
          </div>
          <button onClick={isiSaran} className="ml-auto inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]" title="Centang semua yang disarankan dengan jumlah saran">
            <Wand2 size={13} /> Isi sesuai saran
          </button>
        </div>
        <div className="overflow-auto max-h-[55vh]">
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-zebra)] text-[var(--text-secondary)] sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-2 py-2 w-8" />
                <th className="px-2 py-2">Obat</th>
                <th className="px-2 py-2 text-right">Stok</th>
                <th className="px-2 py-2 text-right" title="Rata-rata Stock Out per bulan, 3 bulan terakhir">Pakai/bln</th>
                <th className="px-2 py-2 text-right">Cukup</th>
                <th className="px-2 py-2 text-right">Saran</th>
                <th className="px-2 py-2 w-20">Jumlah</th>
                <th className="px-2 py-2 w-24">Satuan</th>
                <th className="px-2 py-2 w-24">Urgensi</th>
                <th className="px-2 py-2">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {tampil.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    {filter === "saran" ? "Tidak ada obat yang perlu diminta menurut stok & pemakaian. Lihat Semua obat untuk memilih sendiri." : "Tidak ada obat."}
                  </td>
                </tr>
              ) : (
                tampil.map((r) => {
                  const x = pilih[r.kode];
                  return (
                    <tr key={r.kode} className={`border-t border-[var(--border)] ${x ? "bg-[#f0f9eb]" : ""}`}>
                      <td className="px-2 py-1">
                        <input type="checkbox" checked={!!x} onChange={() => toggle(r)} />
                      </td>
                      <td className="px-2 py-1">
                        <div className="font-medium text-[var(--text-primary)]">{r.nama}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {r.kode}
                          {r.jenis && ` · ${r.jenis}`}
                          {r.isi_kemasan && r.kemasan ? ` · 1 ${r.kemasan} = ${r.isi_kemasan} ${r.satuan}` : ""}
                          {r.buffer > 0 && ` · buffer ${fmt(r.buffer)}`}
                        </div>
                      </td>
                      <td className={`px-2 py-1 text-right whitespace-nowrap ${r.stok <= 0 ? "text-[var(--accent-red)] font-semibold" : ""}`}>{r.stok_text}</td>
                      <td className="px-2 py-1 text-right">{r.rata_bulan ? fmt(r.rata_bulan, 1) : "-"}</td>
                      <td className="px-2 py-1 text-right">{r.cukup_bulan === null ? "-" : `${fmt(r.cukup_bulan, 1)} bln`}</td>
                      <td className="px-2 py-1 text-right whitespace-nowrap">{r.saran ? `${fmt(r.saran)} ${r.satuan_minta}` : "-"}</td>
                      <td className="px-2 py-1">{x && <input type="number" min={0} value={x.jumlah} onChange={(e) => setP(r.kode, { jumlah: e.target.value })} className={cellIn} />}</td>
                      <td className="px-2 py-1">
                        {x && (
                          <input
                            list={`satuan-${r.kode}`}
                            value={x.satuan}
                            onChange={(e) => setP(r.kode, { satuan: e.target.value })}
                            className={cellIn}
                          />
                        )}
                        {x && (
                          <datalist id={`satuan-${r.kode}`}>
                            {[...new Set([r.satuan_minta, r.satuan, r.kemasan ?? "", "BOX", "BOTOL", "STRIP", "PCS"].filter(Boolean))].map((s) => (
                              <option key={s} value={s} />
                            ))}
                          </datalist>
                        )}
                      </td>
                      <td className="px-2 py-1">
                        {x ? (
                          <select value={x.urgensi} onChange={(e) => setP(r.kode, { urgensi: e.target.value as PermintaanUrgensi })} className={`${cellIn} ${URG_CLS[x.urgensi]}`}>
                            {(["HIGH", "MEDIUM", "LOW"] as const).map((u) => (
                              <option key={u} value={u}>
                                {URGENSI_LABEL[u]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={URG_CLS[r.urgensi]}>{r.saran ? URGENSI_LABEL[r.urgensi] : ""}</span>
                        )}
                      </td>
                      <td className="px-2 py-1">{x && <input value={x.keterangan} onChange={(e) => setP(r.kode, { keterangan: e.target.value })} className={cellIn} placeholder={r.stok_text} />}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 space-y-2">
        <div className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Item di luar master obat (alat medis, BMHP, lainnya)</div>
        {manual.map((m, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 items-center">
            <input value={m.nama} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, nama: e.target.value } : y)))} placeholder="Nama barang" className={`${cellIn} col-span-4`} />
            <input value={m.satuan} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, satuan: e.target.value } : y)))} placeholder="Satuan" className={`${cellIn} col-span-2`} />
            <input type="number" value={m.jumlah} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, jumlah: e.target.value } : y)))} placeholder="Jumlah" className={`${cellIn} col-span-1`} />
            <select value={m.urgensi} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, urgensi: e.target.value as PermintaanUrgensi } : y)))} className={`${cellIn} col-span-1`}>
              {(["HIGH", "MEDIUM", "LOW"] as const).map((u) => (
                <option key={u} value={u}>
                  {URGENSI_LABEL[u]}
                </option>
              ))}
            </select>
            <input value={m.keterangan} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, keterangan: e.target.value } : y)))} placeholder="Keterangan / stok" className={`${cellIn} col-span-3`} />
            <button onClick={() => setManual((x) => x.filter((_, j) => j !== i))} className="col-span-1 text-[var(--text-muted)] hover:text-[var(--accent-red)]" title="Hapus">
              <X size={14} />
            </button>
          </div>
        ))}
        <button onClick={() => setManual((x) => [...x, { nama: "", satuan: "", jumlah: "", urgensi: "MEDIUM", keterangan: "" }])} className="text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] hover:bg-[var(--bg-subtle)]">
          + Tambah item
        </button>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 space-y-2">
        <div className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Tanda tangan & catatan</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {TTD_LABEL.map(([k, judul]) => (
            <div key={k} className="space-y-1">
              <div className="text-xs text-[var(--text-secondary)]">{judul.replace(",", "")}</div>
              <input value={ttd[k].nama} onChange={(e) => setTtd({ ...ttd, [k]: { ...ttd[k], nama: e.target.value } })} placeholder="Nama" className={`${inputCls} w-full`} />
              <input value={ttd[k].jabatan} onChange={(e) => setTtd({ ...ttd, [k]: { ...ttd[k], jabatan: e.target.value } })} placeholder="Jabatan" className={`${inputCls} w-full`} />
            </div>
          ))}
        </div>
        <textarea value={head.catatan} onChange={(e) => setHead({ ...head, catatan: e.target.value })} placeholder="Catatan (opsional, ikut tercetak)" rows={2} className={`${inputCls} w-full`} />
      </div>

      <div className="flex flex-wrap items-center gap-2 sticky bottom-0 bg-[var(--bg-page)] py-2">
        {error && <span className="text-sm text-[var(--accent-red)]">{error}</span>}
        <span className="ml-auto text-sm text-[var(--text-secondary)]">{nItem} item di surat</span>
        <button onClick={pratinjau} disabled={!nItem} className={btn}>
          <Printer size={15} /> Pratinjau / Cetak
        </button>
        <button onClick={() => simpan(false)} disabled={saving} className={btn}>
          <Save size={15} /> Simpan Draft
        </button>
        <button onClick={() => simpan(true)} disabled={saving} className={btnBlue}>
          <Send size={15} /> {saving ? "Menyimpan..." : "Ajukan"}
        </button>
      </div>
    </div>
  );
}

// ---- A sent request: its signatures and the approval per item; printed as the proof for the PR / PO ----
// The status of an item (and its alasan, needed for Sebagian / Ditolak, and the amount approved) is set while the
// request is being signed, by Approve Permintaan Obat or a Diketahui / Disetujui signer, a higher rank's decision
// staying as it is. The fourth signature closes it (items still Menunggu become Approved): final, nothing more to fill.
const perluAlasan = (s: PermintaanLineStatus) => s === "SEBAGIAN" || s === "DITOLAK";
export function Detail({ id, onBack }: { id: number; onBack: () => void; onEdit?: (id: number) => void }) {
  const { user } = useAuth();
  // Item approval: Approve Permintaan Obat, or a Diketahui / Disetujui signer (Finance, GM, Head).
  const canApprove = ["klinik.permintaan_approve", "klinik.ttd_diketahui", "klinik.ttd_disetujui1", "klinik.ttd_disetujui2"].some((x) => can(user, x));
  const [p, setP] = useState<Permintaan | null>(null);
  const [edit, setEdit] = useState<Record<number, { status: PermintaanLineStatus; alasan: string; disetujui: string }>>({});
  const [cekAlasan, setCekAlasan] = useState(false);
  const [tolakSemua, setTolakSemua] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const load = () =>
    api
      .permintaanGet(id)
      .then((x) => {
        setP(x);
        setCekAlasan(false);
        setEdit(
          Object.fromEntries(
            x.lines.map((l) => [l.id!, { status: l.status ?? "MENUNGGU", alasan: l.alasan ?? "", disetujui: l.disetujui === null || l.disetujui === undefined ? "" : String(l.disetujui) }])
          )
        );
      })
      .catch((e) => setError(errorText(e, "Gagal memuat permintaan")));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!p) return <p className="p-4 text-sm text-[var(--text-muted)]">{error || "Memuat..."}</p>;
  const final = p.status === "DISETUJUI";
  // Items are decided while it is being signed; an item decided by a higher rank stays as it is.
  const bukaApproval = canApprove && p.status === "DIAJUKAN";
  const rank = user?.role === "superuser" ? 4 : Math.max(0, ...["klinik.ttd_diketahui", "klinik.ttd_disetujui1", "klinik.ttd_disetujui2"].map((x, i) => (can(user, x) ? i + 1 : 0)));
  const terkunci = (l: (typeof p.lines)[number]) => (l.approval_level ?? 0) > rank;
  const set = (lid: number, patch: Partial<(typeof edit)[number]>) => setEdit((e) => ({ ...e, [lid]: { ...e[lid], ...patch } }));
  // Approve semua / Tolak semua (one alasan for every item): the items this account may still decide; saved with Simpan.
  const semuaStatus = (status: "APPROVED" | "DITOLAK", alasan = "") =>
    setEdit((e) =>
      Object.fromEntries(
        p.lines.map((l) => [
          l.id!,
          terkunci(l) ? e[l.id!] : { status, alasan: status === "DITOLAK" ? alasan : "", disetujui: status === "APPROVED" ? String(l.jumlah) : "0" },
        ])
      )
    );
  const simpan = async () => {
    setError("");
    setMsg("");
    // Only an approval being set now is checked (an older one saved without an alasan isn't blocked).
    const berubah = (l: (typeof p.lines)[number]) =>
      edit[l.id!].status !== (l.status ?? "MENUNGGU") ||
      edit[l.id!].alasan.trim() !== (l.alasan ?? "") ||
      edit[l.id!].disetujui !== (l.disetujui === null || l.disetujui === undefined ? "" : String(l.disetujui));
    const salahJumlah = p.lines.filter((l) => {
      const n = Number(edit[l.id!].disetujui);
      return berubah(l) && edit[l.id!].status === "SEBAGIAN" && (edit[l.id!].disetujui === "" || !(n > 0) || n >= l.jumlah);
    });
    if (salahJumlah.length) {
      setCekAlasan(true);
      return setError(`Isi jumlah yang disetujui (lebih dari 0 dan kurang dari jumlah permintaan): ${salahJumlah.map((l) => l.nama).join(", ")}`);
    }
    const kurang = p.lines.filter((l) => berubah(l) && perluAlasan(edit[l.id!].status) && edit[l.id!].alasan.trim().length < 3);
    if (kurang.length) {
      setCekAlasan(true);
      return setError(`Isi alasan untuk item Sebagian / Ditolak: ${kurang.map((l) => l.nama).join(", ")}`);
    }
    setSaving(true);
    try {
      const r = await api.permintaanPemenuhan(
        p.id,
        p.lines.map((l) => ({
          id: l.id!,
          status: edit[l.id!].status,
          alasan: edit[l.id!].alasan.trim(),
          disetujui: edit[l.id!].disetujui === "" ? null : Number(edit[l.id!].disetujui),
        }))
      );
      setMsg(`Tersimpan (${r.saved} item berubah)`);
      load();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onBack} className={btn}>
          <ArrowLeft size={15} /> Kembali
        </button>
        <div>
          <h2 className="font-semibold text-[var(--text-primary)]">{p.nomor}</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {tgl(p.tanggal)} · Periode {p.periode} · {p.departemen} · dibuat {p.created_by}
            {p.diajukan_at && ` · diajukan ${new Date(p.diajukan_at).toLocaleDateString("id-ID")}`}
          </p>
        </div>
        <button onClick={() => printDocument(permintaanHtml(p))} className={`${final ? btnBlue : btn} ml-auto`} title={final ? "Cetak sebagai bukti untuk PR / PO" : "Belum disetujui lengkap: tercetak dengan tanda DRAFT"}>
          <Printer size={15} /> {final ? "Cetak (bukti PR / PO)" : "Cetak draft"}
        </button>
      </div>
      <TtdPanel p={p} onDone={load} />
      {final && (
        <p className="text-sm px-3 py-2 rounded-md border border-[var(--accent-green-border)] bg-[var(--accent-green-bg)] text-[var(--accent-green)]">
          Disetujui lengkap. Dokumen final: cetak sebagai bukti untuk PR / PO; tidak ada isian lagi.
        </p>
      )}
      {bukaApproval && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-[var(--text-secondary)]">Approval semua item:</span>
          <button onClick={() => (setTolakSemua(null), semuaStatus("APPROVED"))} className={btn}>
            <Check size={15} /> Approve semua
          </button>
          {tolakSemua === null ? (
            <button onClick={() => setTolakSemua("")} className={`${btn} text-[var(--accent-red)]`}>
              <X size={15} /> Tolak semua
            </button>
          ) : (
            <>
              <input
                autoFocus
                value={tolakSemua}
                onChange={(ev) => setTolakSemua(ev.target.value)}
                maxLength={300}
                placeholder="Alasan ditolak, berlaku untuk semua item (wajib)"
                className={`${inputCls} flex-1 min-w-[240px]`}
              />
              <button
                onClick={() =>
                  tolakSemua.trim().length < 3 ? setError("Isi alasan penolakan untuk semua item") : (semuaStatus("DITOLAK", tolakSemua.trim()), setTolakSemua(null), setError(""))
                }
                className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md bg-[var(--accent-red)] text-white hover:opacity-90"
              >
                Terapkan ke semua
              </button>
              <button onClick={() => setTolakSemua(null)} className={btn}>
                Batal
              </button>
            </>
          )}
          <span className="text-xs text-[var(--text-muted)]">lalu klik Simpan di bawah. Item yang sudah diputuskan level di atas Anda tidak berubah.</span>
        </div>
      )}
      <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-zebra)] text-xs text-[var(--text-secondary)]">
            <tr className="text-left">
              <th className="px-2 py-2">No</th>
              <th className="px-2 py-2">Uraian</th>
              <th className="px-2 py-2">Satuan</th>
              <th className="px-2 py-2 text-right">Jumlah</th>
              <th className="px-2 py-2">Urgensi</th>
              <th className="px-2 py-2">Keterangan/Stok</th>
              <th className="px-2 py-2 w-64">Status Approval</th>
              <th className="px-2 py-2 w-24">Disetujui</th>
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => {
              const e = edit[l.id!];
              const kunci = !bukaApproval || terkunci(l);
              return (
                <tr key={l.id} className="border-t border-[var(--border)] align-top">
                  <td className="px-2 py-1.5 text-[var(--text-muted)]">{i + 1}</td>
                  <td className="px-2 py-1.5 font-medium">{l.nama}</td>
                  <td className="px-2 py-1.5">{l.satuan}</td>
                  <td className="px-2 py-1.5 text-right">{fmt(l.jumlah, 2)}</td>
                  <td className={`px-2 py-1.5 ${URG_CLS[l.urgensi]}`}>{URGENSI_LABEL[l.urgensi]}</td>
                  <td className="px-2 py-1.5 text-xs text-[var(--text-secondary)]">{[l.stok_text, l.keterangan].filter(Boolean).join(" · ")}</td>
                  <td className="px-2 py-1">
                    <select
                      disabled={kunci}
                      title={
                        final
                          ? "Dokumen sudah final"
                          : terkunci(l)
                            ? `Sudah diputuskan ${l.approval_oleh ?? ""} (${RANK_LABEL[l.approval_level ?? 0]}); hanya level yang sama atau lebih tinggi yang bisa mengubahnya`
                            : bukaApproval
                              ? undefined
                              : "Status approval diubah oleh penanda tangan Diketahui / Disetujui atau akun dengan hak Approve Permintaan Obat"
                      }
                      value={e?.status}
                      onChange={(ev) => {
                        const status = ev.target.value as PermintaanLineStatus;
                        // Disetujui follows the status: all of it, 0, or typed for Sebagian.
                        const disetujui = status === "APPROVED" ? String(l.jumlah) : status === "DITOLAK" ? "0" : status === "SEBAGIAN" ? (e?.status === "SEBAGIAN" ? e.disetujui : "") : "";
                        set(l.id!, { status, disetujui });
                      }}
                      className={cellIn}
                    >
                      {(Object.keys(STATUS_LABEL) as PermintaanLineStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    {e && perluAlasan(e.status) && (
                      <input
                        disabled={kunci}
                        value={e.alasan}
                        onChange={(ev) => set(l.id!, { alasan: ev.target.value })}
                        placeholder={e.status === "DITOLAK" ? "Alasan ditolak (wajib)" : "Alasan disetujui sebagian (wajib)"}
                        maxLength={300}
                        className={`${cellIn} mt-1 text-xs ${cekAlasan && e.alasan.trim().length < 3 ? "!border-[var(--accent-red)] bg-[var(--accent-red-bg)]" : ""}`}
                      />
                    )}
                    {l.approval_oleh && (
                      <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                        oleh {l.approval_oleh}
                        {(l.approval_level ?? 0) > 0 && ` (${RANK_LABEL[l.approval_level!]})`}
                        {l.approval_at && ` · ${new Date(l.approval_at).toLocaleDateString("id-ID")}`}
                      </p>
                    )}
                  </td>
                  <td className="px-2 py-1">
                    <input
                      disabled={kunci || e?.status !== "SEBAGIAN"}
                      type="number"
                      min={0}
                      max={l.jumlah}
                      value={e?.disetujui ?? ""}
                      onChange={(ev) => set(l.id!, { disetujui: ev.target.value })}
                      placeholder={e?.status === "SEBAGIAN" ? "berapa?" : ""}
                      title={e?.status === "SEBAGIAN" ? `Jumlah yang disetujui (kurang dari ${fmt(l.jumlah, 2)})` : "Otomatis: Approved = jumlah permintaan, Ditolak = 0"}
                      className={`${cellIn} ${
                        cekAlasan && e?.status === "SEBAGIAN" && !(Number(e.disetujui) > 0 && Number(e.disetujui) < l.jumlah) ? "!border-[var(--accent-red)] bg-[var(--accent-red-bg)]" : ""
                      }`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {bukaApproval && (
        <div className="flex flex-wrap items-center gap-2">
          {error && <span className="text-sm text-[var(--accent-red)]">{error}</span>}
          {msg && <span className="text-sm text-[var(--accent-green)]">{msg}</span>}
          <span className="ml-auto" />
          <button onClick={simpan} disabled={saving} className={btnBlue}>
            <Save size={15} /> {saving ? "Menyimpan..." : "Simpan approval item"}
          </button>
        </div>
      )}
      <p className="text-[11px] text-[var(--text-muted)]">
        Approval per item diisi selama proses tanda tangan oleh Diketahui / Disetujui (Sebagian dan Ditolak wajib alasan). Setelah tanda tangan keempat, item yang
        masih Menunggu otomatis Approved dan dokumen final, siap dicetak sebagai bukti PR / PO.
      </p>
    </div>
  );
}

// ---- Rekap Permintaan: every requested item, as the request spreadsheet ----
function Rekap({ klinik }: { klinik: string }) {
  const [periode, setPeriode] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<PermintaanRekapRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setRows(null);
    api
      .permintaanRekap({ klinik, periode, status })
      .then((r) => setRows(r.rows))
      .catch((e) => setError(errorText(e, "Gagal memuat rekap")));
  }, [klinik, periode, status]);
  const report = async (): Promise<TableReport> => ({
    title: "PERMINTAAN (REQUEST) OBAT",
    subtitle: [`Klinik Estate ${estateLabel(klinik)}`, periode && `Periode ${periode}`, status && `Status ${STATUS_LABEL[status as PermintaanLineStatus]}`].filter(Boolean) as string[],
    landscape: true,
    columns: [
      { label: "Tanggal Request" },
      { label: "Estate" },
      { label: "Nama Obat" },
      { label: "Satuan" },
      { label: "Jumlah Permintaan", align: "right" },
      { label: "Tingkat Urgent" },
      { label: "Status Approval" },
      { label: "Jumlah Disetujui", align: "right" },
      { label: "Keterangan" },
    ],
    rows: (rows ?? []).map((r) => [
      tgl(r.tanggal),
      estateLabel(r.klinik),
      r.nama,
      r.satuan,
      r.jumlah,
      URGENSI_LABEL[r.urgensi],
      STATUS_LABEL[r.status],
      r.disetujui,
      [r.nomor, r.alasan && `alasan: ${r.alasan}`, r.keterangan].filter(Boolean).join(" · "),
    ]),
  });
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg">
      <div className="flex flex-wrap items-center gap-2 p-3 border-b border-[var(--border)]">
        <input type="month" value={periode} onChange={(e) => setPeriode(e.target.value)} className={inputCls} aria-label="Bulan" />
        {periode && (
          <button onClick={() => setPeriode("")} className="text-xs text-[var(--accent-blue)] hover:underline">
            semua bulan
          </button>
        )}
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls} aria-label="Status">
          <option value="">Semua status</option>
          {(Object.keys(STATUS_LABEL) as PermintaanLineStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <div className="ml-auto flex gap-2">
          <ExportButtons total={rows?.length ?? 0} buildReport={report} fileName={`permintaan-obat-${klinik.toLowerCase()}`} />
        </div>
      </div>
      {error && <p className="px-3 pt-2 text-xs text-[var(--accent-red)]">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#4472c4] text-white text-xs">
            <tr>
              {["Tanggal Request", "Estate", "Nama Obat", "Satuan", "Jumlah Permintaan", "Tingkat Urgent", "Status Approval", "Jumlah Disetujui", "Keterangan"].map((h) => (
                <th key={h} className="px-3 py-2 text-center font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!rows ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-[var(--text-muted)]">
                  Memuat...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-[var(--text-muted)]">
                  Belum ada permintaan yang diajukan.
                </td>
              </tr>
            ) : (
              rows.map((r, i) => (
                <tr key={r.id} className={i % 2 ? "bg-[#dce3f3]/40" : ""}>
                  <td className="px-3 py-1.5 text-center">{tgl(r.tanggal)}</td>
                  <td className="px-3 py-1.5 text-center">{estateLabel(r.klinik)}</td>
                  <td className="px-3 py-1.5">{r.nama}</td>
                  <td className="px-3 py-1.5 text-center">{r.satuan}</td>
                  <td className="px-3 py-1.5 text-center">{fmt(r.jumlah, 2)}</td>
                  <td className={`px-3 py-1.5 text-center ${URG_CLS[r.urgensi]}`}>{URGENSI_LABEL[r.urgensi]}</td>
                  <td className="px-3 py-1.5 text-center">{STATUS_LABEL[r.status]}</td>
                  <td className="px-3 py-1.5 text-right">{fmt(r.disetujui, 2)}</td>
                  <td className="px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                    {r.nomor}
                    {r.alasan && ` · alasan: ${r.alasan}`}
                    {r.keterangan && ` · ${r.keterangan}`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// The request's place in the sign-off: Draft (or sent back), waiting for a box, or signed in full.
function StatusSurat({ p }: { p: Pick<Permintaan, "status" | "approval" | "tolak"> }) {
  const cls = "text-xs px-2 py-0.5 rounded-full border whitespace-nowrap";
  if (p.status === "DRAFT")
    return p.tolak ? (
      <span className={`${cls} border-[var(--accent-red-border)] text-[var(--accent-red)] bg-[var(--accent-red-bg)]`} title={`Alasan: ${p.tolak.alasan}`}>
        Ditolak ({TTD_LEVEL_LABEL[p.tolak.level]})
      </span>
    ) : (
      <span className={`${cls} border-[var(--border)] text-[var(--text-secondary)]`}>Draft</span>
    );
  if (p.status === "DISETUJUI") return <span className={`${cls} border-[var(--accent-green-border)] text-[var(--accent-green)] bg-[var(--accent-green-bg)]`}>Disetujui</span>;
  const belum = TTD_URUT.filter((k) => !p.approval?.[k]);
  return (
    <span className={`${cls} border-[var(--accent-amber-border)] text-[var(--accent-amber)] bg-[var(--accent-amber-bg)]`} title={`Belum: ${belum.map((k) => TTD_LEVEL_LABEL[k]).join(", ")}`}>
      Menunggu tanda tangan ({4 - belum.length}/4)
    </span>
  );
}

// ---- Tanda tangan: the four boxes, signed in order; the next box is signed (Setujui) or refused with an alasan by the
// person named in it (or, when that name has no account, whoever has the tick) - the server says who (bisa_ttd) ----
function TtdPanel({ p, onDone }: { p: Permintaan; onDone: () => void }) {
  const { user } = useAuth();
  const [tolakMode, setTolakMode] = useState(false);
  const [alasan, setAlasan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  // Recording the WhatsApp answer of the next box (CatatWaPermintaan).
  const [wa, setWa] = useState(false);
  // The box waiting for "Ya, sudah benar" (KonfirmasiTtd) before it is signed.
  const [yakin, setYakin] = useState<(typeof TTD_URUT)[number] | null>(null);
  if (p.status === "DRAFT") return null;
  const bisaOffline = p.status === "DIAJUKAN" && can(user, "klinik.ttd_offline");
  const sudahTtd = user?.role !== "superuser" && TTD_URUT.some((k) => p.approval?.[k]?.user_id === user?.id);
  // The unsigned boxes this account may sign now.
  const bisa = p.status === "DIAJUKAN" && !sudahTtd ? ((p as Permintaan & { bisa_ttd?: string[] }).bisa_ttd ?? []).filter((k): k is (typeof TTD_URUT)[number] => (TTD_URUT as readonly string[]).includes(k)) : [];
  const berikut = TTD_URUT.find((k) => !p.approval?.[k]);
  // The pembuat (or the Upload surat tick) may ask the next signer over WhatsApp and record the answer.
  const bisaWa = p.status === "DIAJUKAN" && !!(p as Permintaan & { bisa_wa?: boolean }).bisa_wa && !!berikut;
  const kirim = async (aksi: "SETUJU" | "TOLAK", level = bisa[0]) => {
    if (!level) return;
    if (aksi === "TOLAK" && alasan.trim().length < 3) return setError("Isi alasan penolakan");
    setBusy(true);
    setError("");
    try {
      await api.permintaanTtd(p.id, { level, aksi, alasan: alasan.trim(), konfirmasi: aksi === "SETUJU" && yakin === level });
      setTolakMode(false);
      setYakin(null);
      setAlasan("");
      onDone();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-[var(--text-primary)]">Tanda Tangan</p>
        <StatusSurat p={p} />
        <span className="ml-auto" />
        {bisaWa && !wa && !offline && (
          <WaTombol teks={waTeksPermintaan(p, berikut!)} untuk={`${TTD_LEVEL_LABEL[berikut!]} (${p.ttd?.[berikut!]?.nama || p.ttd?.[berikut!]?.jabatan || "-"})`} onCatat={() => (setWa(true), setOffline(false))} />
        )}
        {bisaOffline && !offline && !wa && (
          <button onClick={() => setOffline(true)} className={btn} title="Surat ini sudah ditandatangani lengkap di kertas: upload fotonya, permintaan langsung Disetujui">
            <FileUp size={15} /> Upload surat bertanda tangan
          </button>
        )}
      </div>
      {offline && <SuratOffline p={p} onClose={() => setOffline(false)} onDone={() => (setOffline(false), onDone())} />}
      {wa && berikut && <CatatWaPermintaan key={berikut} p={p} level={berikut} onClose={() => setWa(false)} onDone={() => (setWa(false), onDone())} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {TTD_URUT.map((k) => {
          const a = p.approval?.[k];
          const now = bisa.includes(k);
          // Signed "for" the person named in the box, or for a position nobody holds yet (like "for" on a paper letter).
          const kt = kotakTtd(a, p.ttd?.[k]);
          const wk = kt.mode === "for";
          return (
            <div
              key={k}
              className={`rounded-md border px-3 py-2 ${
                a ? "border-[var(--accent-green-border)] bg-[var(--accent-green-bg)]" : now ? "border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)]" : "border-[var(--border)]"
              }`}
            >
              <p className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                {a ? <Check size={12} className="text-[var(--accent-green)]" /> : <CircleDashed size={12} />}
                {TTD_LEVEL_LABEL[k]}
              </p>
              <p className="text-sm font-medium text-[var(--text-primary)] leading-tight mt-0.5">{kt.nama || "-"}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{kt.jabatan}</p>
              {a?.cara === "WA" ? (
                <WaKotak a={a} />
              ) : (
              <p className={`text-[11px] mt-0.5 ${a ? "text-[var(--accent-green)]" : now ? "text-[var(--accent-amber)]" : "text-[var(--text-muted)]"}`}>
                {a?.offline ? `Di surat asli · diupload ${waktuTtd(a.at)}` : wk && a ? <>for · ditandatangani <b>{a.nama}</b> {waktuTtd(a.at)}</> : a ? `Ditandatangani ${waktuTtd(a.at)}` : now ? "Giliran Anda tanda tangan" : k === berikut && p.status === "DIAJUKAN" ? (bisaWa ? "Giliran tanda tangan (di aplikasi atau via WA)" : "Giliran tanda tangan") : "Menunggu kotak sebelumnya"}
              </p>
              )}
              {a?.offline && (
                <p className="text-[11px] mt-0.5 flex flex-wrap gap-x-2">
                  {(a.fotos ?? []).map((f, i) => (
                    <EvidenceLink key={f} id={f} label={(a.fotos?.length ?? 0) > 1 ? `hal ${i + 1}` : "foto surat"} />
                  ))}
                  {a.upload_oleh && <span className="text-[var(--text-muted)]">oleh {a.upload_oleh}</span>}
                </p>
              )}
              {now && bisa.length > 1 && (
                <button onClick={() => (setYakin(k), setError(""))} disabled={busy} className="mt-1.5 inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50">
                  <Check size={12} /> Tandatangani
                </button>
              )}
            </div>
          );
        })}
      </div>
      {bisa.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
          {yakin ? (
            <KonfirmasiTtd
              kotak={TTD_LEVEL_LABEL[yakin]}
              akun={user?.nama ?? ""}
              namaDiSurat={p.ttd?.[yakin]?.nama}
              akibat={`Tanda tangan langsung tersimpan di permintaan ${p.nomor}; tidak bisa dibatalkan sendiri.`}
              busy={busy}
              onYa={() => kirim("SETUJU", yakin)}
              onBatal={() => (setYakin(null), setError(""))}
            />
          ) : tolakMode ? (
            <>
              <input
                autoFocus
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="Alasan penolakan (wajib), mis. jumlah terlalu banyak, obat X masih ada stok"
                maxLength={500}
                className={`${inputCls} flex-1 min-w-[240px]`}
              />
              <button onClick={() => kirim("TOLAK")} disabled={busy} className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-md bg-[var(--accent-red)] text-white hover:opacity-90 disabled:opacity-50">
                Tolak & kembalikan
              </button>
              <button onClick={() => (setTolakMode(false), setError(""))} disabled={busy} className={btn}>
                Batal
              </button>
            </>
          ) : (
            <>
              <span className="text-sm text-[var(--text-secondary)]">
                {bisa.length === 1 ? (
                  <>
                    Anda menandatangani sebagai <b>{TTD_LEVEL_LABEL[bisa[0]]}</b>.
                  </>
                ) : (
                  "Pilih kotak yang ditandatangani (tombol di kotaknya)."
                )}
              </span>
              <span className="ml-auto" />
              <button onClick={() => setTolakMode(true)} disabled={busy} className={btn}>
                Tolak
              </button>
              {bisa.length === 1 && (
                <button onClick={() => (setYakin(bisa[0]), setError(""))} disabled={busy} className={btnBlue}>
                  <Check size={15} /> {busy ? "Menyimpan..." : "Setujui & tandatangani"}
                </button>
              )}
            </>
          )}
          {error && <span className="w-full text-xs text-[var(--accent-red)]">{error}</span>}
        </div>
      )}
      {p.status === "DIAJUKAN" && sudahTtd && <p className="text-xs text-[var(--text-muted)]">Anda sudah menandatangani permintaan ini; kotak lain ditandatangani orang lain.</p>}
      {p.status === "DIAJUKAN" && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Tanda tangan berurutan: Dibuat oleh → Diketahui → Disetujui 1 → Disetujui 2; notifikasi dikirim ke penandatangan berikutnya. Approval per item (Sebagian / Ditolak dengan alasan) bisa diisi Diketahui / Disetujui sekarang; jumlah & tanggal
          pemenuhan terbuka setelah keempat kotak ditandatangani.
        </p>
      )}
    </div>
  );
}

// The decision per item (Approved / Sebagian with the amount / Ditolak) with its alasan, as on the paper form or in
// the WhatsApp reply.
function KeputusanTabel({
  lines,
  item,
  set,
  cek,
  kolom,
  sumber,
}: {
  lines: PermintaanLine[];
  item: Record<number, KeputusanItem>;
  set: (id: number, patch: Partial<KeputusanItem>) => void;
  cek: boolean;
  kolom: string;
  sumber: string;
}) {
  const merah = "!border-[var(--accent-red)] bg-[var(--accent-red-bg)]";
  return (
    <div className="bg-white border border-[var(--border)] rounded-md overflow-auto max-h-[360px]">
      <table className="w-full text-sm">
        <thead className="bg-[var(--bg-zebra)] text-xs text-[var(--text-secondary)] sticky top-0">
          <tr className="text-left">
            <th className="px-2 py-1.5">No</th>
            <th className="px-2 py-1.5">Uraian</th>
            <th className="px-2 py-1.5 text-right">Diminta</th>
            <th className="px-2 py-1.5 w-36">{kolom}</th>
            <th className="px-2 py-1.5 w-24">Disetujui</th>
            <th className="px-2 py-1.5">Alasan</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const e = item[l.id!];
            return (
              <tr key={l.id} className="border-t border-[var(--border)] align-top">
                <td className="px-2 py-1 text-[var(--text-muted)]">{i + 1}</td>
                <td className="px-2 py-1">{l.nama}</td>
                <td className="px-2 py-1 text-right whitespace-nowrap">
                  {fmt(l.jumlah, 2)} {l.satuan}
                </td>
                <td className="px-2 py-1">
                  <select value={e.status} onChange={(ev) => set(l.id!, { status: ev.target.value as PermintaanLineStatus, disetujui: "" })} className={cellIn}>
                    <option value="APPROVED">Approved</option>
                    <option value="SEBAGIAN">Sebagian</option>
                    <option value="DITOLAK">Ditolak</option>
                  </select>
                </td>
                <td className="px-2 py-1">
                  {e.status === "SEBAGIAN" ? (
                    <input
                      type="number"
                      min={0}
                      max={l.jumlah}
                      value={e.disetujui}
                      onChange={(ev) => set(l.id!, { disetujui: ev.target.value })}
                      placeholder="berapa?"
                      className={`${cellIn} ${cek && keputusanJumlahSalah(l, e) ? merah : ""}`}
                    />
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">{e.status === "APPROVED" ? fmt(l.jumlah, 2) : "0"}</span>
                  )}
                </td>
                <td className="px-2 py-1">
                  {perluAlasan(e.status) && (
                    <input
                      value={e.alasan}
                      onChange={(ev) => set(l.id!, { alasan: ev.target.value })}
                      placeholder={`Alasan sesuai ${sumber} (wajib)`}
                      maxLength={300}
                      className={`${cellIn} ${cek && keputusanAlasanKurang(e) ? merah : ""}`}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
const keputusanJumlahSalah = (l: PermintaanLine, e: KeputusanItem) => e.status === "SEBAGIAN" && !(Number(e.disetujui) > 0 && Number(e.disetujui) < l.jumlah);
const keputusanAlasanKurang = (e: KeputusanItem) => perluAlasan(e.status) && e.alasan.trim().length < 3;
// The items' current decisions as the starting point (an item still waiting = Approved).
const keputusanAwal = (lines: PermintaanLine[]) =>
  Object.fromEntries(
    lines.map((l) => {
      const status: PermintaanLineStatus = !l.status || l.status === "MENUNGGU" ? "APPROVED" : l.status;
      return [l.id!, { status, disetujui: status === "SEBAGIAN" && l.disetujui !== null && l.disetujui !== undefined ? String(l.disetujui) : "", alasan: l.alasan ?? "" }];
    })
  ) as Record<number, KeputusanItem>;

// The request as a WhatsApp message to the signer of `level`: the items with what was decided so far, and the
// answer asked (SETUJU, or the items cut / refused with the reason, or TIDAK).
function waTeksPermintaan(p: Permintaan, level: (typeof TTD_URUT)[number]) {
  const o = p.ttd?.[level];
  const sudah = TTD_URUT.filter((k) => p.approval?.[k]).map((k) => `${TTD_LEVEL_LABEL[k]}: ${p.approval[k]!.nama}`);
  // Every item (the reply refers to them by number); keterangan and stok without saying the same thing twice.
  const items = p.lines.map((l, i) => {
    const ket = [l.keterangan, l.stok_text]
      .map((x) => (x ?? "").trim())
      .filter((x, j, a) => x && !a.slice(0, j).some((y) => y && (y.toLowerCase().includes(x.toLowerCase()) || x.toLowerCase().includes(y.toLowerCase()))))
      .join(", ");
    const kep =
      l.status === "SEBAGIAN"
        ? ` [disetujui ${fmt(l.disetujui ?? 0, 2)}${l.alasan ? `: ${l.alasan}` : ""}]`
        : l.status === "DITOLAK"
          ? ` [ditolak${l.alasan ? `: ${l.alasan}` : ""}]`
          : "";
    return `${i + 1}. ${l.nama} - ${fmt(l.jumlah, 2)} ${l.satuan} (${URGENSI_LABEL[l.urgensi] ?? l.urgensi})${ket ? ` · ${ket}` : ""}${kep}`;
  });
  return [
    `*Mohon persetujuan Permintaan Obat*`,
    `Nomor: ${p.nomor}`,
    `Klinik: ${estateLabel(p.klinik)} · Tanggal: ${p.tanggal.split("-").reverse().join("/")}${p.periode ? ` · Periode: ${p.periode}` : ""}`,
    `Untuk: ${TTD_LEVEL_LABEL[level]} - ${[o?.nama, o?.jabatan].filter(Boolean).join(", ") || "-"}`,
    sudah.length ? `Sudah ditandatangani: ${sudah.join("; ")}` : "",
    "",
    `Item (${p.lines.length}):`,
    items.join("\n"),
    "",
    `Mohon dicek. Balas *SETUJU* bila semua disetujui, atau sebutkan *nomor item* yang dikurangi (berapa) / ditolak beserta alasannya. Balas *TIDAK* bila seluruh permintaan ditolak.`,
  ]
    .filter((x, i, a) => x !== "" || (i > 0 && a[i - 1] !== ""))
    .join("\n");
}

// Recording the WhatsApp answer of the next box, with the decision per item in the reply.
function CatatWaPermintaan({ p, level, onClose, onDone }: { p: Permintaan; level: (typeof TTD_URUT)[number]; onClose: () => void; onDone: () => void }) {
  const [item, setItem] = useState<Record<number, KeputusanItem>>(() => keputusanAwal(p.lines));
  const [cek, setCek] = useState(false);
  const set = (id: number, patch: Partial<KeputusanItem>) => setItem((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const n = (s: PermintaanLineStatus) => p.lines.filter((l) => item[l.id!].status === s).length;
  return (
    <CatatJawabanWa
      kotak={TTD_LEVEL_LABEL[level]}
      namaAwal={p.ttd?.[level]?.nama ?? ""}
      jabatanAwal={p.ttd?.[level]?.jabatan ?? ""}
      cekSetuju={() => {
        const salah = p.lines.filter((l) => keputusanJumlahSalah(l, item[l.id!]) || keputusanAlasanKurang(item[l.id!]));
        if (!salah.length) return null;
        setCek(true);
        return `Lengkapi item Sebagian (jumlah disetujui) / Ditolak (alasan): ${salah.map((l) => l.nama).join(", ")}`;
      }}
      onSimpan={async (j) => {
        await api.permintaanTtdWa(p.id, {
          level,
          ...j,
          lines: p.lines.map((l) => ({ id: l.id!, status: item[l.id!].status, disetujui: item[l.id!].disetujui === "" ? null : Number(item[l.id!].disetujui), alasan: item[l.id!].alasan.trim() })),
        });
        onDone();
      }}
      onClose={onClose}
    >
      <div>
        <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">
          Item sesuai balasan WA{" "}
          <span className="font-normal text-[var(--text-muted)]">
            ({n("APPROVED")} approved · {n("SEBAGIAN")} sebagian · {n("DITOLAK")} ditolak) · yang tidak disebut di balasan biarkan Approved
          </span>
        </p>
        <KeputusanTabel lines={p.lines} item={item} set={set} cek={cek} kolom="Di balasan WA" sumber="balasan WA" />
      </div>
    </CatatJawabanWa>
  );
}

// ---- Surat offline: the form signed in full on paper, uploaded as photos (one per page) with the names as written in
// each box not signed in the app and the decision per item as on the paper; the request becomes final ----
type KeputusanItem = { status: PermintaanLineStatus; disetujui: string; alasan: string };
function SuratOffline({ p, onClose, onDone }: { p: Permintaan; onClose: () => void; onDone: () => void }) {
  const fotoAktif = useEvidenceEnabled();
  const [fotos, setFotos] = useState<string[]>([]);
  const kosong = TTD_URUT.filter((k) => !p.approval?.[k]);
  const [ttd, setTtd] = useState(
    () => Object.fromEntries(kosong.map((k) => [k, { nama: p.ttd?.[k]?.nama ?? "", jabatan: p.ttd?.[k]?.jabatan ?? "" }])) as Record<string, { nama: string; jabatan: string }>
  );
  const [item, setItem] = useState<Record<number, KeputusanItem>>(() => keputusanAwal(p.lines));
  const [cek, setCek] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (id: number, patch: Partial<KeputusanItem>) => setItem((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const n = (s: PermintaanLineStatus) => p.lines.filter((l) => item[l.id!].status === s).length;
  const kirim = async () => {
    setError("");
    if (!fotos.length) return setError("Upload foto surat yang sudah ditandatangani (semua halaman)");
    const tanpaNama = kosong.filter((k) => ttd[k].nama.trim().length < 2);
    if (tanpaNama.length) return setCek(true), setError(`Isi nama penanda tangan sesuai surat: ${tanpaNama.map((k) => TTD_LEVEL_LABEL[k]).join(", ")}`);
    const salah = p.lines.filter((l) => keputusanJumlahSalah(l, item[l.id!]) || keputusanAlasanKurang(item[l.id!]));
    if (salah.length) return setCek(true), setError(`Lengkapi item Sebagian (jumlah disetujui) / Ditolak (alasan): ${salah.map((l) => l.nama).join(", ")}`);
    if (!window.confirm(`Simpan ${p.nomor} sebagai Disetujui dari surat bertanda tangan?\n${n("APPROVED")} approved, ${n("SEBAGIAN")} sebagian, ${n("DITOLAK")} ditolak. Setelah ini dokumen final.`)) return;
    setBusy(true);
    try {
      await api.permintaanSuratOffline(p.id, {
        evidence_ids: fotos,
        ttd: Object.fromEntries(kosong.map((k) => [k, { nama: ttd[k].nama.trim(), jabatan: ttd[k].jabatan.trim() }])),
        lines: p.lines.map((l) => ({ id: l.id!, status: item[l.id!].status, disetujui: item[l.id!].disetujui === "" ? null : Number(item[l.id!].disetujui), alasan: item[l.id!].alasan.trim() })),
      });
      onDone();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };
  const merah = "!border-[var(--accent-red)] bg-[var(--accent-red-bg)]";
  return (
    <div className="rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] p-3 space-y-3">
      <div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">Upload surat yang sudah ditandatangani</p>
        <p className="text-xs text-[var(--text-secondary)]">
          Untuk surat yang ditandatangani lengkap di kertas. Kotak yang belum ditandatangani di aplikasi diisi nama sesuai surat dan ditandai &quot;di surat asli&quot;; approval item
          sesuai coretan di surat. Setelah disimpan permintaan langsung Disetujui (final).
        </p>
      </div>
      <div>
        <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">1. Foto surat ({fotos.length} halaman)</p>
        {!fotoAktif ? (
          <p className="text-xs text-[var(--accent-red)]">Penyimpanan foto belum aktif, surat belum bisa diupload.</p>
        ) : (
          <div className="flex flex-wrap items-start gap-3">
            {fotos.map((f, i) => (
              <span key={f} className="inline-flex items-center gap-1 text-xs rounded border border-[var(--border)] bg-white px-2 py-1">
                <EvidenceLink id={f} label={`Halaman ${i + 1}`} />
                <button onClick={() => setFotos((x) => x.filter((y) => y !== f))} title="Hapus halaman ini" className="text-[var(--text-muted)] hover:text-[var(--accent-red)]">
                  <X size={12} />
                </button>
              </span>
            ))}
            {fotos.length < 10 && (
              <div className="min-w-[220px]">
                <EvidenceInput key={fotos.length} value={null} onChange={(id) => id && setFotos((x) => (x.includes(id) ? x : [...x, id]))} label={fotos.length ? "Tambah halaman" : "Foto halaman 1"} />
              </div>
            )}
          </div>
        )}
      </div>
      {kosong.length > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">2. Penanda tangan di surat</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {kosong.map((k) => (
              <div key={k} className="space-y-1">
                <p className="text-[11px] text-[var(--text-secondary)]">{TTD_LEVEL_LABEL[k]}</p>
                <input
                  value={ttd[k].nama}
                  onChange={(e) => setTtd({ ...ttd, [k]: { ...ttd[k], nama: e.target.value } })}
                  placeholder="Nama"
                  maxLength={100}
                  className={`${inputCls} w-full ${cek && ttd[k].nama.trim().length < 2 ? merah : ""}`}
                />
                <input value={ttd[k].jabatan} onChange={(e) => setTtd({ ...ttd, [k]: { ...ttd[k], jabatan: e.target.value } })} placeholder="Jabatan" maxLength={100} className={`${inputCls} w-full`} />
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="text-xs font-medium text-[var(--text-secondary)] mb-1">
          {kosong.length ? 3 : 2}. Approval item sesuai surat{" "}
          <span className="font-normal text-[var(--text-muted)]">
            ({n("APPROVED")} approved · {n("SEBAGIAN")} sebagian · {n("DITOLAK")} ditolak)
          </span>
        </p>
        <KeputusanTabel lines={p.lines} item={item} set={set} cek={cek} kolom="Di surat" sumber="surat" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {error && <span className="text-sm text-[var(--accent-red)]">{error}</span>}
        <span className="ml-auto" />
        <button onClick={onClose} disabled={busy} className={btn}>
          Batal
        </button>
        <button onClick={kirim} disabled={busy || !fotoAktif} className={btnBlue}>
          <Check size={15} /> {busy ? "Menyimpan..." : "Simpan & setujui"}
        </button>
      </div>
    </div>
  );
}
