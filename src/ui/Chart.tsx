"use client";

// The price chart, loaded apart from the game: the chart library is large, and the island does not need it to start.

import { Suspense, lazy } from "react";
import { TIMEFRAMES, type Good } from "@/engine/types";
import { uiStore, useUi } from "@/store/uiStore";

const load = () => import("./PriceChart");
/** Fetch the chart code in the background, so the first chart opens at once. */
export const preloadChart = () => void load().catch(() => {});

const Failed = () => <p className="p-3 text-sm">The chart could not load. Reload the page to try again.</p>;
const Candles = lazy(() => load().then((m) => ({ default: m.PriceChart }), () => ({ default: Failed })));

export function PriceChart(p: { good: Good; compact?: boolean }) {
  return (
    <Suspense fallback={<div className={`${p.compact ? "h-44" : "h-64 sm:h-96"} mb-5 w-full bg-[#f1e6c8] motion-safe:animate-pulse`} aria-label="Loading the chart" />}>
      <Candles {...p} />
    </Suspense>
  );
}

/** The timeframe is shared, so enlarging a chart keeps it. */
export function TimeframePicker({ compact }: { compact?: boolean }) {
  const tf = useUi((s) => s.timeframe);
  return (
    <div className={compact ? "grid grid-cols-6 gap-1" : "flex gap-1"} role="group" aria-label="Candle length">
      {TIMEFRAMES.map((t) => (
        <button key={t} aria-pressed={t === tf} className={`md-seg px-1 text-sm font-semibold ${compact ? "min-h-9" : "min-h-10 min-w-10"}`} onClick={() => uiStore.setState({ timeframe: t })}>
          {t}
        </button>
      ))}
    </div>
  );
}
