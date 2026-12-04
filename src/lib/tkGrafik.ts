// Shared by the Tenaga Kerja & Areal page and the Dashboard's master charts: number / date formats, the job groups
// and the chart colours (validated with the dataviz palette checks, light).
export const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export const bulanPendek = (p: string) => `${BULAN[Number(p.slice(5, 7)) - 1]} ${p.slice(2, 4)}`;
export const bulanLabel = (p: string) => `${BULAN_PANJANG[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
export const tglLabel = (s: string | null | undefined) => (s ? `${Number(s.slice(8, 10))} ${BULAN[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : "-");
export const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : Math.round(n).toLocaleString("id-ID"));
export const n2 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : n.toLocaleString("id-ID", { maximumFractionDigits: 2 }));
export const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "-");

// The work of a day grouped for the charts.
export const KELOMPOK = [
  { key: "Pruning", color: "#2a78d6", match: (p: string) => p === "PRUNING" },
  { key: "Perawatan / slashing", color: "#eb6834", match: (p: string) => /SLASH|PERAWATAN|SEMPROT|SPRAY|PUPUK|BRUSH|DONGKEL|PIRINGAN/.test(p) },
  { key: "Panen", color: "#1baf7a", match: (p: string) => p === "PANEN" },
  { key: "Mandor", color: "#eda100", match: (p: string) => p === "MANDOR" },
  { key: "Umum & lainnya", color: "#e87ba4", match: () => true },
];
export const kelompokOf = (p: string) => KELOMPOK.find((k) => k.match(p))!.key;

// Attendance blue / red / yellow / violet; pruning green, slashing blue.
export const C = { orang: "#2a78d6", rata: "#eb6834", hadir: "#2a78d6", mangkir: "#e34948", izin: "#eda100", sakit: "#6250d6", pruning: "#1baf7a", slashing: "#2a78d6" };
// One colour per estate, in TK_KEBUN order (Lubakan, Tagul, Malapiak, Tagang).
export const WARNA_KEBUN = ["#2a78d6", "#1baf7a", "#eb6834", "#6250d6"];
export const GRID = "#eef1f5";
export const TICK = { fontSize: 11, fill: "#6b7684" };
