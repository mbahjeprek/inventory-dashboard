import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, ClipboardPaste, Download, Image as ImageIcon, Loader2, RefreshCw, RotateCcw, RotateCw, Save, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import { api, errorText } from "../lib/api";

// Photos are shrunk in the browser before upload: longest side at most 1280 px, JPEG at 70% - about
// 100-250 KB, still sharp enough to read a nota or a label. A camera photo of 5-10 MB never leaves
// the phone at full size.
const MAX_SIDE = 1280;
const QUALITY = 0.7;
const MAX_ZOOM = 6;

export async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("File bukan gambar yang bisa dibaca"));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background instead of black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", QUALITY);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A form's photo turned a quarter clockwise before it is saved (a new upload replaces the old one).
async function rotateData(data: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Gambar tidak bisa diputar"));
    i.src = data;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvas.toDataURL("image/jpeg", QUALITY);
}

// Whether foto bukti is switched on (the server has photo storage). Asked once per page load; until
// the answer is in, the field is hidden and not required.
let status: Promise<boolean> | null = null;
export function useEvidenceEnabled() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    status ??= fetch("/api/evidence-status")
      .then((r) => r.json())
      .then((j) => !!j.enabled)
      .catch(() => false);
    let live = true;
    status.then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);
  return on;
}

// Link that opens the foto bukti of a transaction (the server redirects to the stored photo).
export const evidenceUrl = (id: string) => `/api/evidence/${id}`;

// A phone / tablet (touch screen): there the Kamera button opens the back camera straight away. A laptop
// ignores "capture" (it would only open the file dialog again), so it doesn't get the button.
export const pakaiKamera = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

// "Kamera": take the foto bukti with the phone's camera (the picture goes to `onFile` like an upload).
export function KameraButton({ onFile, disabled, className, size = 12, label = "Kamera" }: { onFile: (f: File | undefined) => void; disabled?: boolean; className: string; size?: number; label?: string }) {
  if (!pakaiKamera()) return null;
  return (
    <label className={`${className} ${disabled ? "opacity-50 pointer-events-none" : "cursor-pointer"}`} title="Ambil foto langsung dengan kamera HP" onClick={(e) => e.stopPropagation()}>
      <Camera size={size} /> {label}
      <input type="file" accept="image/*" capture="environment" className="hidden" disabled={disabled} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))} />
    </label>
  );
}

export function EvidenceLink({ id, label }: { id: string | null | undefined; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!id) return null;
  return (
    <>
      <button
        type="button"
        title="Lihat foto bukti"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex items-center gap-1 text-[var(--accent-blue)] hover:underline align-middle"
      >
        <ImageIcon size={14} />
        {label}
      </button>
      {open && <EvidenceViewer id={id} onClose={() => setOpen(false)} />}
    </>
  );
}

// Pop-up with the photo on the page itself (no new tab); Download saves the original file. With `src`
// (a form's photo not saved yet) it shows that picture, without Download. A photo taken sideways or
// upside down is turned with the rotate buttons; for a stored one "Simpan arah" keeps that for everyone.
// Zoom (to read a nota): + / - buttons, mouse wheel, pinch on a phone or a click on the photo; zoomed in,
// the picture is dragged around. The percentage button goes back to fit.
function EvidenceViewer({ id, src, onClose }: { id?: string; src?: string; onClose: () => void }) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [rotation, setRotation] = useState(0);
  const [saved, setSaved] = useState(0);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!id) return;
    api
      .evidenceMeta(id)
      .then((m) => (setRotation(m.rotation), setSaved(m.rotation)))
      .catch(() => {});
  }, [id]);
  const turn = (by: number) => (setRotation((r) => (((r + by) % 360) + 360) % 360), setNote(""));
  const saveRotation = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await api.saveEvidenceRotation(id, rotation);
      setSaved(rotation);
      setNote("Arah foto tersimpan");
    } catch (e) {
      setNote(errorText(e, "Arah foto gagal disimpan"));
    } finally {
      setSaving(false);
    }
  };
  // Turned a quarter, the picture's width is limited by the screen's height and the other way round.
  const sideways = rotation % 180 !== 0;
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef({ zoom: 1, offset: { x: 0, y: 0 } });
  view.current = { zoom, offset };
  // Zoom to `next`, keeping the point (px, py) on the screen where it is (the picture's centre when not given).
  const zoomTo = (next: number, px?: number, py?: number) => {
    const { zoom: z, offset: o } = view.current;
    const n = Math.min(MAX_ZOOM, Math.max(1, next));
    if (n === 1) return (setZoom(1), setOffset({ x: 0, y: 0 }));
    const r = img.current?.getBoundingClientRect();
    if (!r || px === undefined || py === undefined) return (setZoom(n), setOffset({ x: (o.x * n) / z, y: (o.y * n) / z }));
    const k = 1 - n / z;
    setZoom(n);
    setOffset({ x: o.x + k * (px - (r.left + r.width / 2)), y: o.y + k * (py - (r.top + r.height / 2)) });
  };
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  // Wheel listener added by hand: React's is passive, so it could not stop the page behind from scrolling.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current(view.current.zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  // Pointers down on the picture: one drags it, two pinch. `moved` keeps the click after a drag from closing the viewer.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const moved = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.current.zoom };
    }
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      moved.current = true;
      zoomTo((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else if (pointers.current.size === 1 && view.current.zoom > 1) {
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) moved.current = true;
      setOffset((o) => ({ x: o.x + dx, y: o.y + dy }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) setDragging(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/80 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between gap-2 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="text-sm font-medium">Foto Bukti</span>
        <div className="flex items-center gap-2">
          {note && <span className="text-xs text-white/80">{note}</span>}
          <button onClick={() => turn(-90)} title="Putar ke kiri" className="p-1.5 rounded-md bg-white/15 hover:bg-white/25">
            <RotateCcw size={18} />
          </button>
          <button onClick={() => turn(90)} title="Putar ke kanan" className="p-1.5 rounded-md bg-white/15 hover:bg-white/25">
            <RotateCw size={18} />
          </button>
          <button onClick={() => zoomTo(zoom / 1.5)} disabled={zoom <= 1} title="Perkecil" className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 disabled:opacity-40">
            <ZoomOut size={18} />
          </button>
          <button onClick={() => zoomTo(1)} title="Kembali ke ukuran pas layar" className="text-xs w-12 py-1.5 rounded-md bg-white/15 hover:bg-white/25 tabular-nums">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => zoomTo(zoom * 1.5)} disabled={zoom >= MAX_ZOOM} title="Perbesar (juga scroll mouse / cubit layar)" className="p-1.5 rounded-md bg-white/15 hover:bg-white/25 disabled:opacity-40">
            <ZoomIn size={18} />
          </button>
          {id && rotation !== saved && (
            <button
              onClick={saveRotation}
              disabled={saving}
              title="Simpan arah ini supaya foto selalu tampil begini"
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--accent-blue)] hover:opacity-90 disabled:opacity-50"
            >
              <Save size={16} /> {saving ? "Menyimpan..." : "Simpan arah"}
            </button>
          )}
          {id && (
            <a
              href={`${evidenceUrl(id)}?download=1`}
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-white/15 hover:bg-white/25"
            >
              <Download size={16} /> Download
            </a>
          )}
          <button onClick={onClose} title="Tutup (Esc)" className="p-1.5 rounded-md hover:bg-white/15">
            <X size={20} />
          </button>
        </div>
      </div>
      <div
        ref={stage}
        className="flex-1 min-h-0 flex items-center justify-center p-4 pt-0 overflow-hidden touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={(e) => {
          // The stage captures the pointer (for dragging), so a click on the photo lands here, not on the
          // <img>: it is told apart by position. On the photo it zooms in, outside it closes the viewer.
          e.stopPropagation();
          if (moved.current) return;
          const r = img.current?.getBoundingClientRect();
          const onPhoto = r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          if (!onPhoto) onClose();
          else if (zoom === 1) zoomTo(2.5, e.clientX, e.clientY);
        }}
      >
        {state === "loading" && <Loader2 size={28} className="animate-spin text-white/70 absolute" />}
        {state === "error" ? (
          <div className="text-sm text-white/80">Foto tidak bisa dimuat</div>
        ) : (
          <img
            ref={img}
            src={src || evidenceUrl(id!)}
            alt="Foto bukti"
            draggable={false}
            onLoad={() => setState("ok")}
            onError={() => setState("error")}
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in",
              maxWidth: sideways ? "calc(100vh - 6rem)" : "100%",
              maxHeight: sideways ? "calc(100vw - 2rem)" : "100%",
            }}
            className={`object-contain rounded shadow-2xl bg-white select-none ${dragging ? "" : "transition-transform"} ${state === "ok" ? "" : "invisible"}`}
          />
        )}
      </div>
    </div>,
    document.body
  );
}

// Required "Foto Bukti" field of a Stok Masuk / Keluar form: pick or take a photo, it is shrunk and
// uploaded at once, and `onChange` gets the evidence id (null while there is none). On a laptop the
// picture can also be pasted (Ctrl+V anywhere in the form, or the Tempel button) or dropped on it.
export function EvidenceInput({ value, onChange, label = "Foto Bukti" }: { value: string | null; onChange: (id: string | null) => void; label?: string }) {
  const enabled = useEvidenceEnabled();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState(false);

  useEffect(() => {
    if (!value) setPreview("");
  }, [value]);

  // Ctrl+V of an image while the form is open, wherever the cursor is (a pasted text still goes to
  // its field). Only one form with a Foto Bukti is open at a time.
  const pickRef = useRef<(f: File | undefined) => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      pickRef.current(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled]);

  // The photo came in sideways / upside down: turn it a quarter and upload that instead.
  const rotate = async () => {
    if (!preview) return;
    setError("");
    setBusy(true);
    onChange(null);
    try {
      const data = await rotateData(preview);
      setPreview(data);
      const { id } = await api.uploadEvidence(data);
      onChange(id);
    } catch (e) {
      setError(errorText(e, "Foto gagal diputar, coba lagi"));
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setBusy(true);
    onChange(null);
    try {
      const data = await shrink(file);
      setPreview(data);
      const { id } = await api.uploadEvidence(data);
      onChange(id);
    } catch (e) {
      setPreview("");
      setError(errorText(e, "Foto gagal diupload, coba lagi"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  pickRef.current = (f) => {
    if (!busy) pick(f);
  };

  // The Tempel button reads the clipboard itself (the browser may ask for permission first).
  const pasteButton = async () => {
    setError("");
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) {
          const blob = await item.getType(type);
          return pick(new File([blob], "tempel.png", { type }));
        }
      }
      setError("Clipboard tidak berisi gambar. Salin (copy) gambarnya dulu.");
    } catch {
      setError("Browser tidak mengizinkan membaca clipboard. Tekan Ctrl+V di form ini.");
    }
  };
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if ([...e.dataTransfer.items].some((i) => i.type.startsWith("image/"))) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      pickRef.current([...e.dataTransfer.files].find((f) => f.type.startsWith("image/")));
    },
  };

  if (!enabled) return null;
  return (
    <div>
      <label className="text-xs text-[var(--text-secondary)] mb-1 block">{label}</label>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {preview ? (
        <div {...dropProps} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border p-2 ${dragging ? "border-[var(--accent-blue)] bg-[var(--accent-blue-bg)]" : "border-[var(--border)]"}`}>
          <button type="button" onClick={() => setViewing(true)} title="Lihat foto" className="relative group shrink-0">
            <img src={preview} alt="Foto bukti" className="w-16 h-16 object-cover rounded" />
            <span className="absolute inset-0 rounded flex items-center justify-center bg-black/0 group-hover:bg-black/35 text-white opacity-0 group-hover:opacity-100">
              <ZoomIn size={18} />
            </span>
          </button>
          <div className="flex-1 min-w-[120px] text-xs">
            {busy ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                <Loader2 size={14} className="animate-spin" /> Mengupload...
              </span>
            ) : value ? (
              <>
                <div className="text-[var(--accent-green)] font-medium">Foto terupload</div>
                <button type="button" onClick={() => setViewing(true)} className="text-[var(--accent-blue)] hover:underline">
                  Lihat foto
                </button>
                <div className="hidden sm:block text-[11px] text-[var(--text-muted)]">Salah foto? Ctrl+V atau Tempel untuk ganti</div>
              </>
            ) : null}
          </div>
          <div className="flex gap-1.5 ml-auto">
            <button
              type="button"
              onClick={rotate}
              disabled={busy}
              title="Putar foto 90° ke kanan (kalau terbalik / miring)"
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RotateCw size={13} /> Putar
            </button>
            <button
              type="button"
              onClick={pasteButton}
              disabled={busy}
              title="Ganti dengan gambar dari clipboard (Ctrl+V)"
              className="hidden sm:inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <ClipboardPaste size={13} /> Tempel
            </button>
            <KameraButton
              onFile={pick}
              disabled={busy}
              size={13}
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              label="Foto ulang"
            />
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy}
              title="Ganti dengan foto / file lain"
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw size={13} /> Ganti
            </button>
            <button
              type="button"
              onClick={() => {
                setPreview("");
                setError("");
                onChange(null);
              }}
              disabled={busy}
              title="Hapus foto ini"
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-md border border-[var(--accent-red-border)] text-[var(--accent-red)] hover:bg-[var(--accent-red-bg)] disabled:opacity-50"
            >
              <Trash2 size={13} /> Hapus
            </button>
          </div>
        </div>
      ) : (
        <div {...dropProps} className="flex gap-2">
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className={`flex-1 flex flex-col items-center justify-center rounded-md border-2 border-dashed px-3 py-2.5 text-sm hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] disabled:opacity-50 ${
              dragging ? "border-[var(--accent-blue)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)]" : "border-[var(--border)] text-[var(--text-secondary)]"
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
              {busy ? "Memproses foto..." : dragging ? "Lepas gambar di sini" : "Ambil / pilih foto bukti"}
            </span>
            {!busy && !dragging && <span className="hidden sm:block text-[11px] text-[var(--text-muted)]">atau Ctrl+V untuk tempel · seret gambar ke sini</span>}
          </button>
          <KameraButton
            onFile={pick}
            disabled={busy}
            size={16}
            className="flex flex-col items-center justify-center gap-0.5 rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-4 text-xs font-medium text-[var(--accent-blue)]"
          />
          <button
            type="button"
            onClick={pasteButton}
            disabled={busy}
            title="Tempel gambar dari clipboard (Ctrl+V)"
            className="hidden sm:flex flex-col items-center justify-center gap-0.5 rounded-md border border-[var(--border)] px-3 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <ClipboardPaste size={16} /> Tempel
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-[var(--accent-red)] mt-1">{error}</p>}
      {viewing && preview && <EvidenceViewer src={preview} onClose={() => setViewing(false)} />}
    </div>
  );
}

// Edit forms: the row's current foto bukti (click to view) and a field to replace it. Leaving the
// field empty keeps the current photo; `onChange` gets the new photo's id.
export function EditEvidenceField({ current, value, onChange }: { current: string | null | undefined; value: string | null; onChange: (id: string | null) => void }) {
  const enabled = useEvidenceEnabled();
  if (!enabled) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>Foto bukti sekarang</span>
        {current ? <EvidenceLink id={current} label="Lihat foto" /> : <span className="text-[var(--text-muted)]">Belum ada foto</span>}
      </div>
      <EvidenceInput value={value} onChange={onChange} label={current ? "Ganti Foto Bukti (kosongkan jika tidak diganti)" : "Tambah Foto Bukti"} />
    </div>
  );
}

// "+ Bukti" on a transaction without a foto bukti in an estate opened for it (KNS: its earlier months
// are filled in afterwards): adds the photo only, the transaction itself stays as it is.
export function AttachEvidenceButton({ kind, id, onDone }: { kind: "bbm" | "oli" | "pupuk" | "gudang" | "klinik"; id: number; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [ev, setEv] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!ev) return setError("Pilih foto bukti dulu");
    setBusy(true);
    setError("");
    try {
      await api.attachEvidence(kind, id, ev);
      setOpen(false);
      setEv(null);
      onDone();
    } catch (e) {
      setError(errorText(e, "Gagal menyimpan foto bukti"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Tambahkan foto bukti untuk transaksi ini"
        className="text-xs font-medium px-1.5 py-0.5 rounded border border-[var(--border)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
      >
        + Bukti
      </button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4 text-left whitespace-normal" onClick={() => !busy && setOpen(false)}>
          <div className="bg-white rounded-lg w-full max-w-md shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-[var(--border)]">
              <h3 className="font-semibold text-sm text-[var(--text-primary)]">Tambah Foto Bukti</h3>
              <p className="text-xs text-[var(--text-secondary)]">Hanya menambahkan foto; isi transaksi tidak berubah.</p>
            </div>
            <div className="p-5 space-y-3">
              <EvidenceInput value={ev} onChange={setEv} />
              {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}
              <div className="flex gap-2 justify-end">
                <button onClick={() => setOpen(false)} disabled={busy} className="px-4 py-2 text-sm rounded-md border border-[var(--border)] text-[var(--text-secondary)]">
                  Batal
                </button>
                <button onClick={save} disabled={busy || !ev} className="px-4 py-2 text-sm rounded-md bg-[var(--primary)] text-white disabled:opacity-50">
                  {busy ? "Menyimpan..." : "Simpan Bukti"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
