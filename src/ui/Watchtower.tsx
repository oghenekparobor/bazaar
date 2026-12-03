"use client";

// Watchtower (SPEC.md "Panels"): a plain line chart of the last 60 minutes of price,
// with lines for entry, stop loss, shield and burn-down when the crew is at that good's farm.
// History: 1-minute Phoenix closes. Then each live tick extends the line.

import { ColorType, LineSeries, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { FARM_NAME } from "@/game/farms";
import { GOODS, type Good } from "@/engine/types";
import { gameStore, useGameStore } from "@/store/gameStore";
import { price } from "./common";

const LINES = [
  { key: "entry", title: "entry", color: "#57534e", style: LineStyle.Solid },
  { key: "stopLoss", title: "stop loss", color: "#1d4ed8", style: LineStyle.Dashed },
  { key: "bell", title: "shield", color: "#15803d", style: LineStyle.Dashed },
  { key: "liq", title: "burn-down", color: "#b91c1c", style: LineStyle.Dotted },
] as const;
type LineKey = (typeof LINES)[number]["key"];
/** Lines within 15% of the price stretch the chart to stay visible. */
const NEAR = 0.15;

export function Watchtower() {
  const open = useGameStore((s) => s.watchtower);
  const traded = useGameStore((s) => s.crew.good ?? s.selectedGood);
  const [picked, setPicked] = useState<Good | null>(null);
  const good: Good = picked ?? traded ?? "SOL";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && gameStore.getState().setWatchtower(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const close = () => {
    setPicked(null);
    gameStore.getState().setWatchtower(false);
  };

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="watchtower-title"
        className="md-panel w-[720px] max-w-[calc(100vw-1rem)] p-3 sm:p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="watchtower-title" className="text-base font-bold sm:text-lg">
            From the lookout · last 60 minutes
          </h2>
          <div className="flex items-center gap-1">
            {GOODS.map((g) => (
              <button
                key={g}
                className={`rounded px-2 py-1 text-xs capitalize sm:text-sm ${g === good ? "bg-stone-800 text-white" : "hover:bg-stone-200"}`}
                onClick={() => setPicked(g)}
              >
                {FARM_NAME[g]} · {g}
              </button>
            ))}
            <button className="ml-2 text-sm text-stone-500 hover:underline" onClick={close}>
              close
            </button>
          </div>
        </div>
        <Chart key={good} good={good} />
      </div>
    </div>
  );
}

function Chart({ good }: { good: Good }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Line"> | null>(null);
  const lines = useRef<Partial<Record<LineKey, IPriceLine>>>({});
  const levels = useRef<number[]>([]);
  const lastTime = useRef(0);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  const tick = useGameStore((s) => s.prices[good]);
  const position = useGameStore((s) => (s.engine?.position?.good === good ? s.engine.position : null));

  // Build the chart and load the history once per good.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#fffbeb" }, textColor: "#44403c" },
      grid: { vertLines: { color: "#f5f5f4" }, horzLines: { color: "#f5f5f4" } },
      timeScale: { timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderColor: "#d6d3d1" },
    });
    const line = c.addSeries(LineSeries, {
      color: "#d97706",
      lineWidth: 2,
      priceLineVisible: false,
      // Keep nearby entry, stop loss, shield and burn-down lines in view. Lines far away (e.g. burn-down at 1x)
      // would squash the price flat, so those stay off the scale and are listed in the legend instead.
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const res = original();
        if (!res || levels.current.length === 0) return res;
        return {
          ...res,
          priceRange: {
            minValue: Math.min(res.priceRange.minValue, ...levels.current),
            maxValue: Math.max(res.priceRange.maxValue, ...levels.current),
          },
        };
      },
    });
    chart.current = c;
    series.current = line;
    lastTime.current = 0;
    let alive = true;
    gameStore
      .getState()
      .getCandles(good, 60)
      .then((candles) => {
        if (!alive) return;
        const data = candles
          .map((k) => ({ time: Math.floor(k.time / 1000) as UTCTimestamp, value: k.close }))
          .sort((a, b) => a.time - b.time)
          .filter((d, i, arr) => i === 0 || d.time > arr[i - 1].time);
        line.setData(data);
        lastTime.current = data.at(-1)?.time ?? 0;
        c.timeScale().fitContent();
        setStatus("ready");
      })
      .catch(() => alive && setStatus("failed"));
    return () => {
      alive = false;
      lines.current = {};
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, [good]);

  // Each live tick extends the line.
  useEffect(() => {
    const line = series.current;
    if (!line || !tick || status !== "ready") return;
    const t = Math.floor(tick.at / 1000) as UTCTimestamp;
    if (t < lastTime.current) return;
    line.update({ time: t, value: tick.mark });
    lastTime.current = t;
  }, [tick, status]);

  // Entry, stop loss, shield and burn-down lines follow the open position on this good.
  const want: Record<LineKey, number | null> = {
    entry: position?.entryPrice ?? null,
    stopLoss: position?.stopPrice ?? null,
    bell: position?.takeProfitPrice ?? null,
    liq: position && position.liqPrice > 0 ? position.liqPrice : null,
  };
  const wantKey = JSON.stringify(want);
  useEffect(() => {
    const line = series.current;
    if (!line) return;
    const target = JSON.parse(wantKey) as Record<LineKey, number | null>;
    for (const def of LINES) {
      const p = target[def.key];
      const existing = lines.current[def.key];
      if (p == null) {
        if (existing) line.removePriceLine(existing);
        delete lines.current[def.key];
      } else if (existing) {
        existing.applyOptions({ price: p });
      } else {
        lines.current[def.key] = line.createPriceLine({
          price: p,
          color: def.color,
          lineWidth: 2,
          lineStyle: def.style,
          axisLabelVisible: true,
          title: def.title,
        });
      }
    }
    const mark = gameStore.getState().prices[good]?.mark;
    levels.current = Object.values(target).filter(
      (v): v is number => v != null && (mark == null || Math.abs(v / mark - 1) <= NEAR),
    );
    chart.current?.priceScale("right").applyOptions({ autoScale: true });
  }, [wantKey, status, good]);

  return (
    <div>
      <div ref={box} className="h-56 w-full sm:h-80" />
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-stone-600">
        {status === "loading" && <span>Loading the last hour…</span>}
        {status === "failed" && <span className="text-red-700">Could not load the last hour from Phoenix. Live prices still show.</span>}
        {position ? (
          LINES.map((d) => (
            <span key={d.key} className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-4" style={{ background: d.color }} />
              {d.title} {want[d.key] != null ? price(want[d.key]!) : d.key === "liq" ? "none" : "not set"}
              {want[d.key] != null && tick && Math.abs(want[d.key]! / tick.mark - 1) > NEAR ? " (off the chart)" : ""}
            </span>
          ))
        ) : (
          <span>Start a harvest at the {FARM_NAME[good].toLowerCase()} to see entry, stop-loss, shield and burn-down lines here.</span>
        )}
      </div>
    </div>
  );
}
