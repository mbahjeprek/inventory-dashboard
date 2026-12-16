import QRCode from "qrcode";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Prints rak / barang labels: per barang a QR (opens Master Barang searched on its kode) with kode, nama and satuan,
// 3 columns on A4. The print window is opened first (before the awaits) so the browser doesn't block it.
export async function cetakLabelQr(load: () => Promise<{ kode: string; nama: string; satuan?: string }[]>) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write("<p style='font-family:sans-serif'>Menyiapkan label…</p>");
  let items;
  try {
    items = await load();
  } catch {
    w.close();
    return;
  }
  const labels = await Promise.all(
    items.map(async (i) => {
      const url = `${location.origin}/master-barang?q=${encodeURIComponent(i.kode)}`;
      const img = await QRCode.toDataURL(url, { margin: 0, width: 220, errorCorrectionLevel: "M" });
      return `<div class="l"><img src="${img}"/><div class="t"><b>${esc(i.kode)}</b><span>${esc(i.nama)}</span>${i.satuan ? `<i>${esc(i.satuan)}</i>` : ""}</div></div>`;
    })
  );
  w.document.open();
  w.document.write(`<!DOCTYPE html><html><head><title>Label QR Barang</title><style>
@page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}
.g{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.l{display:flex;gap:2.5mm;align-items:center;border:1px dashed #999;padding:2.5mm;height:24mm;break-inside:avoid;overflow:hidden}
.l img{width:21mm;height:21mm;flex:none}.t{display:flex;flex-direction:column;gap:.6mm;min-width:0}
.t b{font-size:12pt}.t span{font-size:8pt;line-height:1.15;max-height:3.5em;overflow:hidden}.t i{font-size:7.5pt;color:#555;font-style:normal}
</style></head><body><div class="g">${labels.join("")}</div><script>window.onload=()=>setTimeout(()=>print(),200)<\/script></body></html>`);
  w.document.close();
}
