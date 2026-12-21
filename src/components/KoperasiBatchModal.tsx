import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Save, Trash2, X } from "lucide-react";
import { api, errorText, type KopAnggota, type KopBarang, type KopDraft, type KopDraftRingkas } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { can } from "../lib/access";
import { BatchGrid, HeaderField, fmtNum, headerInputCls, isBlankIn, localToday, parseNum, runningStock, type Cells, type GridCol } from "./BatchGrid";

// Input Banyak for the koperasi: many rows typed as a table and saved in one go (all or none).
// Pengambilan: one day, each row one barang of one anggota (by NIK; a karyawan not yet anggota becomes
// one), harga = the barang's harga jual unless typed; the stock and each anggota's Rp 1.500.000 a month
// are checked row after row. Pembelian: one day, each row one barang bought, its own No PO / nota.
const rp = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;
const norm = (s: string | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toUpperCase();

function useBarang() {
  const [items, setItems] = useState<KopBarang[]>([]);
  const [loading, setLoading] = useState(true);
  // reload: after a barang was added from the table (Barang baru).
  const reload = () =>
    api
      .kopBarang({ aktif: "1" })
      .then(setItems)
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  useEffect(() => {
    reload();
  }, []);
  const byKode = useMemo(() => new Map(items.map((i) => [i.kode.toUpperCase(), i])), [items]);
  // The full name typed instead of the kode counts too, when only one barang has it.
  const byNama = useMemo(() => {
    const m = new Map<string, KopBarang | null>();
    for (const i of items) m.set(norm(i.nama), m.has(norm(i.nama)) ? null : i);
    return m;
  }, [items]);
  const itemOf = (c: Cells) => byKode.get(norm(c.barang)) ?? byNama.get(norm(c.barang)) ?? undefined;
  return { items, loading, byKode, itemOf, reload };
}

// depo: Input Galon of the Depo Air tab - the barang is the depot's air galon (no Kode Barang column), the rows are
// that depot's sales, kasbon (potong gaji) like any Stock Out.
export function KopJualBatchModal({ onClose, onSuccess, depo }: { onClose: () => void; onSuccess: (count: number) => void; depo?: "NILAM" | "FIRUS" }) {
  const [tanggal, setTanggal] = useState(localToday());
  const periode = tanggal.slice(0, 7);
  const { items, loading, byKode, itemOf: itemOfBarang } = useBarang();
  const galon = depo ? items.find((i) => i.depo_air && i.aktif !== false) : undefined;
  const itemOf = (c: Cells) => (depo ? galon : itemOfBarang(c));
  const depoNama = depo === "FIRUS" ? "Depo Firus" : "Depo Nilam";
  const [anggota, setAnggota] = useState<KopAnggota[]>([]);
  const [limit, setLimit] = useState(1_500_000);
  // Potong gaji already taken in the periode, per anggota.
  const [terpakai, setTerpakai] = useState<Map<string, number>>(new Map());
  // Karyawan typed by NIK who aren't anggota yet, looked up once each.
  const [extra, setExtra] = useState<Map<string, KopAnggota | null>>(new Map());
  const asked = useRef(new Set<string>());

  // Karyawan with a bill still open after its due date can't take goods.
  const [nunggak, setNunggak] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    api.kopAnggota({ status: "aktif" }).then(setAnggota).catch(() => setAnggota([]));
    api
      .kopTunggakan()
      .then((l) => setNunggak(new Map(l.map((t) => [t.kode.toUpperCase(), t.sisa]))))
      .catch(() => setNunggak(new Map()));
  }, []);
  useEffect(() => {
    api
      .kopRekap(periode)
      .then((r) => (setLimit(r.limit), setTerpakai(new Map(r.data.map((x) => [x.kode, x.potong_gaji])))))
      .catch(() => setTerpakai(new Map()));
  }, [periode]);

  const byAnggota = useMemo(() => new Map(anggota.map((a) => [a.kode.toUpperCase(), a])), [anggota]);
  const anggotaOf = (c: Cells): KopAnggota | null | undefined => {
    const k = norm(c.anggota).replace(/\s/g, "");
    if (!k) return undefined;
    const a = byAnggota.get(k);
    if (a) return a;
    if (extra.has(k)) return extra.get(k);
    if (k.length >= 5 && !asked.current.has(k)) {
      asked.current.add(k);
      api
        .kopPickAnggota(k)
        .then((list) => setExtra((m) => new Map(m).set(k, list.find((x) => x.kode.toUpperCase() === k) ?? null)))
        .catch(() => setExtra((m) => new Map(m).set(k, null)));
    }
    return undefined;
  };
  // Stock Out sells at the master harga jual (the server applies it too); change it in Stok Barang.
  const hargaOf = (c: Cells) => itemOf(c)?.harga_jual ?? NaN;

  const columns: GridCol[] = [
    {
      key: "anggota",
      label: "NIK / Anggota",
      width: 200,
      carry: true,
      options: anggota.map((a) => ({ value: a.kode, label: `${a.nama}${a.jabatan ? ` · ${a.jabatan}` : ""}` })),
      placeholder: "ketik nama / NIK",
      hint: (c) => {
        const a = anggotaOf(c);
        if (a?.jenis === "INSTANSI") return `${a.nama} · instansi (tanpa limit)`;
        if (a) {
          // What this person already took this month (saved bon), and the rest of the limit before these rows.
          const sudah = terpakai.get(a.kode.toUpperCase()) ?? 0;
          return `${a.nama}${a.baru ? " · anggota baru" : ""}${a.jenis === "KARYAWAN" && a.di_master === false ? " · TIDAK DI MASTER KARYAWAN (resign / pindah?)" : ""} · bulan ini ${rp(sudah)}, sisa ${rp(Math.max(limit - sudah, 0))}`;
        }
        if (!norm(c.anggota)) return undefined;
        return extra.has(norm(c.anggota).replace(/\s/g, "")) ? "tidak ada di master karyawan" : "mencari...";
      },
    },
    ...(depo
      ? []
      : [
          {
            key: "barang",
            label: "Kode Barang",
            width: 240,
            options: items.map((i) => ({ value: i.kode, label: `${i.nama} · ${i.lacak_stok ? `stok ${fmtNum(i.stok)} ${i.satuan}` : "tanpa stok"} · ${rp(i.harga_jual)}`, stok: i.lacak_stok ? Number(i.stok) : null })),
            placeholder: loading ? "memuat daftar..." : "ketik kode / nama",
            hint: (c: Cells) => {
              const i = itemOf(c);
              return i ? `${i.nama} · ${i.lacak_stok ? `stok ${fmtNum(i.stok)} ${i.satuan}` : "tanpa stok"}` : norm(c.barang) && !loading ? "tidak ada di daftar barang" : undefined;
            },
          },
        ]),
    {
      key: "jumlah",
      label: depo ? "Jumlah galon" : "Jumlah",
      width: 130,
      type: "number",
      align: "right",
      hint: (c) => {
        const it = itemOf(c);
        if (!it) return undefined;
        const q = parseNum(c.jumlah);
        return q > 0 ? `${it.satuan} × ${rp(it.harga_jual)} = ${rp(q * it.harga_jual)}` : `${it.satuan} · ${rp(it.harga_jual)}`;
      },
    },
  ];
  const blank = isBlankIn(columns);
  const blankRow: Cells = { anggota: "", barang: "", jumlah: "", harga: "" };
  const kodeOf = (c: Cells) => {
    const a = anggotaOf(c);
    return a ? a.kode.toUpperCase() : "";
  };

  const stock = (rows: Cells[]) =>
    runningStock(rows, {
      start: (k) => byKode.get(k)?.stok ?? 0,
      keyOf: (c) => (itemOf(c)?.lacak_stok ? itemOf(c)!.kode.toUpperCase() : ""),
      delta: (c) => (parseNum(c.jumlah) > 0 ? -parseNum(c.jumlah) : 0),
      blank,
    });
  // Sisa limit of the row's anggota after it (instansi: none) - shown as soon as the NIK is known,
  // before any barang is typed.
  const sisa = (rows: Cells[]) => {
    const run = new Map<string, number>();
    return rows.map((c) => {
      const a = anggotaOf(c);
      if (!a || a.jenis !== "KARYAWAN") return null;
      const k = a.kode.toUpperCase();
      const before = run.has(k) ? run.get(k)! : limit - (terpakai.get(k) ?? 0);
      const q = parseNum(c.jumlah);
      const h = hargaOf(c);
      const after = Math.round((before - (q > 0 && Number.isFinite(h) ? q * h : 0)) * 100) / 100;
      run.set(k, after);
      return { before, after };
    });
  };

  const problem = (c: Cells, i: number, rows: Cells[]) => {
    const a = anggotaOf(c);
    const q = parseNum(c.jumlah);
    const h = hargaOf(c);
    const missing = [!a && "Anggota (NIK yang terdaftar)", !itemOf(c) && (depo ? "Barang air galon (tandai Depo Air di Stok Barang)" : "Barang (pilih dari daftar)"), !(q > 0) && "Jumlah", !(h >= 0) && "Harga"].filter(Boolean);
    if (missing.length) return `Wajib diisi: ${missing.join(", ")}`;
    if (!a!.aktif) return `${a!.nama} sudah tidak aktif`;
    if (a!.jenis === "KARYAWAN" && nunggak.has(a!.kode.toUpperCase()))
      return `${a!.nama} tidak bisa ngebon: tagihan belum lunas ${rp(nunggak.get(a!.kode.toUpperCase())!)}`;
    const s = stock(rows)[i];
    if (s && s.after < 0) return `Stok ${itemOf(c)!.nama} tidak cukup (tinggal ${fmtNum(s.before)})`;
    const l = sisa(rows)[i];
    if (l && l.after < -0.005) return `${a!.nama} melebihi limit ${rp(limit)} (sisa ${rp(Math.max(l.before, 0))})`;
    return "";
  };

  const submit = async (rows: Cells[], evidenceId: string) => {
    const res = await api.kopJualBatch({
      tanggal,
      evidence_id: evidenceId || null,
      ...(depo ? { depo } : {}),
      rows: rows.map((c) => ({ anggota_kode: kodeOf(c), barang_kode: itemOf(c)!.kode, qty: parseNum(c.jumlah), harga: hargaOf(c) })),
    });
    return res.count;
  };

  return (
    <BatchGrid
      title={depo ? `Input Galon · ${depoNama}` : "Input Banyak Stock Out"}
      subtitle={
        depo
          ? `${galon ? `${galon.nama} · ${rp(galon.harga_jual)} / galon` : loading ? "memuat..." : "barang air galon belum ditandai Depo Air"} · kasbon, dipotong gaji ${new Date(`${periode}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`
          : `Banyak karyawan sekaligus; baris satu orang jadi satu bon, dipotong gaji ${new Date(`${periode}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`
      }
      draftKey={depo ? `batch:koperasi:galon:${depo}` : "batch:koperasi:jual"}
      header={
        <>
          <HeaderField label="Tanggal stock out">
            <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={headerInputCls} />
          </HeaderField>
          <p className="text-xs text-[var(--text-secondary)] self-center max-w-md">
            {depo
              ? `Satu baris per pembeli: NIK / nama dan jumlah galon. Semua tercatat di ${depoNama}. Limit ${rp(limit)} per orang per bulan.`
              : `Isi NIK sekali, barang berikutnya untuk orang yang sama cukup diketik di baris bawahnya (NIK terisi otomatis). Harga kosong = harga jual barang. Limit ${rp(limit)} per orang per bulan.`}
          </p>
        </>
      }
      columns={columns}
      blankRow={blankRow}
      problem={problem}
      saldo={(rows) => sisa(rows).map((s) => (s ? { text: rp(s.after), bad: s.after < -0.005 } : null))}
      saldoLabel="Sisa limit setelah baris"
      summary={(rows) => {
        const total = rows.reduce((s, c) => {
          const q = parseNum(c.jumlah);
          const h = hargaOf(c);
          return s + (q > 0 && Number.isFinite(h) ? q * h : 0);
        }, 0);
        const orang = new Set(rows.map(kodeOf).filter(Boolean)).size;
        return (
          <>
            {orang} orang ·{" "}
            {depo && (
              <>
                <b className="text-[var(--text-primary)]">{fmtNum(rows.reduce((s, c) => s + (parseNum(c.jumlah) > 0 ? parseNum(c.jumlah) : 0), 0))} galon</b> ·{" "}
              </>
            )}
            total <b className="text-[var(--text-primary)]">{rp(total)}</b>
          </>
        );
      }}
      submit={submit}
      onClose={onClose}
      onSuccess={onSuccess}
      evidenceOptional
      carryDown={!depo}
      evidenceLabel="Foto bon (opsional, satu untuk semua baris)"
    />
  );
}

// Input Banyak Stock In: one tanda terima barang masuk in one input. Simpan draft keeps it on the server to finish
// later (from any device); a barang not yet in the master is added here (+ Barang baru) without leaving the table.
export function KopBeliBatchModal({ draft, onClose, onSuccess }: { draft?: KopDraft | null; onClose: () => void; onSuccess: (count: number) => void }) {
  const { user } = useAuth();
  const [tanggal, setTanggal] = useState(draft?.data.tanggal || localToday());
  const [updateHarga, setUpdateHarga] = useState(draft ? draft.data.update_harga !== false : true);
  // The draft's name (e.g. the tanda terima's number / supplier); the draft it is, once saved.
  const [judul, setJudul] = useState(draft?.judul ?? "");
  const [draftId, setDraftId] = useState<number | null>(draft?.id ?? null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [baru, setBaru] = useState(false);
  const [baruInfo, setBaruInfo] = useState("");
  const { items, loading, byKode, itemOf, reload } = useBarang();
  const bolehBarangBaru = can(user, "koperasi.edit");
  const hargaOf = (c: Cells) => {
    const typed = parseNum(c.harga);
    return Number.isFinite(typed) ? typed : (itemOf(c)?.harga_beli ?? NaN);
  };

  const columns: GridCol[] = [
    {
      key: "barang",
      label: "Kode Barang",
      width: 260,
      options: items.map((i) => ({ value: i.kode, label: `${i.nama} · stok ${fmtNum(i.stok)} ${i.satuan} · beli ${rp(i.harga_beli)}` })),
      placeholder: loading ? "memuat daftar..." : "ketik kode / nama",
      hint: (c) => {
        const i = itemOf(c);
        return i
          ? `${i.nama} · stok ${fmtNum(i.stok)} ${i.satuan}`
          : norm(c.barang) && !loading
            ? bolehBarangBaru
              ? "tidak ada di daftar barang: klik + Barang baru di atas"
              : "tidak ada di daftar barang (minta akun Edit Koperasi menambahkannya)"
            : undefined;
      },
    },
    { key: "jumlah", label: "Jumlah", width: 100, type: "number", align: "right", hint: (c) => itemOf(c)?.satuan || undefined },
    {
      key: "harga",
      label: "Harga Beli (Rp)",
      width: 140,
      type: "number",
      align: "right",
      copy: false,
      placeholder: (c) => (itemOf(c) ? fmtNum(itemOf(c)!.harga_beli) : ""),
      hint: (c) => {
        const q = parseNum(c.jumlah);
        const h = hargaOf(c);
        return q > 0 && Number.isFinite(h) ? `= ${rp(q * h)}` : undefined;
      },
    },
    { key: "exp", label: "Tgl Expired", width: 150, type: "date", copy: false },
    { key: "no_po", label: "No PO / Nota", width: 160, carry: true, placeholder: "opsional" },
  ];
  const blank = isBlankIn(columns);
  const blankRow: Cells = { barang: "", jumlah: "", harga: "", exp: "", no_po: "" };
  const run = (rows: Cells[]) =>
    runningStock(rows, {
      start: (k) => byKode.get(k)?.stok ?? 0,
      keyOf: (c) => itemOf(c)?.kode.toUpperCase() ?? "",
      delta: (c) => (parseNum(c.jumlah) > 0 ? parseNum(c.jumlah) : 0),
      blank,
    });

  const problem = (c: Cells) => {
    const missing = [!itemOf(c) && "Barang (pilih dari daftar)", !(parseNum(c.jumlah) > 0) && "Jumlah", !(hargaOf(c) >= 0) && "Harga beli"].filter(Boolean);
    return missing.length ? `Wajib diisi: ${missing.join(", ")}` : "";
  };

  const submit = async (rows: Cells[], evidenceId: string) => {
    const res = await api.kopBeliBatch({
      tanggal,
      evidence_id: evidenceId || null,
      update_harga: updateHarga,
      draft_id: draftId,
      rows: rows.map((c) => ({ barang_kode: itemOf(c)!.kode, qty: parseNum(c.jumlah), harga: hargaOf(c), no_po: (c.no_po ?? "").trim(), ...(c.exp ? { exp_iso: c.exp } : {}) })),
    });
    return res.count;
  };

  // Kept on the server and closed: opened again from Draft Stock In on the page.
  const simpanDraft = async (rows: Cells[], clearLocal: () => void) => {
    setDraftError("");
    if (!rows.length) return setDraftError("Belum ada baris yang diisi");
    setDraftBusy(true);
    try {
      const r = await api.kopDraftSave(draftId, { jenis: "BELI", judul: judul.trim(), data: { tanggal, update_harga: updateHarga, rows } });
      if (r.id) setDraftId(r.id);
      clearLocal();
      onClose();
    } catch (e) {
      setDraftError(errorText(e, "Draft gagal disimpan"));
    } finally {
      setDraftBusy(false);
    }
  };

  return (
    <BatchGrid
      title={draftId ? `Input Banyak Stock In · Draft${judul.trim() ? `: ${judul.trim()}` : ""}` : "Input Banyak Stock In"}
      subtitle="Satu tanda terima barang masuk sekali input; belum selesai? Simpan draft, lanjutkan nanti"
      draftKey={draftId ? `batch:koperasi:beli:draft:${draftId}` : "batch:koperasi:beli"}
      initialRows={draft?.data.rows}
      extra={{ tanggal, updateHarga, judul }}
      onRestoreExtra={(x) => {
        const e = x as { tanggal?: string; updateHarga?: boolean; judul?: string } | null;
        if (e?.tanggal) setTanggal(e.tanggal);
        if (typeof e?.updateHarga === "boolean") setUpdateHarga(e.updateHarga);
        if (e?.judul) setJudul(e.judul);
      }}
      header={
        <>
          <HeaderField label="Tanggal stock in">
            <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={headerInputCls} />
          </HeaderField>
          <HeaderField label="Nama draft / No tanda terima">
            <input value={judul} onChange={(e) => setJudul(e.target.value)} maxLength={120} placeholder="mis. TT 123 · Toko Sumber Rejeki" className={`${headerInputCls} w-64`} />
          </HeaderField>
          <label className="flex items-center gap-2 text-sm self-end pb-1.5">
            <input type="checkbox" checked={updateHarga} onChange={(e) => setUpdateHarga(e.target.checked)} /> Harga jual ke anggota ikut harga beli ini
          </label>
          {bolehBarangBaru && !baru && (
            <button
              type="button"
              onClick={() => (setBaru(true), setBaruInfo(""))}
              title="Barang yang belum ada di Stok Barang: tambahkan di sini, lalu ketik di kolom Kode Barang"
              className="self-end inline-flex items-center gap-1 text-sm px-3 py-1.5 rounded-md border border-[var(--accent-blue-border)] text-[var(--accent-blue)] bg-[var(--accent-blue-bg)] hover:opacity-90"
            >
              <Plus size={14} /> Barang baru
            </button>
          )}
          {baruInfo && <p className="w-full text-xs text-[var(--accent-green)]">{baruInfo}</p>}
          {baru && (
            <BarangBaru
              onBatal={() => setBaru(false)}
              onDibuat={async (kode, nama) => {
                await reload();
                setBaru(false);
                setBaruInfo(`${kode} · ${nama} sudah ditambahkan ke Stok Barang: ketik ${kode} (atau namanya) di kolom Kode Barang.`);
              }}
            />
          )}
        </>
      }
      columns={columns}
      blankRow={blankRow}
      problem={problem}
      saldo={(rows) => run(rows).map((s) => (s ? { text: fmtNum(s.after) } : null))}
      saldoLabel="Stok setelah"
      summary={(rows) => (
        <>
          total{" "}
          <b className="text-[var(--text-primary)]">
            {rp(
              rows.reduce((s, c) => {
                const q = parseNum(c.jumlah);
                const h = hargaOf(c);
                return s + (q > 0 && Number.isFinite(h) ? q * h : 0);
              }, 0)
            )}
          </b>
        </>
      )}
      footerActions={(rows, clearLocal) => (
        <>
          <button
            onClick={() => simpanDraft(rows, clearLocal)}
            disabled={draftBusy || !rows.length}
            title="Simpan dulu tanpa mengubah stok; lanjutkan nanti dari Draft Stock In"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium border border-[var(--border)] bg-white hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <Save size={15} /> {draftBusy ? "Menyimpan draft..." : draftId ? "Simpan draft & tutup" : "Simpan sebagai draft"}
          </button>
          {draftError && <span className="w-full text-xs text-[var(--accent-red)]">{draftError}</span>}
        </>
      )}
      submit={submit}
      onClose={onClose}
      onSuccess={onSuccess}
      evidenceOptional
      evidenceLabel="Foto nota (opsional, satu untuk semua baris)"
    />
  );
}

// A barang not yet in the master, added from Input Banyak Stock In (the same as Tambah Barang in Stok Barang).
function BarangBaru({ onBatal, onDibuat }: { onBatal: () => void; onDibuat: (kode: string, nama: string) => Promise<void> }) {
  const [f, setF] = useState({ nama: "", satuan: "", harga_beli: "", harga_jual: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const simpan = async () => {
    setError("");
    const beli = parseNum(f.harga_beli);
    const jual = f.harga_jual.trim() ? parseNum(f.harga_jual) : beli;
    if (!f.nama.trim()) return setError("Isi nama barang");
    if (!f.satuan.trim()) return setError("Isi satuan (mis. PCS, BKS, SLOP)");
    if (!(beli >= 0) || !(jual >= 0)) return setError("Harga tidak valid");
    setBusy(true);
    try {
      const r = await api.kopSaveBarang(null, { nama: f.nama.trim(), satuan: f.satuan.trim(), harga_beli: beli, harga_jual: jual, stok_min: 0, aktif: true, lacak_stok: true });
      await onDibuat(r.kode ?? "", f.nama.trim());
    } catch (e) {
      setError(errorText(e, "Barang gagal ditambahkan"));
    } finally {
      setBusy(false);
    }
  };
  const cls = "block text-sm rounded-md border border-[var(--border)] px-2.5 py-1.5 bg-white";
  return (
    <div className="w-full rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] p-3 flex flex-wrap items-end gap-2">
      <p className="w-full text-xs font-semibold text-[var(--text-primary)]">Tambah barang baru ke Stok Barang</p>
      <HeaderField label="Nama barang">
        <input autoFocus value={f.nama} onChange={set("nama")} maxLength={200} placeholder="mis. Rokok Click Purple" className={`${cls} w-56`} />
      </HeaderField>
      <HeaderField label="Satuan">
        <input value={f.satuan} onChange={set("satuan")} maxLength={20} placeholder="BKS" className={`${cls} w-24`} />
      </HeaderField>
      <HeaderField label="Harga beli (Rp)">
        <input value={f.harga_beli} onChange={set("harga_beli")} inputMode="decimal" className={`${cls} w-32 text-right`} />
      </HeaderField>
      <HeaderField label="Harga jual (Rp)">
        <input value={f.harga_jual} onChange={set("harga_jual")} inputMode="decimal" placeholder="= harga beli" className={`${cls} w-32 text-right`} />
      </HeaderField>
      <button type="button" onClick={simpan} disabled={busy} className="inline-flex items-center gap-1 text-sm px-3 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50">
        <Plus size={14} /> {busy ? "Menyimpan..." : "Tambahkan"}
      </button>
      <button type="button" onClick={onBatal} disabled={busy} className="text-sm px-3 py-1.5 rounded-md border border-[var(--border)] bg-white">
        Batal
      </button>
      {error && <p className="w-full text-xs text-[var(--accent-red)]">{error}</p>}
    </div>
  );
}

// Draft Stock In: the Input Banyak kept half-way, opened again (Lanjutkan) or thrown away.
export function KopDraftList({ onBuka, onClose, onChanged }: { onBuka: (d: KopDraft) => void; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<KopDraftRingkas[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const muat = () =>
    api
      .kopDrafts("BELI")
      .then(setRows)
      .catch((e) => (setRows([]), setError(errorText(e, "Draft gagal dimuat"))));
  useEffect(() => {
    muat();
  }, []);
  const waktu = (iso: string) => new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const buka = async (id: number) => {
    setBusy(id);
    setError("");
    try {
      onBuka(await api.kopDraft(id));
    } catch (e) {
      setError(errorText(e, "Draft gagal dibuka"));
      muat();
    } finally {
      setBusy(null);
    }
  };
  const hapus = async (d: KopDraftRingkas) => {
    if (!window.confirm(`Hapus draft ${d.judul || `#${d.id}`} (${d.n_baris} baris)? Isinya tidak bisa dikembalikan.`)) return;
    setBusy(d.id);
    setError("");
    try {
      await api.kopDraftDelete(d.id);
      muat();
      onChanged();
    } catch (e) {
      setError(errorText(e, "Draft gagal dihapus"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg w-full max-w-3xl shadow-xl max-h-[calc(100vh-1rem)] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--border)]">
          <div>
            <h3 className="font-semibold text-sm text-[var(--text-primary)]">Draft Stock In</h3>
            <p className="text-xs text-[var(--text-secondary)]">Input Banyak Stock In yang belum selesai; stok baru berubah setelah draft disimpan sebagai transaksi</p>
          </div>
          <button onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 overflow-auto">
          {error && <p className="text-xs text-[var(--accent-red)] mb-2">{error}</p>}
          {rows === null ? (
            <p className="text-sm text-[var(--text-muted)] py-6 text-center">Memuat...</p>
          ) : !rows.length ? (
            <p className="text-sm text-[var(--text-muted)] py-6 text-center">Belum ada draft. Di Input Banyak Stock In, klik &quot;Simpan sebagai draft&quot;.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--text-secondary)] border-b border-[var(--border)]">
                  <th className="py-1.5 pr-2">Draft</th>
                  <th className="py-1.5 pr-2">Tgl stock in</th>
                  <th className="py-1.5 pr-2 text-right">Baris</th>
                  <th className="py-1.5 pr-2">Terakhir diubah</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2 pr-2 font-medium text-[var(--text-primary)]">{d.judul || <span className="italic text-[var(--text-muted)]">tanpa nama (#{d.id})</span>}</td>
                    <td className="py-2 pr-2 whitespace-nowrap">{d.tanggal ? d.tanggal.split("-").reverse().join("/") : "-"}</td>
                    <td className="py-2 pr-2 text-right">{d.n_baris}</td>
                    <td className="py-2 pr-2 text-xs text-[var(--text-secondary)]">
                      {waktu(d.updated_at)} · {d.diubah_oleh || d.dibuat_oleh}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <button onClick={() => buka(d.id)} disabled={busy === d.id} className="text-xs px-2.5 py-1 rounded bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-50 mr-1.5">
                        Lanjutkan
                      </button>
                      <button onClick={() => hapus(d)} disabled={busy === d.id} title="Hapus draft" className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent-red)] hover:bg-[var(--bg-subtle)] align-middle">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
