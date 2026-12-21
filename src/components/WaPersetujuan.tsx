import { useState, type ReactNode } from "react";
import { Check, MessageCircle } from "lucide-react";
import { errorText } from "../lib/api";
import { localToday } from "../lib/opname";
import { EvidenceInput, EvidenceLink, useEvidenceEnabled } from "./EvidenceInput";

// Persetujuan lewat WhatsApp of a Permintaan Obat / Permintaan Barang Klinik: the pembuat sends the letter's list to
// the next signer (the manager) in WhatsApp (who to send it to is picked in WhatsApp), and when the answer comes
// records it with the capture of the reply - the box is then marked "Disetujui via WhatsApp" with who answered and
// when. A TIDAK sends the letter back as a draft with the reason.

export type WaTtd = { nama: string; at: string; cara?: "WA"; tanggal?: string; fotos?: string[]; catat_oleh?: string };
export type WaJawaban = { aksi: "SETUJU" | "TOLAK"; nama: string; jabatan: string; tanggal: string; alasan: string; evidence_id: string };

const tglId = (iso: string) => iso.split("-").reverse().join("/");
const waUrl = (teks: string) => `https://wa.me/?text=${encodeURIComponent(teks)}`;

// The line under a box approved over WhatsApp: the reply's date, its capture and who recorded it.
export function WaKotak({ a }: { a: WaTtd }) {
  return (
    <>
      <p className="text-[11px] mt-0.5 text-[var(--accent-green)]">Disetujui via WhatsApp {a.tanggal ? tglId(a.tanggal) : ""}</p>
      <p className="text-[11px] mt-0.5 flex flex-wrap gap-x-2">
        {(a.fotos ?? []).map((f) => (
          <EvidenceLink key={f} id={f} label="capture WA" />
        ))}
        {a.catat_oleh && <span className="text-[var(--text-muted)]">dicatat {a.catat_oleh}</span>}
      </p>
    </>
  );
}

// "Kirim WA" (the letter as a message) and "Catat jawaban WA", shown to the pembuat while the letter waits.
export function WaTombol({ teks, untuk, onCatat }: { teks: string; untuk: string; onCatat: () => void }) {
  return (
    <>
      <a
        href={waUrl(teks)}
        target="_blank"
        rel="noreferrer"
        title={`Kirim daftar ini ke ${untuk} lewat WhatsApp; beliau cukup membalas SETUJU, atau menyebut item yang dikurangi / ditolak`}
        className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[#25d366] text-[#128c7e] bg-white hover:bg-[#e9fbf0]"
      >
        <MessageCircle size={15} /> Minta approval via WA
      </a>
      <button onClick={onCatat} title="Catat jawaban WhatsApp (SETUJU / TIDAK) dengan capture balasannya" className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)]">
        <Check size={15} /> Catat jawaban WA
      </button>
    </>
  );
}

// Recording the answer: SETUJU / TIDAK, who answered (the name in the box by default), the reply's date, its capture
// (required) and, for TIDAK, the reason; `children` holds the item decisions of a SETUJU (Permintaan Obat).
export function CatatJawabanWa({
  kotak,
  namaAwal,
  jabatanAwal,
  bolehTolak = true,
  cekSetuju,
  onSimpan,
  onClose,
  children,
}: {
  kotak: string;
  namaAwal: string;
  // undefined: no jabatan field (Permintaan Barang).
  jabatanAwal?: string;
  bolehTolak?: boolean;
  // An error of the item decisions, or null.
  cekSetuju?: () => string | null;
  onSimpan: (j: WaJawaban) => Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const fotoAktif = useEvidenceEnabled();
  const [aksi, setAksi] = useState<"SETUJU" | "TOLAK">("SETUJU");
  const [nama, setNama] = useState(namaAwal);
  const [jabatan, setJabatan] = useState(jabatanAwal ?? "");
  const [tanggal, setTanggal] = useState(localToday());
  const [alasan, setAlasan] = useState("");
  const [ev, setEv] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputCls = "w-full text-sm rounded-md border border-[var(--border)] px-3 py-2 bg-white";
  const labelCls = "text-xs text-[var(--text-secondary)] mb-1 block";
  const simpan = async () => {
    setError("");
    if (nama.trim().length < 2) return setError("Isi nama yang menjawab di WhatsApp");
    if (!tanggal || tanggal > localToday()) return setError("Tanggal balasan tidak valid");
    if (aksi === "TOLAK" && alasan.trim().length < 3) return setError("Tulis alasan penolakan dari balasan WhatsApp");
    if (aksi === "SETUJU") {
      const e = cekSetuju?.();
      if (e) return setError(e);
    }
    if (!ev) return setError("Lampirkan capture balasan WhatsApp-nya");
    if (!window.confirm(aksi === "SETUJU" ? `Catat kotak ${kotak} disetujui ${nama.trim()} lewat WhatsApp?` : `Catat penolakan ${nama.trim()}? Permintaan kembali ke draft.`)) return;
    setBusy(true);
    try {
      await onSimpan({ aksi, nama: nama.trim(), jabatan: jabatan.trim(), tanggal, alasan: alasan.trim(), evidence_id: ev });
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-md border border-[#25d366] bg-[#f3fdf6] p-3 space-y-3">
      <div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">Catat jawaban WhatsApp · {kotak}</p>
        <p className="text-xs text-[var(--text-secondary)]">Isi sesuai balasan di WhatsApp dan lampirkan capture-nya. Kotak {kotak} tercatat &quot;Disetujui via WhatsApp&quot;.</p>
      </div>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={aksi === "SETUJU"} onChange={() => setAksi("SETUJU")} /> Setuju
        </label>
        {bolehTolak && (
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={aksi === "TOLAK"} onChange={() => setAksi("TOLAK")} /> Tidak / ditolak semua
          </label>
        )}
      </div>
      <div className={`grid grid-cols-1 gap-3 ${jabatanAwal !== undefined ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <div>
          <label className={labelCls}>Yang menjawab</label>
          <input value={nama} onChange={(e) => setNama(e.target.value)} maxLength={100} className={inputCls} />
        </div>
        {jabatanAwal !== undefined && (
          <div>
            <label className={labelCls}>Jabatan</label>
            <input value={jabatan} onChange={(e) => setJabatan(e.target.value)} maxLength={100} className={inputCls} />
          </div>
        )}
        <div>
          <label className={labelCls}>Tanggal balasan</label>
          <input type="date" value={tanggal} max={localToday()} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
        </div>
      </div>
      {aksi === "TOLAK" ? (
        <div>
          <label className={labelCls}>Alasan penolakan (dari balasan WA)</label>
          <input value={alasan} onChange={(e) => setAlasan(e.target.value)} maxLength={500} className={inputCls} />
        </div>
      ) : (
        children
      )}
      {!fotoAktif ? <p className="text-xs text-[var(--accent-red)]">Penyimpanan foto belum aktif, capture belum bisa diupload.</p> : <EvidenceInput value={ev} onChange={setEv} label="Capture balasan WhatsApp (wajib)" />}
      <div className="flex flex-wrap items-center gap-2">
        {error && <span className="text-sm text-[var(--accent-red)]">{error}</span>}
        <span className="ml-auto" />
        <button onClick={onClose} disabled={busy} className="inline-flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-[var(--border)] bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)] disabled:opacity-50">
          Batal
        </button>
        <button
          onClick={simpan}
          disabled={busy || !fotoAktif}
          className={`inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-md text-white hover:opacity-90 disabled:opacity-50 ${aksi === "TOLAK" ? "bg-[var(--accent-red)]" : "bg-[var(--primary)]"}`}
        >
          <Check size={15} /> {busy ? "Menyimpan..." : aksi === "TOLAK" ? "Simpan penolakan" : "Simpan persetujuan"}
        </button>
      </div>
    </div>
  );
}
