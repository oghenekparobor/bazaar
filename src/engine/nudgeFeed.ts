// Debug-only: a PriceFeed wrapper that shifts the live mark by a chosen percentage per good,
// so stop loss, bell and liquidation can be tested without waiting for the market to move.
// The game only uses it when the page is opened with ?debug=1, and the HUD says so.

import { PriceWindow } from "./priceFeed";
import type { Candle, Good, PriceFeed, PriceTick, Side, Timeframe } from "./types";

export class NudgeFeed implements PriceFeed {
  private readonly offsets = new Map<Good, number>();
  private readonly last = new Map<Good, PriceTick>();
  private readonly listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  private readonly unsubs = new Map<Good, () => void>();
  /** change60s is recomputed on the nudged marks, so the crowd reacts to the simulated move too. */
  private readonly windows = new Map<Good, PriceWindow>();

  constructor(private readonly inner: PriceFeed) {}

  subscribe(good: Good, listener: (t: PriceTick) => void): () => void {
    let set = this.listeners.get(good);
    if (!set) {
      set = new Set();
      this.listeners.set(good, set);
      this.unsubs.set(
        good,
        this.inner.subscribe(good, (t) => {
          this.last.set(good, t);
          this.emit(good);
        }),
      );
    }
    set.add(listener);
    return () => set.delete(listener);
  }

  getCandles(good: Good, minutes: number): Promise<Candle[]> {
    return this.inner.getCandles(good, minutes);
  }

  async getOhlc(good: Good, timeframe: Timeframe, count: number) {
    return (await this.inner.getOhlc?.(good, timeframe, count)) ?? [];
  }

  async listMarkets() {
    return (await this.inner.listMarkets?.()) ?? [];
  }

  getMaxLeverage(good: Good): Promise<number> {
    return this.inner.getMaxLeverage(good);
  }

  getFunding(good: Good) {
    return this.inner.getFunding ? this.inner.getFunding(good) : Promise.reject(new Error("no funding"));
  }

  getTakerFeeRate(good: Good) {
    return this.inner.getTakerFeeRate ? this.inner.getTakerFeeRate(good) : Promise.resolve(null);
  }

  /** The real book, shifted by the same offset as the mark, so a nudged fill slips the same way. */
  async estimateFill(good: Good, side: Side, size: number) {
    const f = await this.inner.estimateFill?.(good, side, size);
    return f == null ? null : f * (1 + this.offset(good));
  }

  /** Real (un-nudged) last mark. */
  realMark(good: Good): number | null {
    return this.last.get(good)?.mark ?? null;
  }

  offset(good: Good): number {
    return this.offsets.get(good) ?? 0;
  }

  /** Set the offset (e.g. -0.04 = 4% below the live price) and re-emit at once. */
  setOffset(good: Good, offset: number) {
    this.offsets.set(good, offset);
    this.emit(good);
  }

  dispose() {
    for (const off of this.unsubs.values()) off();
    this.unsubs.clear();
    this.listeners.clear();
  }

  private emit(good: Good) {
    const t = this.last.get(good);
    if (!t) return;
    const mark = t.mark * (1 + this.offset(good));
    let w = this.windows.get(good);
    if (!w) this.windows.set(good, (w = new PriceWindow()));
    const nudged: PriceTick = { ...t, mark, change60s: w.push(Date.now(), mark) };
    for (const l of this.listeners.get(good) ?? []) l(nudged);
  }
}
