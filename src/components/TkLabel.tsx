// The value written at a point of a Tenaga Kerja line chart, so a printout can be read without hovering. A short series
// (months, weeks: up to `batas` points, 16 by default, or `rows` null) gets every point labelled; a long one (days) only its highest and
// its last point, so the numbers don't pile up. Dark ink with a white halo, above the point.
export function labelNilai(rows: object[] | null, key: string, dec = 0, batas = 16) {
  const vals = rows ? rows.map((r) => (r as Record<string, unknown>)[key]) : [];
  const semua = !rows || rows.length <= batas;
  let iMax = -1;
  let iAkhir = -1;
  vals.forEach((v, i) => {
    if (v === null || v === undefined) return;
    iAkhir = i;
    if (Number(v) > 0 && (iMax < 0 || Number(v) > Number(vals[iMax]))) iMax = i;
  });
  return (p: { x?: number | string; y?: number | string; value?: unknown; index?: number }) => {
    const { x, y, value, index } = p;
    if (value === null || value === undefined || x === undefined || y === undefined || Number(value) === 0) return <g />;
    if (!semua && index !== iMax && index !== iAkhir) return <g />;
    return (
      <text
        x={Number(x)}
        y={Number(y) - 8}
        textAnchor="middle"
        fontSize={10}
        fontWeight={700}
        fill="#1f2937"
        stroke="#ffffff"
        strokeWidth={3}
        paintOrder="stroke"
      >
        {Number(value).toLocaleString("id-ID", { maximumFractionDigits: dec })}
      </text>
    );
  };
}
