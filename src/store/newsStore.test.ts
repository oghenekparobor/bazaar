import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ASSIGNMENTS } from "@/engine/types";
import type { NewsItem } from "@/game/news";
import { CARD_MS, GAP_MS, MAX_HEADLINES, dismissNews, newsStore, pushNews, resetNews, setNews, stepNews } from "./newsStore";

const item = (id: string, more: Partial<NewsItem> = {}): NewsItem => ({ id, kind: "village", farm: null, symbol: null, line: id, at: 0, until: null, ...more });
const step = (blocked = false, assigned = DEFAULT_ASSIGNMENTS) => {
  vi.advanceTimersByTime(1000);
  stepNews(Date.now(), blocked, assigned);
  return newsStore.getState().card?.id ?? null;
};

describe("the news queue", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000_000 });
    resetNews();
  });

  it("shows one card for 12 seconds, then keeps quiet for 90", () => {
    pushNews(item("a"));
    pushNews(item("b"));
    expect(step()).toBe("a");
    for (let i = 1; i < CARD_MS / 1000; i++) expect(step()).toBe("a");
    expect(step()).toBeNull();
    for (let i = 1; i < GAP_MS / 1000; i++) expect(step()).toBeNull();
    expect(step()).toBe("b");
  });

  it("waits while something else is on screen or the pointer is on the card", () => {
    pushNews(item("a"));
    expect(step(true)).toBeNull();
    expect(step()).toBe("a");
    newsStore.setState({ held: true });
    for (let i = 0; i < 60; i++) expect(step()).toBe("a");
  });

  it("shows at most six headlines an hour, after everything else", () => {
    for (let i = 0; i < 8; i++) pushNews(item(`h${i}`, { kind: "headline" }));
    pushNews(item("own"));
    expect(step()).toBe("own");
    const shown = [];
    for (let i = 0; i < 8; i++) {
      dismissNews("skipped");
      vi.advanceTimersByTime(GAP_MS);
      shown.push(step());
    }
    expect(shown.filter(Boolean)).toHaveLength(MAX_HEADLINES);
  });

  it("lets headlines about a running trade past the hourly cap", () => {
    for (let i = 0; i < 9; i++) pushNews(item(`h${i}`, { kind: "headline", farm: "gold", symbol: DEFAULT_ASSIGNMENTS.gold }));
    let shown = 0;
    for (let i = 0; i < 9; i++) {
      stepNews(Date.now(), false, DEFAULT_ASSIGNMENTS, new Set(["gold"]));
      if (newsStore.getState().card) shown++;
      dismissNews("skipped");
      vi.advanceTimersByTime(GAP_MS);
    }
    expect(shown).toBe(9);
  });

  it("puts an old headline in the log without a card", () => {
    pushNews(item("old", { kind: "headline" }), false);
    expect(newsStore.getState().log.map((n) => n.id)).toEqual(["old"]);
    expect(step()).toBeNull();
  });

  it("shows an item once, and nothing late, switched off or about a market no farm has", () => {
    pushNews(item("a"));
    step();
    dismissNews("skipped");
    pushNews(item("a"));
    pushNews(item("late", { until: Date.now() }));
    pushNews(item("gone", { kind: "calendar", farm: "gold", symbol: "NVDA" }));
    vi.advanceTimersByTime(GAP_MS);
    expect(step()).toBeNull();
    setNews("village", false);
    pushNews(item("off"));
    expect(step()).toBeNull();
    expect(newsStore.getState().log.map((x) => x.id)).toEqual(["off", "gone", "late", "a"]);
  });
});
