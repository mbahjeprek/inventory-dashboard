import { useEffect, useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { ScanFotoModal, type ScanPick } from "./ScanFotoModal";
import { api, GUDANG_TUJUAN, type PickerItem, type StockScope } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { PEMASOK, tujuanColumn } from "../lib/kirim";
import { BatchGrid, HeaderField, fmtNum, headerInputCls, isBlankIn, localToday, parseNum, runningStock, type Cells, type GridCol } from "./BatchGrid";

// Input Banyak for Gudang (Nilam without a scope, KNS / WJA / Zamrud / Firus with one) and Klinik:
// one row per barang / obat, the stock of each running down its rows (see BatchGrid). The same rules
// as the Transaksi form: Stok Keluar never above the stock, Nilam and Klinik count whole units, a
// Nilam Stok Keluar to another estate becomes that gudang's Stok Masuk, Klinik Stok Masuk goes to the
// batch of its expiry date and Stok Keluar / Buang takes the batches that expire first. These
// movements are timestamped when saved.
const NILAM_TUJUAN = ["NILAM", "FIRUS", "ZAMRUD", "KNS", "WJA"];
const PAGE = 500;

// Every barang / obat of the scope with its stock, for the row's picker.
async function allItems(scope?: StockScope): Promise<PickerItem[]> {
  const out: PickerItem[] = [];
  for (let page = 1; ; page++) {
    const params = { page, pageSize: PAGE };
    const res =
      scope?.kind === "klinik"
        ? await api.klinikPickItems({ ...params, klinik: scope.name })
        : scope?.kind === "gudang"
          ? await api.gudangPickItems({ ...params, gudang: scope.name })
          : await api.items(params);
    out.push(...res.data);
    if (res.data.length < PAGE || out.length >= res.total) return out;
  }
}

export function StockBatchModal({ scope, onClose, onSuccess }: { scope?: StockScope; onClose: () => void; onSuccess: (count: number) => void }) {
  const { user } = useAuth();
  const klinik = scope?.kind === "klinik";
  const nilam = !scope;
  const estate = scope?.name ?? "NILAM";
  const whole = klinik || nilam;
  const [items, setItems] = useState<PickerItem[]>([]);
  const [loading, setLoading] = useState(true);
  // One day for every row: today, or the day they happened when entered later.
  const [tanggal, setTanggal] = useState(localToday());
  // Isi dari foto (gudang only, when the server has it on): the rows read off a photo are added under the ones typed
  // so far - the table is mounted again from those rows (BatchGrid takes initialRows when it mounts).
  const [scanOn, setScanOn] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [grid, setGrid] = useState<{ key: number; rows?: Cells[] }>({ key: 0 });
  const filledNow = useRef<Cells[]>([]);
  useEffect(() => {
    if (scope?.kind === "klinik") return;
    api.scanBarangStatus().then((r) => setScanOn(r.enabled)).catch(() => setScanOn(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    allItems(scope)
      .then(setItems)
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byKode = useMemo(() => new Map(items.map((i) => [i.kode.toUpperCase(), i])), [items]);
  // The full name typed instead of picking from the list counts too ("Ibuprofen 400 mg"), when only
  // one barang / obat has that name.
  const byNama = useMemo(() => {
    const m = new Map<string, PickerItem | null>();
    for (const i of items) {
      const k = i.nama.trim().replace(/\s+/g, " ").toUpperCase();
      m.set(k, m.has(k) ? null : i);
    }
    return m;
  }, [items]);
  const itemOf = (c: Cells) => {
    const v = (c.barang ?? "").trim().replace(/\s+/g, " ").toUpperCase();
    return byKode.get(v) ?? byNama.get(v) ?? undefined;
  };
  const masuk = (c: Cells) => c.tipe === "IN";
  const buang = (c: Cells) => c.tipe === "BUANG";
  // Klinik Nilam's Stock Out with a Tujuan: sent into that clinic's stock (a Transfer, batches FEFO).
  const supplier = klinik && estate === PEMASOK;
  const kirim = (c: Cells) => supplier && c.tipe === "OUT" && !!c.ke;
  const tujuanOptions = nilam ? NILAM_TUJUAN : (GUDANG_TUJUAN[estate] ?? [estate]);
  const unit = (c: Cells) => itemOf(c)?.satuan ?? "";

  const columns: GridCol[] = [
    {
      key: "tipe",
      label: "Tipe",
      width: klinik ? 125 : 105,
      type: "select",
      options: [
        { value: "OUT", label: "Stock Out" },
        { value: "IN", label: "Stock In" },
      ],
      tone: (c) => (masuk(c) ? "text-[var(--accent-green)]" : buang(c) ? "text-[var(--accent-amber)]" : "text-[var(--accent-red)]"),
    },
    ...(supplier ? [tujuanColumn(estate, (c) => c.tipe === "OUT")] : []),
    {
      key: "barang",
      label: klinik ? "Kode Obat / Alat" : "Kode Barang",
      width: 150,
      options: items.map((i) => ({ value: i.kode, label: `${i.nama} · stok ${fmtNum(i.stock_tersedia)} ${i.satuan ?? ""}`, stok: Number(i.stock_tersedia) })),
      placeholder: loading ? "memuat daftar..." : "ketik kode / nama",
      hint: (c) => {
        const i = itemOf(c);
        return i ? `${i.nama} · stok ${fmtNum(i.stock_tersedia)} ${i.satuan ?? ""}` : (c.barang ?? "").trim() && !loading ? "tidak ada di daftar" : undefined;
      },
    },
    { key: "jumlah", label: "Jumlah", width: 85, type: "number", align: "right", hint: (c) => unit(c) || undefined },
    ...(klinik
      ? [{ key: "exp", label: "Tgl Expired", width: 140, type: "date" as const, off: (c: Cells) => !masuk(c) && "otomatis (FEFO)" }]
      : [
          {
            key: "tujuan",
            label: "Tujuan",
            width: 115,
            type: "select" as const,
            carry: true,
            options: [{ value: "", label: "-- Pilih --" }, ...tujuanOptions.map((t) => ({ value: t }))],
            off: (c: Cells) => masuk(c) && "-",
            hint: (c: Cells) => (nilam && !masuk(c) && c.tujuan && c.tujuan !== "NILAM" ? `→ Stock In Gudang ${c.tujuan}` : undefined),
          },
        ]),
    {
      key: "penerima",
      label: klinik ? "Pasien / Penerima" : "Penerima / Diterima oleh",
      width: 170,
      carry: !klinik,
      suggest: (q) => api.karyawanPick(estate, q).then((l) => l.map((k) => k.nama)),
      placeholder: (c) => (masuk(c) ? "diterima oleh" : "nama penerima"),
      off: (c) => (klinik && masuk(c) ? (user?.nama ?? "") : klinik && (buang(c) || kirim(c)) && "-"),
    },
    { key: "note", label: "Catatan", width: 220, placeholder: (c) => (masuk(c) ? "cth. Penerimaan dari supplier" : "cth. Untuk perbaikan ...") },
  ];
  const blank = isBlankIn(columns);
  const blankRow: Cells = { tipe: "OUT", ke: "", barang: "", jumlah: "", exp: "", tujuan: nilam ? "" : tujuanOptions.length === 1 ? tujuanOptions[0] : "", penerima: "", note: "" };

  const run = (rows: Cells[]) =>
    runningStock(rows, {
      start: (k) => byKode.get(k)?.stock_tersedia ?? 0,
      keyOf: (c) => itemOf(c)?.kode.toUpperCase() ?? "",
      delta: (c) => (parseNum(c.jumlah) > 0 ? (masuk(c) ? 1 : -1) * parseNum(c.jumlah) : 0),
      blank,
    });

  const problem = (c: Cells, i: number, rows: Cells[]) => {
    const n = parseNum(c.jumlah);
    const keluar = !masuk(c);
    const missing = [
      !itemOf(c) && (klinik ? "Obat (pilih dari daftar)" : "Barang (pilih dari daftar)"),
      !(n > 0) && "Jumlah",
      !klinik && keluar && !c.tujuan && "Tujuan",
      !(klinik && (masuk(c) || buang(c) || kirim(c))) && !c.penerima.trim() && (klinik ? "Pasien / Penerima" : masuk(c) ? "Diterima oleh" : "Penerima"),
      !c.note.trim() && "Catatan",
    ].filter(Boolean);
    if (missing.length) return `Wajib diisi: ${missing.join(", ")}`;
    if (whole && !Number.isInteger(n)) return "Jumlah harus bilangan bulat";
    const s = run(rows)[i];
    if (keluar && s && s.after < 0) return `Stok tidak cukup (tinggal ${fmtNum(s.before)} ${unit(c)})`;
    return "";
  };

  const submit = async (rows: Cells[], evidenceId: string) => {
    const base = (c: Cells) => ({ qty: parseNum(c.jumlah), note: c.note.trim(), evidence_id: c.__ev || undefined });
    if (klinik) {
      const res = await api.createKlinikBatch({
        tanggal_iso: tanggal,
        evidence_id: evidenceId,
        klinik: estate,
        rows: rows.map((c) => ({
          ...base(c),
          obat_kode: itemOf(c)!.kode,
          type: masuk(c) ? "IN" : "OUT",
          expired_date: masuk(c) ? c.exp : "",
          buang: buang(c),
          penerima: masuk(c) ? (user?.nama ?? "") : buang(c) || kirim(c) ? "" : c.penerima.trim(),
          ke: kirim(c) ? c.ke : "",
        })),
      });
      return res.count;
    }
    const gudangRows = rows.map((c) => ({
      ...base(c),
      item_kode: itemOf(c)!.kode,
      type: (masuk(c) ? "IN" : "OUT") as "IN" | "OUT",
      tujuan: masuk(c) ? "" : c.tujuan,
      penerima: c.penerima.trim(),
    }));
    const res = nilam
      ? await api.createNilamBatch({ tanggal_iso: tanggal, evidence_id: evidenceId, rows: gudangRows })
      : await api.createGudangBatch({ tanggal_iso: tanggal, evidence_id: evidenceId, gudang: estate, rows: gudangRows });
    return res.count;
  };

  const dariFoto = (picks: ScanPick[]) => {
    const baru = picks.map((p) => ({ ...blankRow, tipe: "IN", tujuan: "", barang: p.kode, jumlah: String(p.qty).replace(".", ","), note: `Dari foto: ${p.teks}` }));
    setGrid((g) => ({ key: g.key + 1, rows: [...filledNow.current, ...baru] }));
    setScanning(false);
  };

  return (
    <>
    {scanning && <ScanFotoModal gudang={estate} onClose={() => setScanning(false)} onApply={dariFoto} />}
    <BatchGrid
      key={grid.key}
      initialRows={grid.rows}
      perRowEvidence
      title={klinik ? `Input Banyak Klinik - ${estate}` : `Input Banyak Gudang - ${estate}`}
      subtitle={klinik ? "Stock In / Stock Out obat & alat medis sekaligus" : "Stock In / Stock Out barang sekaligus"}
      draftKey={`batch:${scope?.kind ?? "nilam"}:${estate}`}
      extra={{ tanggal }}
      onRestoreExtra={(x) => {
        const t = (x as { tanggal?: string } | null)?.tanggal;
        if (t && t <= localToday()) setTanggal(t);
      }}
      header={
        <>
          <HeaderField label="Tanggal">
            <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={headerInputCls} />
          </HeaderField>
          {scanOn && !loading && (
            <button
              type="button"
              onClick={() => setScanning(true)}
              title="Foto daftar barang (catatan / nota), barisnya dicocokkan ke master dan ditambahkan sebagai Stock In"
              className="self-end inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-md border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[#f4f6f9]"
            >
              <Camera size={14} /> Isi dari foto
            </button>
          )}
        </>
      }
      columns={columns}
      blankRow={blankRow}
      problem={problem}
      saldo={(rows) => run(rows).map((s) => s && { text: fmtNum(s.after), bad: s.after < 0 })}
      saldoLabel="Sisa Stok"
      summary={(rows) => {
        filledNow.current = rows;
        const out = rows.filter((c) => !masuk(c)).length;
        return (
          <>
            <b className="text-[var(--accent-red)]">{out}</b> stock out · <b className="text-[var(--accent-green)]">{rows.length - out}</b> stock in
          </>
        );
      }}
      submit={submit}
      onClose={onClose}
      onSuccess={onSuccess}
    />
    </>
  );
}
