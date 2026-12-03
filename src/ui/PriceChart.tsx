"use client";

// Candles of the Phoenix mark price, from 1 minute to 1 day each, with lines for entry, stop loss, shield and
// burn-down when the crew is at that good's farm. Live ticks move the last candle. Used by the lookout and the trade sheet.

import { CandlestickSeries, ColorType, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { TIMEFRAMES, TIMEFRAME_MS, type Good, type Ohlc, type Timeframe } from "@/engine/types";
import { FARM_NAME } from "@/game/farms";
import { gameStore, useGameStore } from "@/store/gameStore";
import { uiStore, useUi } from "@/store/uiStore";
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
/** Candles loaded, and shown at first. */
const COUNT = 400, SHOWN = 90;
/** The chart writes times as UTC: shift them so the axis reads in the player's own time. Days stay as they are. */
const axisTime = (ms: number, tf: Timeframe) => Math.floor((tf === "1d" ? ms : ms - new Date(ms).getTimezoneOffset() * 60_000) / 1000) as UTCTimestamp;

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

export function PriceChart({ good, compact }: { good: Good; compact?: boolean }) {
  const tf = useUi((s) => s.timeframe);
  return <Chart key={`${good}-${tf}`} good={good} tf={tf} compact={compact} />;
}

/** One chart: pass a new key to change the market or the timeframe. */
function Chart({ good, tf, compact }: { good: Good; tf: Timeframe; compact?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lines = useRef<Partial<Record<LineKey, IPriceLine>>>({});
  const levels = useRef<number[]>([]);
  const last = useRef<Ohlc | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  const tick = useGameStore((s) => s.prices[good]);
  const position = useGameStore((s) => (s.engine?.position?.good === good ? s.engine.position : null));

  // Build the chart and load the history once per good and timeframe.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#fffbeb" }, textColor: "#44403c" },
      grid: { vertLines: { color: "#f5f5f4" }, horzLines: { color: "#f5f5f4" } },
      timeScale: { timeVisible: tf !== "1d", secondsVisible: false },
      rightPriceScale: { borderColor: "#d6d3d1" },
    });
    const line = c.addSeries(CandlestickSeries, {
      upColor: "#2f9e5b",
      downColor: "#d1453b",
      wickUpColor: "#1f6e3a",
      wickDownColor: "#a8322a",
      borderVisible: false,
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
    last.current = null;
    let alive = true;
    gameStore
      .getState()
      .getCandles(good, tf, COUNT)
      .then((candles) => {
        if (!alive) return;
        line.setData(candles.map((k) => ({ ...k, time: axisTime(k.time, tf) })));
        last.current = candles.at(-1) ?? null;
        c.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - (compact ? 45 : SHOWN)), to: candles.length + 3 });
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
  }, [good, tf, compact]);

  // Each live tick moves the last candle, or starts the next one.
  useEffect(() => {
    const line = series.current;
    if (!line || !tick || status !== "ready") return;
    const time = Math.floor(tick.at / TIMEFRAME_MS[tf]) * TIMEFRAME_MS[tf], k = last.current, m = tick.mark;
    if (k && time < k.time) return;
    last.current = k && time === k.time ? { ...k, high: Math.max(k.high, m), low: Math.min(k.low, m), close: m } : { time, open: k?.close ?? m, high: Math.max(k?.close ?? m, m), low: Math.min(k?.close ?? m, m), close: m };
    line.update({ ...last.current, time: axisTime(time, tf) });
  }, [tick, status, tf]);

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
      <div ref={box} className={compact ? "h-44 w-full" : "h-64 w-full sm:h-96"} />
      <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-stone-600">
        {status === "loading" && <span>Loading the price history…</span>}
        {status === "failed" && <span className="text-red-700">Could not load the price history from Phoenix. Live prices still show.</span>}
        {compact ? null : position ? (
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
