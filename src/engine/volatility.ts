// How jumpy a market is right now, against its own normal (SPEC-EXPANSION.md). Pure maths on marks and candles.
import type { Ohlc, Side } from "./types";

export type VolatilityLevel = "low" | "normal" | "high" | "extreme";
export type CrowdLevel = "quiet" | "busy" | "packed";

/** A normal day for one market. */
export interface Baseline {
  /** Median high-low range of a 5-minute window, as a fraction of price. */
  typical5m: number;
  /** Median price change over one minute, as a fraction. */
  typical60: number;
}
export interface Burst {
  direction: "up" | "down";
  movePct: number;
  since: number;
}
export interface Volatility {
  level: VolatilityLevel;
  ratio: number;
  range5m: number;
  burst: Burst | null;
}
type RangeCandle = Pick<Ohlc, "time" | "high" | "low" | "close">;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0;
};

/** From a day of one-minute candles, oldest first. null when there are too few to call anything normal. */
export function baselineOf(candles: RangeCandle[]): Baseline | null {
  if (candles.length < 60) return null;
  const ranges: number[] = [], moves: number[] = [];
  for (let i = 0; i + 5 <= candles.length; i += 5) {
    const w = candles.slice(i, i + 5);
    ranges.push((Math.max(...w.map((c) => c.high)) - Math.min(...w.map((c) => c.low))) / w[4].close);
  }
  for (let i = 1; i < candles.length; i++) moves.push(Math.abs(candles[i].close / candles[i - 1].close - 1));
  return { typical5m: median(ranges), typical60: median(moves) };
}

export const volatilityLevel = (ratio: number): VolatilityLevel => (ratio < 0.75 ? "low" : ratio < 1.5 ? "normal" : ratio < 3 ? "high" : "extreme");
export const range5m = (high: number, low: number, mark: number) => (high - low) / mark;
/** How much of the way from `from` to liquidation a normal 5-minute range covers. null with no liquidation price. */
export const reachOf = (range: number, from: number, liq: number | null) => (liq && liq > 0 && from > 0 && liq !== from ? range / (Math.abs(from - liq) / from) : null);
/** The smallest one-minute move that counts as a burst. */
export const burstAt = (typical60: number) => Math.max(0.005, 4 * typical60);

/** Which side pays the other, from the funding rate per period. Long and short sizes are always equal, so nothing can be counted. */
export function crowdOf(rate: number, intervalSec: number): { side: Side | null; level: CrowdLevel; annualized: number } {
  const annualized = intervalSec > 0 ? rate * ((365 * 86_400) / intervalSec) : 0, a = Math.abs(annualized);
  const level = a < 0.05 ? "quiet" : a < 0.2 ? "busy" : "packed";
  return { side: level === "quiet" ? null : annualized > 0 ? "long" : "short", level, annualized };
}

const BURST_MIN_MS = 5_000, BURST_GAP_MS = 60_000, WINDOW_MS = 300_000;

/** Keeps five minutes of marks for one market. */
export class VolatilityTracker {
  private marks: { at: number; mark: number; range?: boolean }[] = []; // range: a candle's high or low, never "a minute ago"
  private burst: Burst | null = null;
  private endedAt = -Infinity;

  constructor(private readonly base: Baseline, recent: RangeCandle[] = []) {
    // The last minutes before the page opened, so the first reading is not "calm" for lack of data.
    for (const c of recent) this.marks.push({ at: c.time, mark: c.high, range: true }, { at: c.time, mark: c.low, range: true }, { at: c.time + 60_000, mark: c.close });
  }

  push(at: number, mark: number): Volatility {
    this.marks.push({ at, mark });
    while (this.marks.length && at - this.marks[0].at > WINDOW_MS) this.marks.shift();
    let high = mark, low = mark, ago = mark;
    for (const m of this.marks) {
      if (m.mark > high) high = m.mark;
      if (m.mark < low) low = m.mark;
      if (!m.range && at - m.at >= 60_000) ago = m.mark; // newest mark at least a minute old
    }
    const range = range5m(high, low, mark), ratio = this.base.typical5m > 0 ? range / this.base.typical5m : 0;
    const move = mark / ago - 1, limit = burstAt(this.base.typical60);
    if (this.burst) {
      // Goes on until the move has calmed to half the limit, so one hovering at the limit does not flicker.
      if (Math.abs(move) >= limit / 2) this.burst = { ...this.burst, direction: move > 0 ? "up" : "down", movePct: Math.abs(move) };
      else if (at - this.burst.since >= BURST_MIN_MS) {
        this.burst = null;
        this.endedAt = at;
      }
    } else if (Math.abs(move) >= limit && at - this.endedAt >= BURST_GAP_MS) this.burst = { direction: move > 0 ? "up" : "down", movePct: Math.abs(move), since: at };
    return { level: volatilityLevel(ratio), ratio, range5m: range, burst: this.burst };
  }
}
