// Weather at sea: wind is a market's volatility, a squall is one violent move in the last minute. Pure, tested.
// Weather never moves a boat between lanes: only danger does. It is the same measure as the farm's own weather.

import { baselineOf, burstAt, range5m } from "@/engine/volatility";
import type { MarketWeather, WindLevel } from "./types";

export interface Minute {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** The ratio of the last 5 minutes' range to the market's normal 5-minute range, as a wind. */
export const windLevel = (ratio: number): WindLevel => (ratio >= 3 ? "gale" : ratio >= 1.5 ? "strong" : ratio >= 0.75 ? "breeze" : "calm");

/** A market's weather from its 1-minute candles (oldest first). null without an hour of history. */
export function weatherOf(symbol: string, minutes: Minute[], readAt: number): MarketWeather | null {
  const base = baselineOf(minutes);
  if (!base || !(base.typical5m > 0)) return null;
  const last5 = minutes.slice(-5), mark = last5[last5.length - 1].close;
  const range = range5m(Math.max(...last5.map((m) => m.high)), Math.min(...last5.map((m) => m.low)), mark), ratio = range / base.typical5m;
  const last = minutes[minutes.length - 1], prev = minutes[minutes.length - 2];
  const move = prev ? last.close / prev.close - 1 : 0;
  return { symbol, windRatio: Math.round(ratio * 100) / 100, range5m: range, wind: windLevel(ratio), squall: Math.abs(move) >= burstAt(base.typical60) ? move : null, readAt };
}

/** Wind for the whole sea: the open boat's market, else the ticker filter's, else the windiest in view. */
export function seaWind(weather: MarketWeather[], prefer: (string | null | undefined)[], inView: string[]): MarketWeather | null {
  for (const s of prefer) {
    const w = s && weather.find((x) => x.symbol === s);
    if (w) return w;
  }
  return weather.filter((w) => inView.includes(w.symbol)).sort((a, b) => b.windRatio - a.windRatio)[0] ?? null;
}
