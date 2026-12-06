// The World as an open sea (SPEC-UPDATE-3.md, whales from SPEC-UPDATE-4.md): a canvas that scrolls sideways.
// Each boat is one real open trade. The scene only draws what the model hands it and reports taps; it never fetches
// data and never signs anything. Drawn in scene units (the design's 760-unit-tall scene) and scaled to the screen.
// Art: the Market Day sea sprites (boats, home ship, whales, kraken, weather). People and produce: Tiny Swords.

import type { BoatExit, WhaleTier, WindLevel, WorldBoat } from "@/world/types";
import { WHALE_RIPPLE_MS, WHALE_UP_MS } from "@/world/whales";
import { seaImages } from "./images";
import { boatSize, hullColour, isStale, krakenStage, sailShade, type BoatSize, type KrakenStage, type Lane } from "../seaMapping";
import { FIRST_SLOT_X, SAND_Y, SCENE_H, SHORE_Y, SLOT_W, laneY, sailingY, sceneScale, slotX, wobble } from "./layout";
import ANCHORS from "./anchors.json";

type Ctx = CanvasRenderingContext2D;
type Img = HTMLImageElement;
type Pt = [number, number];

export interface SeaEntry {
  id: string;
  boat: WorldBoat;
  slot: number;
  lane: Lane;
  laneFrom: Lane;
  laneAt: number;
  exit: { kind: BoatExit; at: number } | null;
}

/** A whale to draw: it rises at bornAt, stays up 20 seconds, dives, and leaves ripples. */
export interface SeaWhale {
  id: string;
  symbol: string;
  tier: WhaleTier;
  side: "buy" | "sell" | null;
  bornAt: number;
}

/** What the scene reads every frame. */
export interface SeaModel {
  entries(): Iterable<SeaEntry>;
  slotCount(): number;
  /** The feed has no more pages: the fog is the edge of the known sea. */
  atEnd(): boolean;
  favourite(authority: string): boolean;
  /** A stop loss seen when the trader was opened in the panel (the feed does not read them). */
  stopOf(b: WorldBoat): boolean | null;
  whales(): SeaWhale[];
  /** Each flag flies in its own market's wind. */
  windOf(symbol: string): WindLevel;
  /** The sea-wide weather: wind for the water and the clouds, and a squall. */
  weather(): { wind: WindLevel; squall: boolean };
}

export interface SeaEvents {
  pick(id: string | null): void;
  whale(id: string): void;
  home(): void;
  nearEnd(): void;
}

/** Twelve hull colours, in the order of the hull sprite sheets: a trader's boats all share one. */
export const HULLS = ["#b48355", "#cf573c", "#de9e41", "#e8c170", "#75a743", "#5ab9bb", "#448e9f", "#435b7d", "#a26ab2", "#df84a5", "#ebede9", "#577277"];

/** Per-size geometry: the sprites' anchors plus crew and kraken sizes. */
const SZ: Record<BoatSize, (typeof ANCHORS)[BoatSize] & { cs: number; ts: number; aw: number; ah: number }> = {
  galleon: { ...ANCHORS.galleon, cs: 96, ts: 0.85, aw: 100, ah: 80 },
  sloop: { ...ANCHORS.sloop, cs: 80, ts: 0.7, aw: 76, ah: 66 },
  skiff: { ...ANCHORS.skiff, cs: 80, ts: 0.52, aw: 56, ah: 48 },
};
/** Whale sprite sizes: back and tail fluke, per tier (the leviathan breaches instead). */
const WSZ = { 1: { bk: [122, 20], fl: [39, 58] }, 2: { bk: [166, 27], fl: [52, 78] } } as const;
/** Produce on deck for a long. Markets not on the island's farms get one by hash. */
const PRODUCE: Record<string, string> = { SOL: "G", BTC: "W", ETH: "M" };
const produceOf = (symbol: string) => PRODUCE[symbol] ?? ["W", "M", "G"][Math.floor((wobble(symbol, 4) + 1) * 1.5) % 3];


const SINK_MS = 1600, WRECK_MS = 10 * 60_000, SAIL_OFF_MS = 4000, FADE_MS = 2000, DIVE_MS = 1400;
/** How long an exit stays on the sea before the fleet removes it. */
export const exitLasts = (kind: BoatExit) => (kind === "liquidated" ? SINK_MS + WRECK_MS : kind === "closed" ? SAIL_OFF_MS : FADE_MS);

const HOME = { x: 22, y: 472, w: 298, h: 242 };
const GLINT: Record<WindLevel, number> = { calm: 18_000, breeze: 11_000, strong: 5000, gale: 2500 };

/** 0 → 1 → 0 over a period, eased like a CSS ease-in-out keyframe at 50%. */
const swing = (t: number, period: number, delay = 0) => Math.pow(Math.sin(Math.PI * (((t + delay) / period) % 1)), 2);

export class SeaScene {
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private img: Readonly<Record<string, Img>> = seaImages();
  private lastFrame = 0;
  private camX = 0;
  private vel = 0;
  private goal: number | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private raf = 0;
  private drag: { x: number; cam: number; moved: boolean; t: number; lastX: number } | null = null;
  private selected: string | null = null;
  private asked = false;
  private ro: ResizeObserver;
  private disposed = false;
  /** Where each whale surfaced, fixed when it first rose, so it never jumps. */
  private whaleAt = new Map<string, { x: number; y: number; bubble: boolean }>();
  /** Boats rocked by a leviathan this frame. */
  private rocked = new Set<string>();

  constructor(
    private host: HTMLElement,
    private model: SeaModel,
    private on: SeaEvents,
    private fonts: { pixel: string; ui: string } = { pixel: "monospace", ui: "sans-serif" },
  ) {
    this.canvas.className = "block h-full w-full touch-none";
    this.canvas.setAttribute("aria-hidden", "true");
    host.appendChild(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.canvas.addEventListener("pointerdown", this.down);
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
    this.canvas.addEventListener("wheel", this.wheel, { passive: false });
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.canvas.removeEventListener("pointerdown", this.down);
    window.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    this.canvas.removeEventListener("wheel", this.wheel);
    this.canvas.remove();
  }

  private resize() {
    const r = this.host.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.camX = this.clampCam(this.camX);
  }

  // ---------- camera (scene units) ----------

  private get k() {
    return sceneScale(this.h);
  }
  /** Width of the screen in scene units. */
  private get vw() {
    return this.w / this.k;
  }
  private fogX() {
    return FIRST_SLOT_X + this.model.slotCount() * SLOT_W + 60;
  }
  private endX() {
    return this.fogX() + 420;
  }
  private clampCam(x: number) {
    return Math.max(0, Math.min(Math.max(0, this.endX() - this.vw), x));
  }
  /** Slots on screen, with margin for boats wider than a slot. */
  visibleSlots(): [number, number] {
    const a = Math.floor((this.camX - FIRST_SLOT_X) / SLOT_W) - 2, b = Math.ceil((this.camX + this.vw - FIRST_SLOT_X) / SLOT_W) + 1;
    return [Math.max(0, a), Math.max(0, b)];
  }
  /** Scroll by screen px. */
  scrollBy(dx: number, smooth = false) {
    const to = this.clampCam((this.goal ?? this.camX) + dx / this.k);
    if (smooth) this.goal = to;
    else {
      this.goal = null;
      this.camX = to;
    }
  }
  /** Bring a slot into view, leaving `rightPx` of the screen free (for the boat panel). */
  scrollToSlot(i: number, id?: string, rightPx = 0) {
    const room = this.vw - rightPx / this.k;
    this.goal = this.clampCam(slotX(i, id ?? "") - room / 2);
  }
  scrollHome() {
    this.goal = 0;
  }
  select(id: string | null) {
    this.selected = id;
  }

  // ---------- input ----------

  private down = (e: PointerEvent) => {
    this.drag = { x: e.clientX, cam: this.camX, moved: false, t: performance.now(), lastX: e.clientX };
    this.vel = 0;
    this.goal = null;
  };
  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) > 6) d.moved = true;
    if (!d.moved) return;
    const now = performance.now();
    this.vel = (d.lastX - e.clientX) / this.k / Math.max(8, now - d.t);
    d.t = now;
    d.lastX = e.clientX;
    this.camX = this.clampCam(d.cam - (e.clientX - d.x) / this.k);
  };
  private up = (e: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    if (!d || d.moved) return;
    const r = this.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / this.k + this.camX, y = (e.clientY - r.top) / this.k;
    const whale = this.hitWhale(x, y);
    if (whale) return this.on.whale(whale);
    const boat = this.hit(x, y);
    if (boat) return this.on.pick(boat);
    if (x >= HOME.x && x <= HOME.x + HOME.w && y >= HOME.y - 24 && y <= HOME.y + HOME.h + 20) return this.on.home();
    this.on.pick(null);
  };
  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.scrollBy(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
  };

  // ---------- where things are ----------

  private pos(e: SeaEntry, now: number): Pt {
    return [slotX(e.slot, e.id), sailingY(e.laneFrom, e.lane, e.laneAt, now, e.slot) + wobble(e.id, 2) * 5];
  }
  private hit(x: number, y: number): string | null {
    const now = Date.now();
    let best: { id: string; y: number } | null = null;
    for (const e of this.model.entries()) {
      if (e.exit) continue;
      const [bx, by] = this.pos(e, now), S = SZ[boatSize(e.boat.notionalUsdc)], left = bx - S.w / 2, top = by - S.water;
      if (x >= left && x <= left + S.w && y >= top && y <= by + 26 && (!best || by > best.y)) best = { id: e.id, y: by };
    }
    return best?.id ?? null;
  }
  private hitWhale(x: number, y: number): string | null {
    const now = Date.now();
    for (const w of this.model.whales()) {
      const at = this.whaleAt.get(w.id);
      if (!at || now - w.bornAt > WHALE_UP_MS) continue;
      const [ww, hh] = this.whaleBox(w.tier);
      if (x >= at.x - 12 && x <= at.x + ww + 12 && y >= at.y - hh - 10 && y <= at.y + 14) return w.id;
    }
    return null;
  }
  private whaleBox(tier: WhaleTier): [number, number] {
    if (tier === 3) return [150, 157];
    const Z = WSZ[tier];
    return [Z.fl[0] + Z.bk[0] - 6, Z.fl[1]];
  }

  // ---------- frame ----------

  private frame = (t: number) => {
    this.raf = requestAnimationFrame(this.frame);
    // Nothing to draw in a hidden tab, or while another tab of the page covers the sea.
    if (document.hidden || !this.host.offsetParent) return;
    // 60 frames a second while the sea moves under your finger, 30 while it only rocks; never faster on 120 Hz screens.
    const moving = this.drag != null || this.goal != null || Math.abs(this.vel) > 0.01;
    if (t - this.lastFrame < (moving ? 15 : 31)) return;
    this.lastFrame = t;
    if (this.goal != null) {
      this.camX += (this.goal - this.camX) * 0.14;
      if (Math.abs(this.goal - this.camX) < 0.5) {
        this.camX = this.goal;
        this.goal = null;
      }
    } else if (!this.drag && Math.abs(this.vel) > 0.01) {
      this.camX = this.clampCam(this.camX + this.vel * 16);
      this.vel *= 0.92;
    }
    this.camX = this.clampCam(this.camX);
    // Load the next page while the player still has a screen of boats left.
    const near = this.camX + this.vw * 2 > this.endX() - 420;
    if (near && !this.asked && !this.model.atEnd()) this.on.nearEnd();
    this.asked = near;
    this.draw(t);
  };

  private draw(t: number) {
    const c = this.ctx, k = this.k, now = Date.now(), wx = this.model.weather();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.imageSmoothingEnabled = false;
    c.fillStyle = "#e6d3a6";
    c.fillRect(0, 0, this.w, this.h);
    c.scale(k, k);
    c.save();
    c.translate(-Math.round(this.camX), 0);
    this.water(c, t, wx.wind);
    this.labels(c);
    const [a, b] = this.visibleSlots();
    const list = [...this.model.entries()].filter((e) => e.slot >= a && e.slot <= b).map((e) => ({ e, p: this.pos(e, now) }));
    const whales = this.placeWhales(list, now);
    this.rocked.clear();
    for (const w of whales)
      if (w.tier === 3)
        for (const { e, p } of list) if (Math.abs(p[0] - w.at.x) < 300 && Math.abs(p[1] - w.at.y) < 150) this.rocked.add(e.id);
    // Back to front: the home ship, boats and whales sorted by their waterline.
    const items: { y: number; draw: () => void }[] = [
      { y: HOME.y + 206, draw: () => this.home(c, t) },
      ...list.map(({ e, p }) => ({ y: p[1], draw: () => this.boat(c, e, p, t, now, wx.wind) })),
      ...whales.map((w) => ({ y: w.at.y + 2, draw: () => this.whale(c, w, w.at, t, now) })),
    ];
    items.sort((p, q) => p.y - q.y);
    for (const it of items) it.draw();
    this.fog(c, t);
    c.restore();
    this.weatherOver(c, t, wx);
  }

  // ---------- the water ----------

  private water(c: Ctx, t: number, wind: WindLevel) {
    const x0 = Math.floor(this.camX / 64) * 64 - 64, w = this.vw + 192;
    const g = c.createLinearGradient(0, 0, 0, 48);
    g.addColorStop(0, "#0b1026");
    g.addColorStop(1, "#131b36");
    c.fillStyle = g;
    c.fillRect(x0, 0, w, 200);
    c.fillStyle = "#22507a";
    c.fillRect(x0, 200, w, 145);
    c.fillStyle = "#3489a8";
    c.fillRect(x0, 345, w, 145);
    c.fillStyle = "#63bfb2";
    c.fillRect(x0, 490, w, SHORE_Y - 490);
    const strip = (key: string, y: number, h: number) => {
      const im = this.img[key];
      if (im) for (let x = x0; x < x0 + w; x += im.width) c.drawImage(im, x, y, im.width, h);
    };
    strip("edge1", 180, 40);
    strip("edge2", 325, 40);
    strip("edge3", 470, 40);
    // Glints drift with the wind.
    const gl = this.img.glint;
    if (gl) {
      const off = ((t / GLINT[wind]) % 1) * 320;
      c.save();
      c.globalAlpha = 0.8;
      c.beginPath();
      c.rect(x0, 44, w, 650);
      c.clip();
      for (let y = 44; y < 694; y += gl.height) for (let x = Math.floor(x0 / 320) * 320 - off; x < x0 + w; x += 320) c.drawImage(gl, x, y);
      c.restore();
    }
    strip("shore", SHORE_Y, 28);
    c.fillStyle = "#e6d3a6";
    c.fillRect(x0, SAND_Y, w, SCENE_H - SAND_Y + 400);
  }

  private labels(c: Ctx) {
    c.font = `400 11px ${this.fonts.pixel}`;
    c.textBaseline = "top";
    for (const [text, x, y, ink] of [
      ["The trench", 18, 56, "#8fa0c4"],
      ["Deep water", 18, 214, "#b9d4ea"],
      ["Open water", 18, 358, "#d9f0f5"],
      ["Shallows", 340, 506, "#1d4a4f"],
    ] as const) {
      c.fillStyle = ink;
      c.fillText(text, x, y);
    }
  }

  /** A box of text: a pixel tag like the design's. Returns its width. */
  private tag(c: Ctx, text: string, x: number, y: number, o: { bg: string; ink: string; font: string; border?: string; bw?: number; padX?: number; h?: number; align?: "left" | "center"; shadow?: boolean }) {
    c.font = o.font;
    const bw = o.bw ?? 3, padX = o.padX ?? 6, h = o.h ?? 18, w = Math.ceil(c.measureText(text).width) + padX * 2 + bw * 2;
    const X = Math.round(o.align === "center" ? x - w / 2 : x), Y = Math.round(y);
    if (o.shadow) {
      c.fillStyle = "rgba(22,28,46,.4)";
      c.fillRect(X, Y + 3, w, h + bw * 2);
    }
    c.fillStyle = o.border ?? "#161c2e";
    c.fillRect(X, Y, w, h + bw * 2);
    c.fillStyle = o.bg;
    c.fillRect(X + bw, Y + bw, w - bw * 2, h);
    c.fillStyle = o.ink;
    c.textBaseline = "middle";
    c.fillText(text, X + bw + padX, Y + bw + h / 2 + 0.5);
    return w;
  }

  // ---------- the home ship ----------

  private home(c: Ctx, t: number) {
    if (this.camX > HOME.x + HOME.w + 40) return;
    const { x, y, w } = HOME;
    c.fillStyle = "rgba(233,251,255,.45)";
    c.beginPath();
    c.ellipse(x + w / 2, y + 223, w / 2 - 4, 17, 0, 0, Math.PI * 2);
    c.fill();
    const im = this.img.homeship;
    if (im) c.drawImage(im, x, y - 3 * swing(t, 3200));
    this.tag(c, "You", x + 150, y - 22, { bg: "#e8730c", ink: "#fff6e3", font: `400 12px ${this.fonts.pixel}`, h: 16 });
    this.tag(c, "← Back to my island", x + w / 2, y + 232, { bg: "#e0c46a", ink: "#161c2e", font: `700 14px ${this.fonts.ui}`, padX: 10, h: 20, align: "center", shadow: true });
  }

  // ---------- one boat ----------

  private boat(c: Ctx, e: SeaEntry, [x, y]: Pt, t: number, now: number, seaWind: WindLevel) {
    const b = e.boat, size = boatSize(b.notionalUsdc), S = SZ[size], left = x - S.w / 2, top = y - S.water;
    const delay = (wobble(e.id, 5) + 1) * 1250;
    let stage: KrakenStage = krakenStage(b.danger);
    const hasStop = b.hasStop ?? this.model.stopOf(b);
    const ex = e.exit, since = ex ? now - ex.at : 0;
    let alpha = 1, dx = 0, sinking = 0;

    if (ex?.kind === "liquidated") {
      if (since > SINK_MS) return this.wreck(c, x, y, t, since - SINK_MS);
      sinking = Math.min(1, since / SINK_MS);
      stage = "wrapped";
    } else if (ex?.kind === "closed") {
      const p = Math.min(1, since / SAIL_OFF_MS);
      dx = p * p * 220;
      alpha = 1 - Math.max(0, (p - 0.4) / 0.6);
    } else if (ex) alpha = 1 - Math.min(1, since / FADE_MS);
    if (alpha <= 0.01) return;
    // Sunk in the feed but not proven liquidated: never a wreck, only wrapped.
    if (stage === "sunk") stage = "wrapped";
    const grip = stage === "gripping" || stage === "wrapped", wrapped = stage === "wrapped";
    const stale = isStale(b.readAt, now);

    c.save();
    c.globalAlpha = alpha * (stale ? 0.5 : 1);
    if (stale) c.filter = "saturate(.45)";
    c.translate(dx, 0);

    if (e.id === this.selected) {
      c.strokeStyle = "#f2c14e";
      c.lineWidth = 3;
      c.setLineDash([9, 6]);
      c.beginPath();
      c.ellipse(x, top + S.water - 1, S.w / 2 + 8.5, 15.5, 0, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }
    if (stage === "calm" && !ex) {
      c.fillStyle = "rgba(255,255,255,.75)";
      for (let q = left + S.w * 0.14; q < left + S.w * 0.86; q += 18) c.fillRect(Math.round(q), Math.round(y + 1), Math.min(10, left + S.w * 0.86 - q), 3);
    }
    if (stage !== "calm") {
      c.fillStyle = "rgba(8,10,26,.55)";
      c.beginPath();
      c.ellipse(x, top + S.water + 1, S.w * 0.47, 15, 0, 0, Math.PI * 2);
      c.fill();
      const q = ((t + delay) % 2200) / 2200, s = 1 + q * 0.4;
      c.strokeStyle = `rgba(233,251,255,${(0.6 * 0.85 * (1 - q)).toFixed(3)})`;
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(x, top + S.water + 1, S.w * 0.47 * s, 15 * s, 0, 0, Math.PI * 2);
      c.stroke();
    }
    const tTop = top + S.water + 8 - 104, tf = Math.floor(t / 250) % 4;
    if (grip) this.tentacle(c, left + S.w * 0.78, tTop, -S.ts, S.ts, tf);

    // The boat itself: base, hull colour, sail colour, then what is on deck, all moving together.
    c.save();
    if (sinking > 0) {
      c.beginPath();
      c.rect(left - 60, top - 40, S.w + 120, S.water + 70);
      c.clip();
    }
    const ox = left + S.w / 2, oy = top + S.h * 0.92;
    let rot = 0, ty = 0;
    const wind = this.rocked.has(e.id) ? "gale" : seaWind;
    if (sinking > 0) {
      const p = sinking * sinking;
      ty = 0.74 * S.h * p;
      rot = 24 * p;
    } else if (wrapped) {
      const s = swing(t, 1300, delay);
      rot = -9 - 3 * s;
      ty = 7 + 3 * s;
    } else if (grip) {
      const s = swing(t, 1500, delay);
      rot = -3 + 6 * s;
      ty = 2 * s;
    } else if (wind === "strong") {
      const s = swing(t, 2000, delay);
      rot = -1.5 + 3 * s;
      ty = -5 * s;
    } else if (wind === "gale") {
      const s = swing(t, 1300, delay);
      rot = -3.5 + 6.5 * s;
      ty = 1 - 8 * s;
    } else ty = -3 * swing(t, wind === "breeze" ? 2400 : 2800, delay);
    c.translate(ox, oy + ty);
    c.rotate((rot * Math.PI) / 180);
    c.translate(-ox, -oy);
    const base = this.img[`${size}_base`], hulls = this.img[`${size}_hulls`], sails = this.img[`${size}_sails`];
    if (base) c.drawImage(base, left, top);
    if (hulls) c.drawImage(hulls, 0, hullColour(b.authority) * S.h, S.w, S.h, left, top, S.w, S.h);
    if (sails) c.drawImage(sails, 0, (sailShade(b.pnlPct) + 5) * S.h, S.w, S.h, left, top, S.w, S.h);
    this.cargo(c, b, S, left, top);
    const cs = S.cs, fr = Math.floor((t + delay) / 150);
    const pB = this.img.pB;
    if (pB)
      S.crew.slice(0, b.workers).forEach(([cx, cy], i) => {
        const row = wrapped ? 2 : 0, f = wrapped ? Math.floor((t + i * 150) / 167) % 3 : (fr + i * 2) % 6;
        c.drawImage(pB, f * 192, row * 192, 192, 192, left + cx - cs / 2, top + cy - cs * 0.635 - 8, cs, cs);
      });
    const harp = hasStop === true;
    const arch = this.img.arch;
    if (harp && arch) {
      const row = grip ? 4 : 0, f = grip ? Math.floor(t / 137) % 8 : fr % 6, hx = left + S.harp[0] - cs / 2, hy = top + S.harp[1] - cs * 0.646 - 8;
      c.save();
      c.translate(hx + cs / 2, 0);
      c.scale(-1, 1);
      c.drawImage(arch, f * 192, row * 192, 192, 192, -cs / 2, hy, cs, cs);
      c.restore();
    }
    const wrap = this.img[`wrap_${size}`];
    if (wrapped && !harp && wrap) c.drawImage(wrap, left + S.w / 2 - S.aw / 2, top + S.water + 6 - S.ah);
    this.flag(c, b.symbol, left + S.flag[0] - 1, top + S.flag[1] - 16, this.model.windOf(b.symbol), t + delay);
    if (this.model.favourite(b.authority)) this.lantern(c, left + S.lantern[0] - 7, top + S.lantern[1], t);
    c.restore();

    if (grip) this.tentacle(c, left + S.w * 0.1 + 20 * S.ts, tTop, S.ts, S.ts, (tf + 2) % 4);
    if (sinking === 0) this.nameBoard(c, b, x, top + S.water + 9, e.id === this.selected);
    c.restore();
  }

  private tentacle(c: Ctx, cx: number, top: number, sx: number, sy: number, frame: number) {
    const im = this.img.tentacle;
    if (!im) return;
    c.save();
    c.translate(cx, top + 104);
    c.scale(sx, sy);
    c.drawImage(im, frame * 80, 0, 80, 104, -40, -104, 80, 104);
    c.restore();
  }

  private cargo(c: Ctx, b: WorldBoat, S: (typeof SZ)[BoatSize], left: number, top: number) {
    if (b.side === "long") {
      const im = this.img[produceOf(b.symbol)];
      if (im) c.drawImage(im, 32, 32, 64, 64, left + S.cargo[0] - 30, top + S.cargo[1] - 44, 60, 60);
      return;
    }
    c.font = `400 7px ${this.fonts.pixel}`;
    const crate = (x: number, bottom: number, bg: string) => {
      const w = Math.ceil(c.measureText("IOU").width) + 8, h = 15;
      c.fillStyle = "#2a2018";
      c.fillRect(x, bottom - h, w, h);
      c.fillStyle = bg;
      c.fillRect(x + 2, bottom - h + 2, w - 4, h - 4);
      c.fillStyle = "#2a2018";
      c.textBaseline = "middle";
      c.fillText("IOU", x + 4, bottom - h / 2 + 0.5);
      return w;
    };
    const x = left + S.cargo[0] - 22, bottom = top + S.cargo[1] - 17 + 19;
    const w1 = crate(x, bottom, "#c4844c");
    crate(x + w1 + 1, bottom - 4, "#a86a3a");
  }

  /** The ticker on a flag at the masthead, flying in its own market's wind. */
  private flag(c: Ctx, symbol: string, x: number, y: number, wind: WindLevel, t: number) {
    c.fillStyle = "#161c2e";
    c.fillRect(x - 1, y - 1, 4, 20);
    c.fillStyle = "#7a5230";
    c.fillRect(x, y, 2, 18);
    c.font = `400 9px ${this.fonts.pixel}`;
    const w = Math.ceil(c.measureText(symbol).width) + 11, h = 13;
    c.save();
    c.translate(x + 2, y + h / 2);
    if (wind === "calm") {
      c.rotate((72 * Math.PI) / 180);
      c.scale(0.85, 1);
    } else {
      const deg = wind === "breeze" ? 6 * swing(t, 1300) : wind === "strong" ? -6 * swing(t, 450) : 8 - 18 * swing(t, 200);
      c.transform(1, Math.tan((deg * Math.PI) / 180), 0, 1, 0, 0);
    }
    const cloth = (grow: number) => {
      c.beginPath();
      if (wind === "gale") {
        // A torn edge.
        c.moveTo(-grow, -h / 2 - grow);
        c.lineTo(w + grow, -h / 2 - grow);
        c.lineTo(w * 0.86, -h / 2 + h * 0.24);
        c.lineTo(w + grow, -h / 2 + h * 0.44);
        c.lineTo(w * 0.84, -h / 2 + h * 0.7);
        c.lineTo(w + grow, h / 2 + grow);
        c.lineTo(-grow, h / 2 + grow);
      } else {
        c.moveTo(-grow, -h / 2 - grow);
        c.lineTo(w + grow, -h / 2 - grow);
        c.lineTo(w - 5, 0);
        c.lineTo(w + grow, h / 2 + grow);
        c.lineTo(-grow, h / 2 + grow);
      }
      c.closePath();
      c.fill();
    };
    c.fillStyle = "#161c2e";
    cloth(1);
    c.fillStyle = "#fff6e3";
    cloth(0);
    c.fillStyle = "#161c2e";
    c.textBaseline = "middle";
    c.fillText(symbol, 3, 0.5);
    c.restore();
  }

  private lantern(c: Ctx, x: number, y: number, t: number) {
    const s = 1 - 0.1 * swing(t, 1600), a = 1 - 0.4 * swing(t, 1600), cx = x + 7, cy = y + 10, r = 24 * s;
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,214,92,${(0.75 * a).toFixed(2)})`);
    g.addColorStop(0.68, "rgba(255,214,92,0)");
    c.fillStyle = g;
    c.fillRect(cx - r, cy - r, r * 2, r * 2);
    const im = this.img.lantern;
    if (im) c.drawImage(im, x, y);
  }

  private nameBoard(c: Ctx, b: WorldBoat, cx: number, top: number, sel: boolean) {
    const addr = `${b.authority.slice(0, 4)}...${b.authority.slice(-4)}`;
    const pnl = `${b.pnlPct >= 0 ? "+" : "−"}${Math.abs(b.pnlPct * 100).toFixed(1)}%`;
    c.font = `400 10px ${this.fonts.pixel}`;
    const aw = Math.ceil(c.measureText(addr).width) + 10, pw = Math.ceil(c.measureText(pnl).width) + 8, h = 14;
    const w = 9 + aw + pw + 2, x = Math.round(cx - w / 2), y = Math.round(top);
    c.fillStyle = sel ? "#f2c14e" : "#2a2018";
    c.fillRect(x, y, w, h + 4);
    c.fillStyle = HULLS[hullColour(b.authority)];
    c.fillRect(x, y, 9, h + 4);
    c.fillStyle = "#7a5230";
    c.fillRect(x + 9, y + 2, aw, h);
    c.fillStyle = "#fff6e3";
    c.fillRect(x + 9 + aw, y + 2, pw, h);
    c.textBaseline = "middle";
    c.fillText(addr, x + 14, y + 2 + h / 2 + 0.5);
    c.fillStyle = b.pnlPct >= 0 ? "#1f7a40" : "#b3261e";
    c.fillText(pnl, x + 9 + aw + 4, y + 2 + h / 2 + 0.5);
  }

  /** After a proven liquidation: the wreck afloat for 10 minutes, fading out at the end. */
  private wreck(c: Ctx, x: number, y: number, t: number, since: number) {
    const im = this.img.wreck, a = Math.min(1, since / 600, (WRECK_MS - since) / 30_000);
    if (!im || a <= 0) return;
    c.save();
    c.globalAlpha = a;
    c.drawImage(im, x - 72, y - 66 - 3 * swing(t, 3200));
    c.restore();
  }

  // ---------- whales ----------

  private placeWhales(list: { e: SeaEntry; p: Pt }[], now: number) {
    const out: (SeaWhale & { at: { x: number; y: number; bubble: boolean } })[] = [];
    const live = new Set<string>();
    for (const w of this.model.whales()) {
      if (now - w.bornAt > WHALE_UP_MS + DIVE_MS + WHALE_RIPPLE_MS) continue;
      live.add(w.id);
      let at = this.whaleAt.get(w.id);
      if (!at) {
        // Beside the nearest boat in view flying that ticker; else mid-screen in open water, with its own flag.
        const mid = this.camX + this.vw / 2;
        const near = list
          .filter(({ e }) => !e.exit && e.boat.symbol === w.symbol && krakenStage(e.boat.danger) !== "sunk" && e.slot >= 0)
          .sort((p, q) => Math.abs(p.p[0] - mid) - Math.abs(q.p[0] - mid))[0];
        if (near) {
          const S = SZ[boatSize(near.e.boat.notionalUsdc)];
          at = { x: near.p[0] - S.w / 2 + S.w * 0.92, y: Math.min(712, near.p[1] + 30), bubble: false };
        } else at = { x: mid - 80, y: laneY(2), bubble: true };
        this.whaleAt.set(w.id, at);
      }
      out.push({ ...w, at });
    }
    for (const id of this.whaleAt.keys()) if (!live.has(id)) this.whaleAt.delete(id);
    return out;
  }

  private whale(c: Ctx, w: SeaWhale, at: { x: number; y: number; bubble: boolean }, t: number, now: number) {
    const age = now - w.bornAt, [ww, hh] = this.whaleBox(w.tier), x = at.x, bottom = at.y;
    const diving = age > WHALE_UP_MS, gone = age > WHALE_UP_MS + DIVE_MS;
    // The ring of ripples, which outlasts the dive.
    const q = (t % 2400) / 2400, s = 1 + q * 0.4, fade = gone ? Math.max(0, 1 - (age - WHALE_UP_MS - DIVE_MS) / WHALE_RIPPLE_MS) : 1;
    c.strokeStyle = `rgba(233,251,255,${(0.75 * 0.85 * (1 - q) * fade).toFixed(3)})`;
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(x + ww / 2, bottom - 1, (ww / 2 + 12) * s, 13 * s, 0, 0, Math.PI * 2);
    c.stroke();
    if (gone) return;
    if (!diving) {
      c.fillStyle = "rgba(233,251,255,.6)";
      c.beginPath();
      c.ellipse(x + ww / 2, bottom, ww / 2 + 4, 7, 0, 0, Math.PI * 2);
      c.fill();
    }
    // Rising from, or diving under, the waterline.
    const rise = age < DIVE_MS ? 1 - Math.pow(1 - age / DIVE_MS, 2) : 1;
    const drop = diving ? Math.pow((age - WHALE_UP_MS) / DIVE_MS, 2) * 1.12 : 1 - rise === 0 ? 0 : (1 - rise) * 1.08;
    c.save();
    c.beginPath();
    c.rect(x - 20, bottom - hh - 80, ww + 40, hh + 80);
    c.clip();
    c.translate(0, drop * hh);
    if (w.tier === 3) {
      const im = this.img.whale3_breach, p = (t % 5500) / 5500, e = p < 0.35 ? p / 0.35 : p < 0.62 ? 1 : 1 - (p - 0.62) / 0.38;
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * e);
      if (im) c.drawImage(im, x + 12, bottom - 157 + 157 * 0.64 * (1 - ease));
    } else {
      const Z = WSZ[w.tier], fl = this.img[`whale${w.tier}_fluke`], bk = this.img[`whale${w.tier}_back`];
      if (fl) {
        c.save();
        c.translate(x + Z.fl[0] / 2, bottom);
        if (w.side === "sell") {
          const p = (t % 3000) / 3000;
          const [deg, dy] = p < 0.62 ? [0, 0] : p < 0.74 ? [40 * ((p - 0.62) / 0.12), 12 * ((p - 0.62) / 0.12)] : p < 0.84 ? [40 - 46 * ((p - 0.74) / 0.1), 12 * (1 - (p - 0.74) / 0.1)] : [-6 * (1 - (p - 0.84) / 0.16), 0];
          c.translate(0, dy);
          c.rotate((deg * Math.PI) / 180);
        } else c.translate(0, -3 * swing(t, 3000));
        c.drawImage(fl, -Z.fl[0] / 2, -Z.fl[1]);
        c.restore();
      }
      if (bk) c.drawImage(bk, x + Z.fl[0] - 6, bottom - Z.bk[1] - 3 * swing(t, 3400));
      const sp = this.img.spout;
      if (sp && (w.tier === 2 || w.side === "buy")) {
        const sc = w.side === "buy" ? 1 : 0.55, sx = x + Z.fl[0] - 6 + Z.bk[0] * 0.66, sb = bottom - (Z.bk[1] - 8);
        c.save();
        c.translate(sx, sb);
        c.scale(sc, sc);
        c.drawImage(sp, (Math.floor(t / 150) % 4) * 56, 0, 56, 84, -28, -84, 56, 84);
        c.restore();
      }
    }
    c.restore();
    if (at.bubble && !diving) this.tag(c, w.symbol, x + ww / 2, bottom - hh - 34, { bg: "#fff6e3", ink: "#161c2e", font: `400 10px ${this.fonts.pixel}`, bw: 2, h: 16, align: "center" });
  }

  // ---------- the edge and the weather ----------

  private fog(c: Ctx, t: number) {
    const x0 = this.fogX(), w = 420;
    if (x0 > this.camX + this.vw) return;
    const g = c.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, "rgba(214,226,234,0)");
    g.addColorStop(0.58, "rgba(214,226,234,.92)");
    g.addColorStop(1, "rgba(214,226,234,.92)");
    c.fillStyle = g;
    c.fillRect(x0, 0, w, SCENE_H + 400);
    c.fillStyle = "rgba(214,226,234,.92)";
    c.fillRect(x0 + w, 0, this.vw + 200, SCENE_H + 400);
    const fog = this.img.fog;
    if (fog)
      for (const [fx, fy, d, o] of [[120, 60, 9000, 0], [200, 230, 11000, -3000], [90, 400, 10000, -6000], [230, 540, 12000, -2000]])
        c.drawImage(fog, x0 + fx + 14 * swing(t, d, o), fy);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#161c2e";
    c.font = `400 17px ${this.fonts.pixel}`;
    const cx = x0 + w - 28 - 115;
    c.fillText(this.model.atEnd() ? "Edge of the known sea" : "Sailing further…", cx, 312);
    if (this.model.atEnd()) {
      c.fillStyle = "#2a3350";
      c.font = `400 13px ${this.fonts.ui}`;
      c.fillText("New boats appear here as traders are found.", cx, 336);
    }
    c.textAlign = "left";
  }

  /** Clouds and streaks in a strong wind, rain in a squall. Over everything, not scrolling. */
  private weatherOver(c: Ctx, t: number, wx: { wind: WindLevel; squall: boolean }) {
    const W = this.vw, H = this.h / this.k, windy = wx.wind === "strong" || wx.wind === "gale", gale = wx.wind === "gale";
    const fog = this.img.fog;
    if (windy && fog)
      for (const [top, dur, off, op] of [[-34, gale ? 9000 : 22000, 0, 0.92], [6, gale ? 12000 : 28000, 7000, 0.8], [-50, gale ? 9000 : 22000, 13000, 0.86]]) {
        const p = ((t + off) % dur) / dur;
        c.globalAlpha = op;
        c.drawImage(fog, -260 + p * (W * 1.1 + 260), top);
      }
    const st = this.img.streak;
    if (windy && st) {
      const off = ((t % (gale ? 700 : 1800)) / (gale ? 700 : 1800)) * 512;
      c.globalAlpha = gale ? 0.9 : 0.35;
      for (let y = 0; y < H; y += 256) for (let x = -512 + off; x < W; x += 512) c.drawImage(st, x, y);
    }
    c.globalAlpha = 1;
    const rain = this.img.rain;
    if (wx.squall) {
      c.fillStyle = "rgba(10,16,40,.3)";
      c.fillRect(0, 0, W, H);
      if (rain)
        for (const [dur, ox, oy, op] of [[500, 0, 0, 1], [800, 40, 70, 0.5]]) {
          const p = (t % dur) / dur;
          c.globalAlpha = op;
          for (let y = -256 + ((oy + p * 256) % 128); y < H; y += 128) for (let x = -128 + ((ox + p * 128) % 128); x < W; x += 128) c.drawImage(rain, x, y);
        }
      c.globalAlpha = 1;
    }
  }
}
