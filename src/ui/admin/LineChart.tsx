"use client";

// One series by day. The crosshair finds the day; arrow keys do the same.
import { useState } from "react";

const W = 640, H = 200, L = 52, R = 12, T = 12, B = 24;
/** A round number at or above x, so the axis reads 0, half, full. */
const ceiling = (x: number) => {
  const p = 10 ** Math.floor(Math.log10(x || 1));
  return [1, 2, 4, 5, 10].map((m) => m * p).find((m) => m >= x)!;
};

export function LineChart({ title, points, format }: { title: string; points: { day: string; value: number }[]; format: (v: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const n = points.length, top = ceiling(Math.max(...points.map((p) => p.value), format(0.5) === format(0) ? 2 : 0));
  const x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (W - L - R) : (W - L - R) / 2), y = (v: number) => T + (1 - v / top) * (H - T - B);
  const i = at == null ? null : Math.min(at, n - 1), p = i == null ? null : points[i];
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    setAt(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(n - 1, (i ?? n - 1) + (i == null ? 0 : d))));
  };
  return (
    <figure className="relative min-w-0">
      <figcaption className="mb-1 text-sm font-semibold">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`${title}, ${n} days`} tabIndex={0} onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#e6e6e6" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#666">
              {format(v)}
            </text>
          </g>
        ))}
        {[...new Set([0, n - 1])].map((k) => (
          <text key={k} x={x(k)} y={H - 6} textAnchor={n === 1 ? "middle" : k ? "end" : "start"} fontSize="12" fill="#666">
            {points[k]?.day}
          </text>
        ))}
        <path d={points.map((q, k) => `${k ? "L" : "M"}${x(k).toFixed(1)} ${y(q.value).toFixed(1)}`).join("")} fill="none" stroke="#257de0" strokeWidth="2" strokeLinejoin="round" />
        {p && <line x1={x(i!)} x2={x(i!)} y1={T} y2={H - B} stroke="#999" />}
        {(p || n === 1) && <circle cx={x(i ?? 0)} cy={y((p ?? points[0]).value)} r="4" fill="#257de0" stroke="#fff" strokeWidth="2" />}
      </svg>
      {p && (
        <div role="status" className="pointer-events-none absolute top-0 rounded border border-[#ccc] bg-white px-2 py-1 text-xs shadow-sm" style={{ [i! > n / 2 ? "left" : "right"]: 8 }}>
          <b>{format(p.value)}</b> <span className="text-[#666]">{p.day}</span>
        </div>
      )}
    </figure>
  );
}
