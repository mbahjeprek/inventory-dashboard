// The value written at the points of a Tenaga Kerja line chart, so a printout can be read without hovering - as many as
// fit: each value is tried above its point, then below it, and left out when both would overlap a value already written
// (its number stays in the tooltip and the tables). Dark ink with a white halo.
//
// `rows` must be the very array the chart draws (data={rows}): the values written so far are kept per chart under it,
// in the order the lines and their points are drawn (first line first, left to right). A value only gives way to the
// ones before it, so every redraw (a hover) comes out the same.
//
// Which points get a value (mode "auto"): a short series all of them (one line: up to 16 points; several lines: up to 6,
// i.e. months); a long one with one line only its markers - the highest, the lowest and the last; several lines only the
// last value of each line. "semua": every point that fits (the big chart in the pop-up). A value low on the chart is
// never put below its point, where it would run into the dates.
export type ModeLabel = "auto" | "semua";
type Kotak = { x1: number; x2: number; y1: number; y2: number };
type Catatan = { urut: Map<string, number>; kotak: Map<number, Kotak | null> };
const CATATAN = new WeakMap<object, Catatan>();

const tabrak = (a: Kotak, b: Kotak) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

export function labelNilai(rows: object[], key: string, dec = 0, mode: ModeLabel = "auto", banyakGaris = false) {
  const vals = rows.map((r) => (r as Record<string, unknown>)[key]);
  const ada = vals.map((v, i) => [Number(v), i] as const).filter(([v], i) => vals[i] !== null && vals[i] !== undefined && v > 0);
  const maks = ada.reduce((m, [v]) => Math.max(m, v), 0);
  let pilih: Set<number> | null = null; // null: every point
  if (mode === "auto") {
    const pendek = banyakGaris ? rows.length <= 6 : rows.length <= 16;
    if (!pendek && ada.length) {
      const akhir = ada[ada.length - 1][1];
      if (banyakGaris) pilih = new Set([akhir]);
      else {
        const tinggi = ada.reduce((m, x) => (x[0] > m[0] ? x : m))[1];
        const rendah = ada.reduce((m, x) => (x[0] < m[0] ? x : m))[1];
        pilih = new Set([tinggi, rendah, akhir]);
      }
    }
  }
  let c = CATATAN.get(rows);
  if (!c) {
    c = { urut: new Map(), kotak: new Map() };
    CATATAN.set(rows, c);
  }
  if (!c.urut.has(key)) c.urut.set(key, c.urut.size);
  const cat = c;
  const garis = cat.urut.get(key)!;
  return (p: { x?: number | string; y?: number | string; value?: unknown; index?: number }) => {
    const { x, y, value, index = 0 } = p;
    const id = garis * 100_000 + index;
    if (value === null || value === undefined || x === undefined || y === undefined || Number(value) === 0 || (pilih && !pilih.has(index))) {
      cat.kotak.set(id, null);
      return <g />;
    }
    const teks = Number(value).toLocaleString("id-ID", { maximumFractionDigits: dec });
    const cx = Number(x);
    const cy = Number(y);
    const lebar = teks.length * 6 + 4;
    const rendahSekali = maks > 0 && Number(value) / maks < 0.3;
    for (const dasar of rendahSekali ? [cy - 8] : [cy - 8, cy + 17]) {
      const k = { x1: cx - lebar / 2, x2: cx + lebar / 2, y1: dasar - 10, y2: dasar + 2 };
      if (k.y1 < 0) continue;
      let bebas = true;
      for (const [lain, b] of cat.kotak)
        if (lain < id && b && tabrak(b, k)) {
          bebas = false;
          break;
        }
      if (bebas) {
        cat.kotak.set(id, k);
        return (
          <text x={cx} y={dasar} textAnchor="middle" fontSize={10} fontWeight={700} fill="#1f2937" stroke="#ffffff" strokeWidth={3} paintOrder="stroke">
            {teks}
          </text>
        );
      }
    }
    cat.kotak.set(id, null);
    return <g />;
  };
}
