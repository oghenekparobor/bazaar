// The boats on the sea and how they change (SPEC-UPDATE-3.md "Layout and movement", "Refresh and exits").
// Pages of 24 load as the player nears the edge. Every 60 seconds the loaded pages are read again: boats update in
// place, boats on screen never change place, and a boat that is gone gets one check of how it ended.
// Read-only: nothing here can place a trade.

import { exitLasts, type SeaEntry, type SeaModel, type SeaWhale } from "@/game/sea/Sea";
import { reslot } from "@/game/sea/layout";
import { laneFor } from "@/game/seaMapping";
import { exitOf, getPage, getTraderBoats, getWeather, getWhales } from "@/world/client";
import { pageOf, symbolsOf } from "@/world/pages";
import { sampleBoats, sampleWeather, sampleWhales } from "@/world/sample";
import { PAGE_SIZE, type BoatExit, type MarketWeather, type WhaleSighting, type WindLevel, type WorldBoat, type WorldQuery } from "@/world/types";
import { seaWind } from "@/world/weather";
import { pickVisible, WHALE_MAX_SHOWN, WHALE_RIPPLE_MS, WHALE_UP_MS } from "@/world/whales";

/** At most this many exit checks per refresh, largest boats first. The rest fade as unknown. */
export const EXIT_CHECKS = 5;
/** A whale's whole show: up, the dive, the ripples. */
const WHALE_SHOW_MS = WHALE_UP_MS + 1400 + WHALE_RIPPLE_MS;
/** A squall shows while its reading is this fresh. */
const SQUALL_MS = 2 * 60_000;

/** A reading can be this old on the server; a liquidation is looked for since the last reading minus this. */
const READ_SLACK_MS = 5 * 60_000;

const stopKey = (authority: string, symbol: string) => `${authority}:${symbol}`;

export class Fleet implements SeaModel {
  private map = new Map<string, SeaEntry>();
  private slots: (string | null)[] = [];
  private next: number | null = 0;
  private loading: Promise<void> | null = null;
  private stops = new Map<string, boolean>();
  private sample: WorldBoat[] | null;
  /** Every sighting heard of, and the ones that have surfaced here (with when). */
  private sightings = new Map<string, WhaleSighting>();
  private shown = new Map<string, number>();
  private whalesSince = Date.now() - 10 * 60_000;
  private wx: MarketWeather[] = [];
  /** The open boat's market: the sea-wide wind follows it first. */
  focus: string | null = null;
  /** Debug, sample sea only: forced wind and squall. */
  forced: { wind?: WindLevel; squall?: boolean } = {};
  total = 0;
  symbols: string[] = [];
  error = false;
  readAt = 0;

  constructor(
    private query: WorldQuery,
    sample: boolean,
    private visible: () => [number, number],
    private isFavourite: (authority: string) => boolean,
    private changed: () => void,
  ) {
    const now = Date.now();
    this.sample = sample ? sampleBoats(now) : null;
    if (this.sample) {
      this.wx = sampleWeather(now);
      for (const w of sampleWhales(now, [...new Set(this.sample.map((b) => b.authority))])) {
        this.sightings.set(w.id, w);
        this.shown.set(w.id, now);
      }
    }
  }

  // ---------- what the scene reads ----------

  entries() {
    return this.map.values();
  }
  slotCount() {
    return this.slots.length;
  }
  atEnd() {
    return this.next == null;
  }
  favourite(authority: string) {
    return this.isFavourite(authority);
  }
  stopOf(b: WorldBoat) {
    return this.stops.get(stopKey(b.authority, b.symbol)) ?? null;
  }
  get(id: string) {
    return this.map.get(id) ?? null;
  }
  whales(): SeaWhale[] {
    const now = Date.now(), out: SeaWhale[] = [];
    for (const [id, bornAt] of this.shown) {
      const w = this.sightings.get(id);
      // Sample whales stay up for review.
      if (w) out.push({ id, symbol: w.symbol, tier: w.tier, side: w.side, bornAt: this.sample && !id.startsWith("debug") ? Math.max(bornAt, now - 5000) : bornAt });
    }
    return out;
  }
  whale(id: string) {
    return this.sightings.get(id) ?? null;
  }
  windOf(symbol: string): WindLevel {
    return this.wx.find((w) => w.symbol === symbol)?.wind ?? "breeze";
  }
  weatherFor(symbol: string) {
    return this.wx.find((w) => w.symbol === symbol) ?? null;
  }
  /** The market the sea-wide weather follows, with its reading. */
  weatherOf(): MarketWeather | null {
    const [a, b] = this.visible(), inView = [...new Set([...this.map.values()].filter((e) => e.slot >= a && e.slot <= b).map((e) => e.boat.symbol))];
    return seaWind(this.wx, [this.focus, this.query.symbol], inView);
  }
  weather() {
    const w = this.weatherOf();
    return { wind: this.forced.wind ?? w?.wind ?? "breeze", squall: this.forced.squall ?? (w?.squall != null && Date.now() - w.readAt < SQUALL_MS) };
  }

  /** Stop losses seen in the boat panel: harpooners appear on those boats. */
  learnStops(authority: string, trades: { symbol: string; stopPrice: number | null }[]) {
    for (const t of trades) this.stops.set(stopKey(authority, t.symbol), t.stopPrice != null);
  }

  // ---------- whales and weather ----------

  /** New sightings: the newest few that pass the limits surface now. Run every 30 seconds. */
  async readWhales() {
    if (this.sample) return;
    try {
      const got = await getWhales(this.whalesSince);
      for (const w of got) {
        this.sightings.set(w.id, w);
        this.whalesSince = Math.max(this.whalesSince, w.at);
      }
    } catch {
      return; // no whales this time
    }
    this.surface(Date.now());
  }

  private surface(now: number) {
    for (const [id, at] of this.shown) if (now - at > WHALE_SHOW_MS) this.shown.delete(id);
    const wanted = this.query.symbol;
    const pick = pickVisible([...this.sightings.values()].filter((w) => !wanted || w.symbol === wanted), now);
    for (const w of pick) if (!this.shown.has(w.id) && this.shown.size < WHALE_MAX_SHOWN) this.shown.set(w.id, now);
    for (const [id, w] of this.sightings) if (now - w.at > 15 * 60_000 && !this.shown.has(id)) this.sightings.delete(id);
    this.changed();
  }

  /** Every 60 seconds: each market's wind. */
  async readWeather() {
    if (this.sample) return;
    try {
      this.wx = await getWeather();
      this.changed();
    } catch {
      /* the last reading stays */
    }
  }

  // ---------- reading ----------

  private async page(offset: number) {
    if (this.sample) {
      const at = Date.now();
      return { ...pageOf(this.sample, { ...this.query, offset }, at), symbols: offset ? undefined : symbolsOf(this.sample) };
    }
    return getPage({ ...this.query, offset });
  }

  /** The next page of boats, placed after the last slot. */
  more(): Promise<void> {
    if (this.next == null) return Promise.resolve();
    this.loading ??= (async () => {
      try {
        const p = await this.page(this.next!);
        this.error = false;
        this.total = p.total;
        if (p.symbols) this.symbols = p.symbols;
        this.readAt = p.readAt;
        for (const b of p.boats) {
          if (this.map.has(b.id)) continue;
          const lane = laneFor(b.danger);
          this.map.set(b.id, { id: b.id, boat: b, slot: this.slots.length, lane, laneFrom: lane, laneAt: 0, exit: null });
          this.slots.push(b.id);
        }
        this.next = p.nextOffset;
      } catch {
        this.error = true;
      } finally {
        this.loading = null;
        this.changed();
      }
    })();
    return this.loading;
  }

  /** Every 60 seconds: new numbers on the same boats. Nothing the player is looking at moves along the coast. */
  async refresh() {
    if (this.sample) {
      const now = Date.now();
      for (const e of this.map.values()) e.boat = { ...e.boat, readAt: now };
      return this.changed();
    }
    const pages = Math.max(1, Math.ceil(this.slots.length / PAGE_SIZE));
    let read;
    try {
      read = await Promise.all(Array.from({ length: pages }, (_, i) => getPage({ ...this.query, offset: i * PAGE_SIZE })));
    } catch {
      return; // the boats keep their last reading; it fades once older than 5 minutes
    }
    const now = Date.now(), fresh: WorldBoat[] = [];
    const seen = new Set<string>();
    for (const p of read)
      for (const b of p.boats) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        fresh.push(b);
      }
    const last = read[read.length - 1];
    this.next = last.nextOffset;
    this.total = read[0].total;
    if (read[0].symbols) this.symbols = read[0].symbols;
    this.readAt = read[0].readAt;

    for (const b of fresh) {
      const e = this.map.get(b.id);
      if (e) this.update(e, b, now);
      else {
        const lane = laneFor(b.danger);
        this.map.set(b.id, { id: b.id, boat: b, slot: -1, lane, laneFrom: lane, laneAt: 0, exit: null });
      }
    }
    // Missing boats: their slots are held while we find out how they ended.
    const missing = [...this.map.values()].filter((e) => !e.exit && !seen.has(e.id));
    const pinned = new Set<number>();
    const [a, b] = this.visible();
    for (let i = a; i <= b && i < this.slots.length; i++) pinned.add(i);
    for (const e of this.map.values()) if ((e.exit || missing.includes(e)) && e.slot >= 0) pinned.add(e.slot);
    this.place(reslot(this.slots, fresh.map((x) => x.id), pinned));
    this.changed();
    if (missing.length) await this.settle(missing, now);
  }

  private update(e: SeaEntry, b: WorldBoat, now: number) {
    const lane = laneFor(b.danger);
    if (lane !== e.lane) {
      e.laneFrom = e.lane;
      e.lane = lane;
      e.laneAt = now;
    }
    e.boat = b;
  }

  private place(slots: (string | null)[]) {
    this.slots = slots;
    slots.forEach((id, i) => {
      const e = id ? this.map.get(id) : null;
      if (e) e.slot = i;
    });
    // A boat with no slot (pushed off by the new order while not shown) leaves quietly.
    for (const [id, e] of this.map) if (!slots.includes(id) && !e.exit) this.map.delete(id);
  }

  /** How missing boats ended. A boat that only moved to an unloaded page is still open: it is not an exit. */
  private async settle(missing: SeaEntry[], now: number) {
    let still: WorldBoat[] | null = null;
    try {
      still = await getTraderBoats([...new Set(missing.map((e) => e.boat.authority))]);
    } catch {
      still = null;
    }
    const open = new Map((still ?? []).map((b) => [b.id, b]));
    const gone: SeaEntry[] = [];
    for (const e of missing) {
      const b = open.get(e.id);
      if (b) this.update(e, b, now);
      else gone.push(e);
    }
    if (still == null) {
      for (const e of gone) e.exit = { kind: "unknown", at: now };
      return this.changed();
    }
    gone.sort((x, y) => y.boat.notionalUsdc - x.boat.notionalUsdc);
    const checked = await Promise.all(
      gone.slice(0, EXIT_CHECKS).map((e) => exitOf(e.boat.authority, e.boat.symbol, Math.max(e.boat.openedAt ?? 0, e.boat.readAt - READ_SLACK_MS))),
    );
    const at = Date.now();
    gone.forEach((e, i) => (e.exit = { kind: i < EXIT_CHECKS ? checked[i] : "unknown", at }));
    this.changed();
  }

  /** Drop boats whose ending has played out. Their slot stays empty until it is off screen. */
  tick(now = Date.now()) {
    let any = false;
    for (const [id, e] of this.map)
      if (e.exit && now - e.exit.at > exitLasts(e.exit.kind)) {
        this.map.delete(id);
        if (this.slots[e.slot] === id) this.slots[e.slot] = null;
        any = true;
      }
    if (any) this.changed();
  }

  /** A trader's largest boat on the sea, loading further pages to find it if needed. */
  async find(authority: string, symbol?: string): Promise<SeaEntry | null> {
    for (let tries = 0; tries < 12; tries++) {
      const own = [...this.map.values()].filter((e) => !e.exit && e.boat.authority === authority && (!symbol || e.boat.symbol === symbol));
      if (own.length) return own.sort((x, y) => y.boat.notionalUsdc - x.boat.notionalUsdc)[0];
      if (this.next == null) return null;
      await this.more();
    }
    return null;
  }

  // ---------- sample sea only: what /debug forces ----------

  setDanger(id: string, danger: number) {
    const e = this.map.get(id);
    if (e && this.sample) this.update(e, { ...e.boat, danger }, Date.now());
  }
  toggleStop(id: string) {
    const e = this.map.get(id);
    if (e && this.sample) e.boat = { ...e.boat, hasStop: e.boat.hasStop ? null : true };
  }
  forceExit(id: string, kind: BoatExit) {
    const e = this.map.get(id);
    if (e && this.sample && !e.exit) e.exit = { kind, at: Date.now() };
    this.changed();
  }
  /** Sample sea only: preview a wind or a squall. */
  force(o: { wind?: WindLevel; squall?: boolean }) {
    this.forced = { ...this.forced, ...o };
    this.changed();
  }
  /** A whale beside the selected boat, or in open water. */
  sendWhale(symbol: string, tier: 1 | 2 | 3, side: "buy" | "sell") {
    const now = Date.now(), id = `debug-${now}`;
    this.sightings.set(id, { id, symbol, notionalUsdc: [0, 40_000, 120_000, 400_000][tier], avgPrice: 0, side, tier, thresholdUsdc: 25_000, authority: null, at: now, readAt: now });
    this.shown.set(id, now);
    this.changed();
  }
  get isSample() {
    return !!this.sample;
  }
}
