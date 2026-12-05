// The messenger's queue: what is waiting, what is on screen, what the player has seen and switched off (SPEC-UPDATE-2.md, N1 to N3).

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import macroDates from "../../data/macro-dates.json";
import { track } from "@/analytics/product";
import { FARM_IDS, type FarmId } from "@/engine/types";
import { AWAY_MS, awayNews, closeNews, earningsNews, hoursNews, macroNews, storyNews, type Found, type Headline, type Left, type NewsItem, type NewsKind } from "@/game/news";
import { farmIdOf } from "@/game/farms";
import { gameStore, marketOf, type GameStore } from "./gameStore";
import { uiStore } from "./uiStore";
import { walletStore } from "./walletStore";

export const NEWS_ON = process.env.NEXT_PUBLIC_NEWS_ENABLED !== "false";
/** How long a card stays, and the quiet time after it. */
export const CARD_MS = 12_000;
export const GAP_MS = 90_000;
/** Headlines an hour. */
export const MAX_HEADLINES = 6;
const POLL_MS = 30_000;
/** Older headlines go to the log without a card. */
const FRESH_MS = 3_600_000;
const FIRST_MS = 8000; // after the page opens

export type NewsSettings = Record<"all" | NewsKind, boolean>;
const ALL_ON: NewsSettings = { all: true, village: true, calendar: true, headline: true };
export interface NewsStore {
  card: (NewsItem & { left: number }) | null;
  /** The pointer is on the card: it waits. */
  held: boolean;
  /** Something more important is on screen. */
  blocked: boolean;
  log: NewsItem[];
  settings: NewsSettings;
  /** The server has headlines switched on. */
  headlines: boolean;
}

const read = <T>(key: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? or;
  } catch {
    return or;
  }
};
const save = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* no storage */
  }
};
const SEEN = "bazaar.news.seen", SETTINGS = "bazaar.news.settings", LOG = "bazaar.news.log", LEFT = "bazaar.news.left";

export const newsStore = createStore<NewsStore>()(() => ({ card: null, held: false, blocked: false, log: [], settings: ALL_ON, headlines: false }));
export const useNews = <T,>(selector: (s: NewsStore) => T) => useStore(newsStore, selector);

/** When the last headlines were shown. */
let told: number[] = [];
let queue: NewsItem[] = [], seen = new Set<string>(), quietUntil = 0;

export function pushNews(item: NewsItem, card = true) {
  if (seen.has(item.id) || newsStore.getState().card?.id === item.id) return;
  const i = queue.findIndex((q) => q.id === item.id);
  if (i >= 0) queue[i] = item; // the same news with a fresher time
  else if (card) queue.push(item);
  const log = [item, ...newsStore.getState().log.filter((x) => x.id !== item.id)].slice(0, 50);
  newsStore.setState({ log });
  save(LOG, log);
}

export function dismissNews(how?: "skipped" | "farm" | "link") {
  const c = newsStore.getState().card;
  if (!c) return;
  quietUntil = Date.now() + GAP_MS;
  newsStore.setState({ card: null, held: false });
  if (how) track({ farm: "news_open_farm", link: "news_link_opened", skipped: "news_skipped" }[how], { kind: c.kind, symbol: c.symbol, farm: c.farm });
}

export function setNews(key: keyof NewsSettings, on: boolean) {
  const settings = { ...newsStore.getState().settings, [key]: on };
  newsStore.setState({ settings });
  save(SETTINGS, settings);
  const c = newsStore.getState().card;
  if (c && (!settings.all || !settings[c.kind])) dismissNews();
}

/** The player is choosing, confirming or reading something else. */
function isBlocked(s: GameStore) {
  const ui = uiStore.getState(), result = Object.values(s.farms).some((f) => f.ending || f.engine?.busy || f.opening);
  return !!ui.sheet || !!ui.hall || ui.onboard || s.liveWarning || s.watchtower || walletStore.getState().step !== null || result || document.hidden;
}

/** Once a second: run the card's time down, or show the next one. */
export function stepNews(now: number, blocked: boolean, assigned: GameStore["assigned"], trading: ReadonlySet<FarmId> = new Set()) {
  const s = newsStore.getState(), { card, held, settings } = s;
  if (s.blocked !== blocked) newsStore.setState({ blocked });
  if (card) {
    if (held || blocked) return;
    if (card.left <= 1000) dismissNews();
    else newsStore.setState({ card: { ...card, left: card.left - 1000 } });
    return;
  }
  if (blocked || now < quietUntil) return;
  // Kinds that are switched off wait in the log, not here.
  queue = queue.filter((q) => settings.all && settings[q.kind] && (q.until == null || now < q.until) && !(q.kind !== "village" && q.farm && assigned[q.farm] !== q.symbol));
  // The player's own farms and dates come first, then stories about a running trade, then the rest within the hourly cap.
  told = told.filter((t) => now - t < 3_600_000);
  const next = queue.find((q) => q.kind !== "headline") ?? queue.find((q) => q.farm && trading.has(q.farm)) ?? (told.length < MAX_HEADLINES ? queue[0] : undefined);
  if (!next) return;
  queue = queue.filter((q) => q !== next);
  if (next.kind === "headline" && !(next.farm && trading.has(next.farm))) told.push(now);
  seen.add(next.id);
  save(SEEN, [...seen].slice(-300));
  newsStore.setState({ card: { ...next, left: CARD_MS } });
  track("news_shown", { kind: next.kind, symbol: next.symbol, farm: next.farm });
}

/** Headlines for the markets on the farms. They stop at once when the server switches them off. */
async function readHeadlines() {
  const { assigned } = gameStore.getState();
  const res = await fetch(`/api/news?symbols=${FARM_IDS.map((id) => encodeURIComponent(assigned[id])).sort().join(",")}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const got = res?.ok ? ((await res.json().catch(() => null)) as { on: boolean; items: Headline[] } | null) : null;
  if (!got) return;
  newsStore.setState({ headlines: got.on });
  if (!got.on) {
    queue = queue.filter((q) => q.kind !== "headline");
    if (newsStore.getState().card?.kind === "headline") dismissNews();
  }
  for (const h of got.items) {
    const farm = farmIdOf(gameStore.getState().assigned, h.symbol);
    if (farm) pushNews(storyNews(farm, h), Date.now() - h.at < FRESH_MS);
  }
}

/** For tests. */
export function resetNews() {
  queue = [];
  seen = new Set();
  quietUntil = 0;
  newsStore.setState({ card: null, held: false, blocked: false, log: [], settings: ALL_ON });
  told = [];
}

const each = <T>(f: (id: FarmId) => T) => Object.fromEntries(FARM_IDS.map((id) => [id, f(id)])) as Record<FarmId, T>;

/** Watches the game for things worth telling. Returns a stop function. */
export function startNews(): () => void {
  if (!NEWS_ON) return () => {};
  seen = new Set(read<string[]>(SEEN, []));
  newsStore.setState({ log: read(LOG, []), settings: { ...newsStore.getState().settings, ...read(SETTINGS, {}) } });
  quietUntil = Date.now() + FIRST_MS;

  // Trades that end while the player is away are told in one summary.
  let left = read<(Left & { who: string }) | null>(LEFT, null), back = Date.now(), held: NewsItem[] = [];
  const who = (s: GameStore) => (s.mode === "paper" ? "paper" : s.walletAddress ?? "");

  const leave = () => {
    const s = gameStore.getState();
    if (left) return; // came back for a moment only: the first leaving still counts
    left = { at: Date.now(), who: who(s), farms: {} };
    for (const id of FARM_IDS) {
      const p = s.farms[id].engine?.position;
      if (p) left.farms[id] = { openedAt: p.openedAt, funding: p.fundingPaid, net: p.netPnl };
    }
    save(LEFT, left);
  };
  const settle = (s: GameStore, now: number) => {
    if (!left || document.hidden) return;
    const ready = who(s) === left.who && FARM_IDS.every((id) => s.farms[id].engine?.ready);
    // Give the farms a few seconds to catch up, and up to 30 for a wallet to connect.
    if (now - back < (ready ? 4000 : 30_000)) return;
    const found = each((id): Found => ({ position: s.farms[id].engine?.position ?? null, close: s.farms[id].engine?.lastClose ?? null }));
    const sum = ready && back - left.at >= AWAY_MS ? awayNews(left, found, now) : null;
    if (sum) pushNews(sum);
    else held.forEach((n) => pushNews(n));
    held = [];
    left = null;
    save(LEFT, null);
  };
  const onVisible = () => {
    if (document.hidden) leave();
    else {
      back = Date.now();
      changed = true; // ask for headlines at once
    }
  };

  let asked = 0, changed = false;
  const off = gameStore.subscribe((s, was) => {
    if (s.assigned !== was.assigned) changed = true;
    if (s.farms === was.farms) return;
    for (const id of FARM_IDS) {
      const e = s.farms[id].ending;
      if (!e || e === was.farms[id].ending) continue;
      const item = closeNews(id, e);
      if (item && left) held.push(item);
      else if (item) pushNews(item);
    }
  });
  const look = () => {
    const s = gameStore.getState(), now = Date.now();
    macroNews(macroDates, now).forEach((n) => pushNews(n));
    for (const id of FARM_IDS) {
      const m = marketOf(s, s.assigned[id]), soon = hoursNews(id, m, now);
      if (soon) pushNews(soon);
      earningsNews(id, m, now).forEach((n) => pushNews(n));
    }
  };
  look();
  const slow = setInterval(look, 30_000);
  const tick = setInterval(() => {
    const s = gameStore.getState(), now = Date.now();
    settle(s, now);
    if (!document.hidden && (changed || now - asked > POLL_MS)) {
      asked = now;
      changed = false;
      void readHeadlines();
    }
    stepNews(now, isBlocked(s), s.assigned, new Set(FARM_IDS.filter((id) => s.farms[id].engine?.position)));
  }, 1000);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", leave);
  return () => {
    off();
    clearInterval(slow);
    clearInterval(tick);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pagehide", leave);
  };
}
