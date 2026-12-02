// Debug-only: a PriceFeed wrapper that shifts the live mark by a chosen percentage per good,
// so firebreak, bell and liquidation can be tested without waiting for the market to move.
// Never used by the game itself.

import type { Candle, Good, PriceFeed, PriceTick } from "@/engine/types";

export class NudgeFeed implements PriceFeed {
  private readonly offsets = new Map<Good, number>();
  private readonly last = new Map<Good, PriceTick>();
  private readonly listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  private readonly unsubs = new Map<Good, () => void>();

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

  getMaxLeverage(good: Good): Promise<number> {
    return this.inner.getMaxLeverage(good);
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
    const nudged: PriceTick = { ...t, mark: t.mark * (1 + this.offset(good)) };
    for (const l of this.listeners.get(good) ?? []) l(nudged);
  }
}
