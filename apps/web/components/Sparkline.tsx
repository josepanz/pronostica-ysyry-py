export interface SparkPoint {
  date: string;
  value: number;
}

/** Mini gráfico SVG de una serie corta. La línea se corta donde faltan días (no se interpola). */
export function Sparkline({ points, label }: { points: SparkPoint[]; label: string }) {
  if (points.length < 2) return null;
  const W = 300;
  const H = 64;
  const PAD = 5;
  const day = 86_400_000;
  const t0 = Date.parse(`${points[0]?.date}T00:00:00Z`);
  const t1 = Date.parse(`${points[points.length - 1]?.date}T00:00:00Z`);
  const span = Math.max(day, t1 - t0);
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const range = hi - lo || 1;
  const x = (d: string) => PAD + ((Date.parse(`${d}T00:00:00Z`) - t0) / span) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - ((v - lo) / range) * (H - 2 * PAD);
  let line = '';
  let prev: number | null = null;
  for (const p of points) {
    const t = Date.parse(`${p.date}T00:00:00Z`);
    const cmd = prev !== null && t - prev <= day ? 'L' : 'M';
    line += `${cmd}${x(p.date).toFixed(1)} ${y(p.value).toFixed(1)}`;
    prev = t;
  }
  const last = points[points.length - 1];
  if (!last) return null;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <path className="spark-line" d={line} />
      <circle className="spark-dot" cx={x(last.date)} cy={y(last.value)} r="4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
