// The Market Day island: canvas renderer, harvest animation and camera (port of the Market Day v11 design).
// It reads a snapshot from the store each frame (getView) and never does trading maths itself.
// Add-on beats (SPEC-ADDONS.md) are played once per store event, keyed on its time:
//   opening       the crew walks from home to the toll gate and waits there while the order confirms
//   lastFill      the gate opens, goblins take the toll, bees steal the slippage, the crew walks on (or home)
//   rent visit    the rent collector walks to the storefront desk and takes (or drops) coins
//   sandbags      a worker carries a bag from home and a ring of sandbags grows around the farm
//   gutter set    a builder walks out and digs a trench from the farm to the sea
// The world is a 3000 x 1900 canvas inside a CSS-transformed div; the camera pans, zooms and rotates it.
// Overlay labels in the DOM carry data-wx / data-wy (island units) and are placed here every frame.

import { beeCount, crewOf } from "@/engine/math";
import type { FarmId } from "../farms";
import {
  DECO,
  DESK,
  FLOW,
  GATE,
  GOBP,
  GOB_HOUSES,
  HIVE,
  HOMEP,
  HOME_BACK,
  IMGS,
  LCX,
  LCY,
  MAP_H,
  MAP_W,
  PAST,
  ROT,
  SHEEP,
  SLAB,
  SPOTS,
  STAIRS,
  TREES,
  TRENCH_AVOID,
  TX0,
  TY0,
  WALKERS,
  WORLD_H,
  WORLD_W,
  ZL,
  isStair,
  lv,
  okAt,
  zAt,
} from "./world";

export interface IslandFarm {
  id: FarmId;
  x: number;
  y: number;
  colour: string;
}

/** What the island draws this frame. */
export interface IslandView {
  farms: IslandFarm[];
  /** The open position, if any. */
  position: {
    farm: FarmId;
    leverage: number;
    /** Profit after costs. */
    pnl: number;
    margin: number;
    /** 0..1: adverse move / move to the flood line (clouds 0.5, rain 0.75, washed out 1). */
    flood: number;
    hasStop: boolean;
    /** Shield (take-profit) fill 0..1, null when none is set. */
    shield: number | null;
    sandbags: number;
    funding: number;
  } | null;
  /** A farm the trade sheet is open on. */
  selected: FarmId | null;
  /** A crew on its way to the toll gate (order sent, not filled yet). */
  opening: { farm: FarmId; leverage: number; at: number } | null;
  lastFill: { farm: FarmId; kind: "open" | "close"; fee: number; slip: number; bps: number; estimate: boolean; at: number } | null;
  rentVisit: { amount: number; at: number } | null;
  lastClose: { farm: FarmId; reason: string; win: boolean; funding: number; at: number } | null;
}

type Img = HTMLImageElement | HTMLCanvasElement;
type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

interface Agent {
  pts: number[][];
  segs: number[];
  L: number;
  s: number;
  dir: 1 | -1;
  carry: boolean;
  wait: number;
  spd: number;
  lx?: number;
  face?: number;
  k?: string;
  stage?: number;
  good?: FarmId;
}

interface Flow {
  pile: number;
  farmer: Agent;
  workers: Agent[];
}

interface Receipt {
  fee: number;
  bps: number;
  slip: number;
  est: boolean;
}

interface Trip {
  id: FarmId;
  kind: "out" | "home" | "back" | "sand" | "build";
  n: number;
  a: Agent;
  lag: number;
  stage: number;
  f: Agent[];
  receipt?: Receipt;
  holding?: boolean;
  arrived?: boolean;
  wait?: number;
  next?: (() => void) | null;
  done?: boolean;
}

interface Squad {
  tr: Trip;
  a: Agent;
  ph: "go" | "wait" | "hit" | "back";
  paid?: boolean;
  coin?: boolean;
  w?: number;
  f: Agent[];
  done?: boolean;
}

interface Collector {
  amt: number;
  a: Agent;
  ph: 0 | 1 | 2;
  wait: number;
  lx?: number;
  face?: number;
  done?: boolean;
}

type Fx =
  | { k: "boom" | "coin"; x: number; y: number; t0: number }
  | { k: "lbl"; wx: number; wy: number; text: string; col: string; t0: number };

const INK = { water: "#4aa8cc", foam: "#a6dcea", gold: "#f2c14e", goldD: "#c8922a" };
const agent0 = (): Agent => ({ pts: [], segs: [], L: 0, s: 0, dir: 1, carry: false, wait: 0, spd: 0 });

export class Island {
  // --- camera ---
  cam = { x: 0, y: 0, s: 1 };
  private th = 0.32;
  private thT: number | null = null;
  private touched = false;
  private dragged = false;
  private ptrs = new Map<number, { x: number; y: number }>();
  private g: { sx: number; sy: number; cam: Island["cam"] } | null = null;
  private pz: { d: number; mx: number; my: number; cam: Island["cam"] } | null = null;
  private ar = 0;
  private fst: ReturnType<typeof setTimeout> | null = null;

  // --- render state ---
  private ctx: Ctx;
  private img: Record<string, Img> = {};
  private layers: Ctx[] | null = null;
  private proj: HTMLCanvasElement | null = null;
  private projKey: string | null = null;
  private wPat: CanvasPattern | null = null;
  private foamC: HTMLCanvasElement | null = null;
  /** Gutter trench path per farm, ground px: farm to the nearest sea tile. */
  private TR: Partial<Record<FarmId, number[][]>> = {};
  private parts: { x: number; y: number; vx: number; vy: number; life: number; col: string }[] = [];
  private fx: Fx[] = [];
  private flows: Partial<Record<FarmId, Flow>> = {};
  private shop = { stock: {} as Partial<Record<FarmId, number>>, cust: [] as Agent[], spawn: 800 };
  private trips: Trip[] = [];
  private gobs: Squad[] = [];
  private coll: Collector[] = [];
  private bees: { k: number; t0: number; tx: number; ty: number }[] = [];
  private bolts: { pts: Pt[]; t0: number }[] = [];
  private rings: Partial<Record<FarmId, number>> = {};
  private trench: Partial<Record<FarmId, { prog: number; dig: boolean }>> = {};
  private gateOpen = 0;
  private flashL = 0;
  private shHit: { t0: number; col: string } | null = null;
  private flash = 0;
  private lastT = 0;
  private lastFrame = 0;
  private raf = 0;
  private clouds = [
    [0, 200, 1.1],
    [0.22, 720, 0.8],
    [0.45, 420, 1.3],
    [0.63, 1080, 0.9],
    [0.82, 560, 1],
  ];
  /** Store events already played (keyed on their time) and the last position seen. */
  private seen = { opening: 0, fill: 0, visit: 0, close: 0, sandbags: 0, init: false };
  private lastPos: IslandView["position"] = null;
  private disposed = false;
  private readonly off: (() => void)[] = [];

  constructor(
    private readonly vp: HTMLElement,
    private readonly world: HTMLElement,
    canvas: HTMLCanvasElement,
    private readonly overlay: HTMLElement,
    private readonly getView: () => IslandView,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.loadImages();
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener));
    };
    on(vp, "pointerdown", this.onPointerDown);
    on(window, "pointermove", this.onMove);
    on(window, "pointerup", this.onUp);
    on(window, "pointercancel", this.onUp);
    on(window, "resize", this.onResize);
    on(window, "keydown", this.onKey);
    on(vp, "wheel", this.onWheel, { passive: false });
    on(vp, "dblclick", this.onDbl);
    const ro = new ResizeObserver(() => this.onResize());
    ro.observe(vp);
    this.off.push(() => ro.disconnect());
    this.fitView(false);
    setTimeout(() => !this.disposed && this.onResize(), 50);
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (t - this.lastFrame < 50) return;
      this.lastFrame = t;
      this.draw(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.ar);
    if (this.fst) clearTimeout(this.fst);
    this.off.forEach((f) => f());
  }

  /** True if the last pointer gesture was a drag (so a tap on a farm should be ignored). */
  wasDrag() {
    return this.dragged;
  }

  private aff(z = 0): [number, number, number, number, number, number] {
    const co = Math.cos(this.th), si = Math.sin(this.th), a = 0.86 * co, c = -0.86 * si, b = 0.6 * si, d = 0.6 * co;
    return [a, b, c, d, WORLD_W / 2 - a * LCX - c * LCY, WORLD_H / 2 + 40 - b * LCX - d * LCY - z];
  }
  /** Ground px (and height) → world canvas px. */
  P(gx: number, gy: number, z = 0): Pt {
    const [a, b, c, d, e, f] = this.aff(z);
    return [a * gx + c * gy + e, b * gx + d * gy + f];
  }
  private depth(gx: number, gy: number) {
    const co = Math.cos(this.th), si = Math.sin(this.th);
    return (gx - LCX) * si + (gy - LCY) * co;
  }
  /** Island units → world canvas px, standing on the ground. */
  ground(x: number, y: number): Pt {
    return this.P(x * 4, y * 4, zAt(x * 4, y * 4));
  }
  private onGround(x: number, y: number): Pt {
    return this.P(x, y, zAt(x, y));
  }

  // ---------- camera ----------
  private clampS(s: number) {
    return Math.min(4, Math.max(0.25, s));
  }
  private clampCam(c: Island["cam"]) {
    const vw = window.innerWidth, vh = window.innerHeight, s = this.clampS(c.s);
    return {
      s,
      x: Math.min(vw * 0.5 - 100 * s, Math.max(vw * 0.5 - (WORLD_W - 100) * s, c.x)),
      y: Math.min(vh * 0.5 - 60 * s, Math.max(vh * 0.5 - (WORLD_H - 30) * s, c.y)),
    };
  }
  private setCam(c: Island["cam"]) {
    this.cam = this.clampCam(c);
    this.world.style.transform = `translate3d(${this.cam.x}px,${this.cam.y}px,0) scale(${this.cam.s})`;
    this.positionOverlays();
  }
  private animateTo(tgt: Island["cam"], ms = 450) {
    cancelAnimationFrame(this.ar);
    const from = { ...this.cam }, to = this.clampCam(tgt), t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      this.setCam({ s: from.s + (to.s - from.s) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      if (k < 1) this.ar = requestAnimationFrame(step);
    };
    this.ar = requestAnimationFrame(step);
  }
  zoomBy(f: number, px = window.innerWidth / 2, py = window.innerHeight / 2, ms = 220) {
    this.touched = true;
    const c = this.cam, s = this.clampS(c.s * f), wx = (px - c.x) / c.s, wy = (py - c.y) / c.s;
    this.animateTo({ s, x: px - wx * s, y: py - wy * s }, ms);
  }
  rotBy(d: number) {
    this.thT = Math.max(-ROT, Math.min(ROT, (this.thT ?? this.th) + d));
  }
  /** Space the bottom HUD takes, from elements marked data-hudb. */
  private hudBottom(fallback: number) {
    let top = Infinity;
    document.querySelectorAll("[data-hudb]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    });
    return top === Infinity ? fallback : Math.max(0, window.innerHeight - top) + 8;
  }
  /** Whole island in view (phones: the main island, home and gate at the edge). */
  fitView(anim: boolean) {
    const vw = window.innerWidth, vh = window.innerHeight, narrow = vw < 720;
    let mx = 1e9, my = 1e9, Mx = -1e9, My = -1e9;
    for (let ty = TY0; ty < TY0 + MAP_H; ty++)
      for (let tx = TX0; tx < TX0 + MAP_W; tx++)
        if (lv(tx, ty) >= 0) {
          const q = this.P(tx * 64 + 32, ty * 64 + 32, 0);
          mx = Math.min(mx, q[0]);
          Mx = Math.max(Mx, q[0]);
          my = Math.min(my, q[1]);
          My = Math.max(My, q[1]);
        }
    const r = narrow ? [mx + (Mx - mx) * 0.18, my + (My - my) * 0.22, Mx - (Mx - mx) * 0.12, My] : [mx - 10, my - 150, Mx + 10, My + 60];
    const hp = !!this.getView().position;
    const top = narrow ? 128 : 76, bot = this.hudBottom(narrow ? (hp ? 170 : 100) : hp ? 224 : 120), left = narrow ? 12 : 68;
    const aw = vw - left - 12, ah = Math.max(100, vh - top - bot);
    const s = Math.min(aw / (r[2] - r[0]), ah / (r[3] - r[1]));
    const tgt = { s, x: left + (aw - (r[2] - r[0]) * s) / 2 - r[0] * s, y: top + (ah - (r[3] - r[1]) * s) / 2 - r[1] * s };
    if (anim) this.animateTo(tgt, 500);
    else this.setCam(tgt);
  }
  /** Bring a farm into view: beside the sheet when it is open, above the HUD otherwise. */
  focusFarm(x: number, y: number, sheetOpen: boolean) {
    this.touched = true;
    if (this.fst) clearTimeout(this.fst);
    this.fst = setTimeout(() => {
      const vw = window.innerWidth, vh = window.innerHeight, narrow = vw < 720;
      const q0 = this.ground(x, y), wx = q0[0], wy = q0[1] - 60, sc = Math.max(this.cam.s, narrow ? 0.8 : 0.95);
      const top = narrow ? 128 : 76;
      let cx = vw / 2, cy = vh / 2, s2 = sc;
      if (sheetOpen) {
        cx = narrow ? vw / 2 : (vw - 400) / 2 + 34;
        cy = narrow ? vh * 0.17 : (top + vh) / 2;
      } else {
        const bot = Math.max(top + 120, vh - this.hudBottom(narrow ? 170 : 224));
        cy = (top + bot) / 2;
        s2 = Math.max(0.35, Math.min(sc, (bot - top) / 330));
      }
      this.animateTo({ s: s2, x: cx - wx * s2, y: cy - wy * s2 });
    }, 40);
  }
  /** Bring the toll gate into view (a trade is starting or ending). */
  focusGate() {
    const q = this.P(GATE[0] + 120, GATE[1], zAt(GATE[0], GATE[1])), s = this.clampS(Math.max(this.cam.s, 0.75));
    this.touched = true;
    this.animateTo({ s, x: window.innerWidth / 2 - q[0] * s, y: window.innerHeight * 0.5 - q[1] * s }, 550);
  }
  private onResize = () => {
    if (!this.touched) this.fitView(false);
    else this.setCam(this.cam);
  };

  /** Place DOM labels (data-wx / data-wy in island units) and hit areas (data-hx / data-hy in ground px). */
  positionOverlays() {
    const vw = window.innerWidth, vh = window.innerHeight, c = this.cam;
    const k = Math.max(0.55, Math.min(1, c.s / 0.9)), compact = c.s < 0.6;
    this.overlay.querySelectorAll<HTMLElement>("[data-wx]").forEach((el) => {
      if (el.dataset.minor) el.style.visibility = compact ? "hidden" : "visible";
      const q = this.ground(+el.dataset.wx!, +el.dataset.wy!);
      const sx = c.x + q[0] * c.s, sy = c.y + (q[1] + (+(el.dataset.oy ?? 0) || 0)) * c.s;
      const kk = el.dataset.clamp ? 1 : k, w = el.offsetWidth * kk, h = el.offsetHeight * kk;
      let l = sx - w / 2, t = el.dataset.anchor === "bottom" ? sy - h : sy;
      if (el.dataset.clamp) {
        l = Math.max(64, Math.min(vw - w - 8, l));
        t = Math.max(70, Math.min(vh - h - 8, t));
      }
      el.style.transformOrigin = "0 0";
      el.style.transform = `translate(${Math.round(l)}px,${Math.round(t)}px) scale(${kk})`;
    });
    this.world.querySelectorAll<HTMLElement>("[data-hx]").forEach((el) => {
      const gx = +el.dataset.hx!, gy = +el.dataset.hy!, q = this.P(gx, gy, zAt(gx, gy));
      el.style.left = `${Math.round(q[0] - el.offsetWidth / 2)}px`;
      el.style.top = `${Math.round(q[1] - el.offsetHeight + 10)}px`;
    });
  }

  // ---------- input ----------
  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cancelAnimationFrame(this.ar);
    if (this.ptrs.size === 1) {
      this.dragged = false;
      this.g = { sx: e.clientX, sy: e.clientY, cam: { ...this.cam } };
    } else if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      this.pz = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, cam: { ...this.cam } };
      this.dragged = true;
      this.touched = true;
    }
  };
  private onMove = (e: PointerEvent) => {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.ptrs.size === 1 && this.g) {
      const dx = e.clientX - this.g.sx, dy = e.clientY - this.g.sy;
      if (!this.dragged && Math.hypot(dx, dy) > 6) {
        this.dragged = true;
        this.touched = true;
        this.vp.style.cursor = "grabbing";
      }
      if (this.dragged) this.setCam({ ...this.g.cam, x: this.g.cam.x + dx, y: this.g.cam.y + dy });
    } else if (this.ptrs.size >= 2 && this.pz) {
      const [a, b] = [...this.ptrs.values()], c = this.pz.cam;
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const s = this.clampS((c.s * d) / this.pz.d), wx = (this.pz.mx - c.x) / c.s, wy = (this.pz.my - c.y) / c.s;
      this.setCam({ s, x: mx - wx * s, y: my - wy * s });
    }
  };
  private onUp = (e: PointerEvent) => {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size === 1) {
      const [a] = [...this.ptrs.values()];
      this.g = { sx: a.x, sy: a.y, cam: { ...this.cam } };
      this.pz = null;
    }
    if (this.ptrs.size === 0) {
      this.g = null;
      this.pz = null;
      this.vp.style.cursor = "grab";
    }
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.touched = true;
    const trackpadPan = !e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || !Number.isInteger(e.deltaY));
    if (trackpadPan) {
      this.setCam({ ...this.cam, x: this.cam.x - e.deltaX, y: this.cam.y - e.deltaY });
      return;
    }
    const k = e.ctrlKey ? 0.012 : 0.0016;
    cancelAnimationFrame(this.ar);
    const c = this.cam, s = this.clampS(c.s * Math.exp(-e.deltaY * k)), wx = (e.clientX - c.x) / c.s, wy = (e.clientY - c.y) / c.s;
    this.setCam({ s, x: e.clientX - wx * s, y: e.clientY - wy * s });
  };
  private onDbl = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest?.("[data-hit]")) return;
    this.zoomBy(1.6, e.clientX, e.clientY, 300);
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
    if (e.key === "q" || e.key === "Q" || e.key === "[") this.rotBy(-0.35);
    else if (e.key === "e" || e.key === "E" || e.key === "]") this.rotBy(0.35);
    else if (e.key === "+" || e.key === "=") this.zoomBy(1.3);
    else if (e.key === "-" || e.key === "_") this.zoomBy(1 / 1.3);
    else if (e.key === "0") this.fitView(true);
    else if (e.key.startsWith("Arrow")) {
      const d = 70, dx = e.key === "ArrowLeft" ? d : e.key === "ArrowRight" ? -d : 0, dy = e.key === "ArrowUp" ? d : e.key === "ArrowDown" ? -d : 0;
      this.touched = true;
      this.animateTo({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }, 150);
      e.preventDefault();
    }
  };

  // ---------- effects ----------
  /** Particles over a farm when a trade ends; a splash and blue screen tint for a flood. */
  private burst(farm: IslandFarm, kind: "flood" | "win" | "loss") {
    const q = this.ground(farm.x, farm.y);
    if (kind === "flood") {
      this.fx.push({ k: "boom", x: q[0], y: q[1], t0: performance.now() });
      this.flash = 30;
    }
    for (let i = 0; i < 22; i++) {
      const col = kind === "flood" ? (i % 2 ? INK.water : INK.foam) : kind === "loss" ? (i % 2 ? "#9a8f80" : "#c9bfae") : i % 2 ? INK.gold : INK.goldD;
      this.parts.push({ x: q[0] / 4 + Math.random() * 16 - 8, y: (q[1] - 60) / 4, vx: (Math.random() - 0.5) * 2.2, vy: -1.6 - Math.random() * 2, life: 24 + Math.random() * 16, col });
    }
  }
  private coinAt(x: number, y: number) {
    const q = this.onGround(x, y);
    this.fx.push({ k: "coin", x: q[0], y: q[1], t0: performance.now() });
  }
  private label(wx: number, wy: number, text: string, col: string) {
    this.fx.push({ k: "lbl", wx, wy, text, col, t0: performance.now() });
  }

  // ---------- store events → beats ----------
  private syncEvents(view: IslandView) {
    const S = this.seen, pos = view.position;
    if (!S.init) {
      // First frame (page load): adopt what is there without replaying old beats.
      S.init = true;
      S.opening = view.opening?.at ?? 0;
      S.fill = view.lastFill?.at ?? 0;
      S.visit = view.rentVisit?.at ?? 0;
      S.close = view.lastClose?.at ?? 0;
      S.sandbags = pos?.sandbags ?? 0;
      if (pos?.sandbags) this.rings[pos.farm] = 1;
      this.lastPos = pos;
      return;
    }
    // A crew sets off for the gate.
    if (view.opening && view.opening.at !== S.opening) {
      S.opening = view.opening.at;
      this.mkTrip(view.opening.farm, "out", HOMEP, crewOf(view.opening.leverage));
      this.focusGate();
    }
    // The order went through (or not) at the gate.
    const fill = view.lastFill;
    if (fill && fill.at !== S.fill) {
      S.fill = fill.at;
      const receipt = { fee: fill.fee, bps: Math.max(0, fill.bps), slip: fill.slip, est: fill.estimate };
      if (fill.kind === "open") {
        const tr = this.trips.find((x) => x.kind === "out" && x.id === fill.farm && !x.receipt);
        if (tr) {
          tr.receipt = receipt;
          if (tr.holding) {
            tr.holding = false;
            this.gateBeat(tr);
          }
        }
      } else {
        const lev = this.lastPos?.leverage ?? 1;
        const tr = this.mkTrip(fill.farm, "home", [...PAST[fill.farm]].reverse(), crewOf(lev));
        tr.receipt = receipt;
      }
    }
    // Rejected or failed before a fill: the crew turns round, no toll.
    if (!view.opening && !pos) {
      for (const tr of this.trips)
        if (tr.kind === "out" && !tr.receipt) {
          const sq = this.gobs.find((x) => x.tr === tr);
          if (sq) {
            sq.ph = "back";
            sq.coin = false;
          }
          const q = this.tripPos(tr, 0);
          tr.kind = "back";
          tr.holding = false;
          tr.wait = 0;
          this.newLeg(tr, [q, [-250, 690], [-466, 650]]);
        }
    }
    // Rent collector.
    if (view.rentVisit && view.rentVisit.at !== S.visit) {
      S.visit = view.rentVisit.at;
      this.rentVisit(view.rentVisit.amount);
    }
    // Sandbags.
    if (pos && pos.sandbags > S.sandbags + 1e-9) this.mkTrip(pos.farm, "sand", [...HOMEP, ...PAST[pos.farm]], 1);
    S.sandbags = pos?.sandbags ?? 0;
    // The farm closed.
    const was = this.lastPos;
    if (was && (!pos || pos.farm !== was.farm)) {
      const lc = view.lastClose;
      const farm = view.farms.find((f) => f.id === was.farm);
      if (lc && lc.at !== S.close) {
        S.close = lc.at;
        if (farm) this.burst(farm, lc.reason === "liquidated" ? "flood" : lc.win ? "win" : "loss");
        if (lc.reason === "bell" && farm) this.shHit = { t0: performance.now(), col: farm.colour };
        const lastRent = lc.funding - was.funding;
        if (Math.abs(lastRent) > 1e-9) this.rentVisit(lastRent);
      }
      this.clearFlow(was.farm);
      this.rings[was.farm] = 0;
      delete this.trench[was.farm];
      this.trips = this.trips.filter((tr) => !(tr.id === was.farm && (tr.kind === "out" || tr.kind === "sand" || tr.kind === "build")));
    }
    this.lastPos = pos;
  }

  // ---------- trips: toll gate, goblins, bees, sandbags, builder ----------
  private mkTrip(id: FarmId, kind: Trip["kind"], pts: number[][], n: number) {
    const tr: Trip = { id, kind, n, a: this.mkAgent(pts, 0.12), lag: 34, stage: 0, f: [] };
    this.trips.push(tr);
    if (kind === "out" || kind === "home") this.gobs.push({ tr, a: this.mkAgent(GOBP, 0.3), ph: "go", f: [] });
    return tr;
  }
  private newLeg(tr: Trip, pts: number[][]) {
    tr.a = this.mkAgent(pts, tr.a.spd);
    tr.arrived = false;
  }
  private tripPos(tr: Trip, k: number): Pt {
    const a = tr.a;
    return this.at({ ...a, s: Math.max(0, Math.min(a.L, a.s - k * tr.lag)) });
  }
  private rentVisit(amt: number) {
    this.coll.push({ amt, a: this.mkAgent(DESK, 0.09), ph: 0, wait: 0 });
  }
  private stepTrips(dt: number) {
    for (const tr of this.trips) {
      if ((tr.wait ?? 0) > 0) {
        tr.wait! -= dt;
        if (tr.wait! <= 0 && tr.next) {
          const f = tr.next;
          tr.next = null;
          f();
        }
        continue;
      }
      if (tr.holding) continue;
      const a = tr.a, end = a.L + tr.lag * (tr.n - 1);
      if (a.s < end) {
        a.s = Math.min(end, a.s + a.spd * dt);
        continue;
      }
      if (!tr.arrived) {
        tr.arrived = true;
        this.tripArrive(tr);
      }
    }
    this.trips = this.trips.filter((tr) => !tr.done);
    for (const co of this.coll) {
      if (co.wait > 0) {
        co.wait -= dt;
        if (co.wait <= 0) co.ph = 2;
        continue;
      }
      if (co.ph === 0) {
        co.a.s += co.a.spd * dt;
        if (co.a.s >= co.a.L) {
          co.a.s = co.a.L;
          co.ph = 1;
          co.wait = 1600;
          const D = DESK[1];
          this.coinAt(D[0] - 30, D[1]);
          const text = Math.abs(co.amt) < 0.0001 ? "0.00 rent" : co.amt >= 0 ? `−${fa(co.amt)} rent` : `+${fa(co.amt)} rebate`;
          this.label(D[0], D[1] - 20, text, co.amt >= 0 ? "#ff9a8a" : "#7fd88f");
        }
      } else if (co.ph === 2) {
        co.a.s -= co.a.spd * dt;
        if (co.a.s <= 0) co.done = true;
      }
    }
    this.coll = this.coll.filter((co) => !co.done);
    const pn = performance.now();
    this.bees = this.bees.filter((b) => pn - b.t0 < 3000);
    for (const sq of this.gobs) {
      if (sq.ph === "go") {
        sq.a.s += sq.a.spd * dt;
        if (sq.a.s >= sq.a.L) {
          sq.a.s = sq.a.L;
          sq.ph = "wait";
        }
      }
      if (sq.ph === "wait" && sq.paid) {
        sq.ph = "hit";
        sq.w = 800;
      } else if (sq.ph === "hit") {
        sq.w! -= dt;
        if (sq.w! <= 0) {
          sq.ph = "back";
          sq.coin = true;
        }
      } else if (sq.ph === "back") {
        sq.a.s -= sq.a.spd * dt;
        if (sq.a.s <= 0) sq.done = true;
      }
    }
    this.gobs = this.gobs.filter((sq) => !sq.done);
  }
  private tripArrive(tr: Trip) {
    if (tr.kind === "out") {
      if (tr.stage === 0) {
        if (tr.receipt) this.gateBeat(tr);
        else tr.holding = true; // wait at the gate for the fill
      } else tr.done = true;
    } else if (tr.kind === "home") {
      if (tr.stage === 0) this.gateBeat(tr);
      else tr.done = true;
    } else if (tr.kind === "sand") {
      tr.done = true;
      this.rings[tr.id] = Math.min(3, (this.rings[tr.id] ?? 0) + 1);
    } else if (tr.kind === "build") {
      tr.done = true;
      const tn = this.trench[tr.id];
      if (tn) tn.dig = true;
    } else tr.done = true;
  }
  /** At the gate: it opens, goblins take the toll, bees take the slippage, then the crew walks on. */
  private gateBeat(tr: Trip) {
    const r = tr.receipt ?? { fee: 0, bps: 0, slip: 0, est: false }, home = tr.kind === "home";
    this.gateOpen = performance.now() + 3200;
    this.coinAt(GATE[0] - 24, GATE[1]);
    if (r.fee > 0) this.label(GATE[0], GATE[1] - 30, `${r.est ? "~" : ""}−${fa(r.fee)} toll`, "#ffb3a6");
    const nb = beeCount(r.bps);
    const sq = this.gobs.find((x) => x.tr === tr);
    if (sq) sq.paid = true;
    if (nb && r.slip > 0) {
      const t0 = performance.now() + 200;
      for (let k = 0; k < nb * 5; k++) this.bees.push({ k, t0: t0 + k * 45, tx: GATE[0] + 70, ty: GATE[1] });
      setTimeout(() => this.label(GATE[0] + 110, GATE[1] + 60, `−${fa(r.slip)} bees`, "#ffe38a"), 1100);
    }
    tr.wait = nb ? 2500 : 1100;
    tr.next = () => {
      tr.stage = 1;
      this.newLeg(tr, home ? HOME_BACK : [[-110, 690], ...PAST[tr.id]]);
    };
  }
  private syncTrench(pos: IslandView["position"], dt: number) {
    for (const id of Object.keys(this.trench) as FarmId[])
      if (!pos || pos.farm !== id || !pos.hasStop) {
        delete this.trench[id];
        this.trips = this.trips.filter((tr) => !(tr.id === id && tr.kind === "build"));
      }
    if (!pos) return;
    const id = pos.farm;
    if (pos.hasStop && !this.trench[id] && !this.trips.some((tr) => tr.id === id && tr.kind === "out")) {
      this.trench[id] = { prog: 0, dig: false };
      this.mkTrip(id, "build", [...HOMEP, ...PAST[id]], 1);
    }
    const tn = this.trench[id];
    if (tn?.dig) tn.prog = Math.min(1, tn.prog + dt / 6500);
  }

  // ---------- harvest → storefront ----------
  private mkAgent(pts: number[][], spd: number): Agent {
    const segs: number[] = [];
    let L = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      segs.push(d);
      L += d;
    }
    return { ...agent0(), pts, segs, L, spd };
  }
  private at(a: Agent): Pt {
    let s = Math.max(0, Math.min(a.L, a.s));
    for (let i = 0; i < a.segs.length; i++) {
      if (s <= a.segs[i] || i === a.segs.length - 1) {
        const k = a.segs[i] ? Math.min(1, s / a.segs[i]) : 0, p = a.pts[i], q = a.pts[i + 1];
        return [Math.round(p[0] + (q[0] - p[0]) * k), Math.round(p[1] + (q[1] - p[1]) * k)];
      }
      s -= a.segs[i];
    }
    return a.pts[0] as Pt;
  }
  /** The harvest starts once the crew has walked through the gate to the farm. */
  private syncFlows(pos: IslandView["position"]) {
    if (pos && !this.flows[pos.farm] && !this.trips.some((tr) => tr.id === pos.farm && tr.kind === "out")) {
      const F = FLOW[pos.farm], nW = crewOf(pos.leverage);
      const farmer = this.mkAgent([F.crop, ...(F.via ?? []), F.pile], 0.012);
      const workers = Array.from({ length: nW }, (_, i) => {
        const w = this.mkAgent([F.pile, ...F.route], 0.014);
        w.s = w.L * (0.3 + i * 0.3);
        w.dir = -1;
        return w;
      });
      this.flows[pos.farm] = { pile: 1, farmer, workers };
    }
    for (const id of Object.keys(this.flows) as FarmId[]) if (pos?.farm !== id) this.clearFlow(id);
  }
  private clearFlow(id: FarmId) {
    delete this.flows[id];
    if (this.shop.stock[id]) this.shop.stock[id] = 0;
  }
  private stepFlow(dt: number, open: boolean, mood: number) {
    const stock = this.shop.stock;
    for (const id of Object.keys(this.flows) as FarmId[]) {
      const f = this.flows[id]!;
      for (const a of [f.farmer, ...f.workers]) {
        if (a.wait > 0) {
          a.wait -= dt;
          continue;
        }
        a.s += a.dir * a.spd * dt * (a.carry ? 0.8 : 1);
        if (a === f.farmer) {
          if (a.s >= a.L) {
            a.s = a.L;
            if (f.pile < 6) {
              f.pile++;
              a.carry = false;
              a.dir = -1;
            } else a.wait = 500;
          } else if (a.s <= 0) {
            a.s = 0;
            a.carry = true;
            a.dir = 1;
            a.wait = 1000;
          }
        } else if (a.s >= a.L) {
          a.s = a.L;
          a.carry = false;
          stock[id] = Math.min(6, (stock[id] ?? 0) + 1);
          a.dir = -1;
          a.wait = 300;
        } else if (a.s <= 0) {
          a.s = 0;
          if (f.pile > 0) {
            f.pile--;
            a.carry = true;
            a.dir = 1;
            a.wait = 300;
          } else a.wait = 400;
        }
      }
    }
    const sh = this.shop;
    sh.spawn -= dt;
    if (open && sh.spawn <= 0 && sh.cust.length < 5) {
      const cu = this.mkAgent(
        [
          [392, 278],
          [244, 279],
          [96, 276],
        ],
        0.011,
      );
      cu.k = ["pR", "pP", "pY"][Math.floor(Math.random() * 3)];
      cu.stage = 0;
      sh.cust.push(cu);
      sh.spawn = 2600 / Math.max(0.4, 1 + mood);
    }
    for (const cu of sh.cust) {
      if (cu.wait > 0) {
        cu.wait -= dt;
        if (cu.wait <= 0 && cu.stage === 1) this.buy(cu);
        continue;
      }
      cu.s += cu.spd * dt * (cu.stage === 2 && !cu.carry ? 1.3 : 1);
      if (cu.stage === 0 && cu.s >= cu.segs[0]) {
        cu.s = cu.segs[0];
        cu.stage = 1;
        cu.wait = 700;
      }
    }
    sh.cust = sh.cust.filter((cu) => cu.s < cu.L);
  }
  private buy(cu: Agent) {
    cu.stage = 2;
    const st = this.shop.stock;
    let best: FarmId | null = null;
    for (const id of Object.keys(st) as FarmId[]) if (st[id]! > 0 && (!best || st[id]! > st[best]!)) best = id;
    if (!best) return;
    st[best]!--;
    cu.carry = true;
    cu.good = best;
    const q = this.P(976, 1100, 0);
    this.fx.push({ k: "coin", x: q[0], y: q[1], t0: performance.now() });
  }

  // ---------- images and terrain ----------
  private loadImages() {
    let left = IMGS.length;
    for (const k of IMGS) {
      const im = new Image();
      im.onload = im.onerror = () => {
        if (im.naturalWidth) this.img[k] = im;
        if (--left === 0 && !this.disposed) {
          this.mkTints();
          this.buildBg();
        }
      };
      im.src = `/assets/ts/${k}.png`;
    }
  }
  private mkTints() {
    const tint = (k: string, col: string, a: number, out: string) => {
      const im = this.img[k];
      if (!im) return;
      const cv = document.createElement("canvas");
      cv.width = im.width;
      cv.height = im.height;
      const x = cv.getContext("2d")!;
      x.drawImage(im, 0, 0);
      x.globalCompositeOperation = "source-atop";
      x.globalAlpha = a;
      x.fillStyle = col;
      x.fillRect(0, 0, cv.width, cv.height);
      this.img[out] = cv;
    };
    tint("pP", "#2a2018", 0.25, "coll");
    tint("tree", "#f2c84b", 0.42, "treeY");
    tint("tree", "#e0782e", 0.36, "treeO");
  }
  /** One flat canvas per terrain level; buildProj extrudes them for the current rotation. */
  private buildBg() {
    const LW = MAP_W * 64, LH = MAP_H * 64, X0 = TX0, X1 = TX0 + MAP_W, Y0 = TY0, Y1 = TY0 + MAP_H;
    const LY = (this.layers = [0, 1, 2, 3].map(() => {
      const k = document.createElement("canvas");
      k.width = LW;
      k.height = LH;
      const x = k.getContext("2d")!;
      x.imageSmoothingEnabled = false;
      x.translate(-X0 * 64, -Y0 * 64);
      return x;
    }));
    this.projKey = null;
    const E = this.img.elev, SH = this.img.shadow2 ?? this.img.shadow;
    const idx = (m: (x: number, y: number) => boolean, x: number, y: number) => {
      const N = m(x, y - 1), S = m(x, y + 1), W = m(x - 1, y), Ee = m(x + 1, y);
      return [W && Ee ? 1 : Ee ? 0 : W ? 2 : 3, N && S ? 1 : S ? 0 : N ? 2 : 3];
    };
    const TS = [this.img.t5, this.img.t1, this.img.t2, this.img.t4];
    for (let L = 0; L <= 3; L++) {
      const c = LY[L];
      const m = (x: number, y: number) => lv(x, y) >= L, T = TS[L] ?? this.img.t1;
      if (!T) continue;
      if (L === 0) {
        for (let y = Y0; y < Y1; y++)
          for (let x = X0; x < X1; x++)
            if (m(x, y)) {
              const [cx, cy] = idx(m, x, y);
              c.drawImage(T, cx * 64, cy * 64, 64, 64, x * 64, y * 64, 64, 64);
            }
        continue;
      }
      if (SH) {
        c.globalAlpha = 0.7;
        for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if (m(x, y) && !m(x, y + 1)) c.drawImage(SH, x * 64 - 64, y * 64 - 24);
        c.globalAlpha = 1;
      }
      for (let y = Y0; y < Y1; y++)
        for (let x = X0; x < X1; x++) {
          if (!m(x, y) || m(x, y + 1) || isStair(x, y + 1)) continue;
          const bl = (k: number) => m(k, y) && !m(k, y + 1) && !isStair(k, y + 1), l = bl(x - 1), r = bl(x + 1);
          const col = 5 + (l && r ? 1 : r ? 0 : l ? 2 : 3), row = lv(x, y + 1) < 0 ? 5 : 4;
          c.drawImage(T, col * 64, row * 64, 64, 64, x * 64, (y + 1) * 64, 64, 64);
        }
      for (let y = Y0; y < Y1; y++)
        for (let x = X0; x < X1; x++)
          if (m(x, y)) {
            const [cx, cy] = idx(m, x, y);
            c.drawImage(T, (5 + cx) * 64, cy * 64, 64, 64, x * 64, y * 64, 64, 64);
          }
      if (E)
        for (const [sx, sy] of STAIRS)
          if (lv(sx, sy - 1) === L) {
            c.drawImage(E, 192, 448, 64, 64, sx * 64, sy * 64, 64, 64);
            c.save();
            c.beginPath();
            c.rect(sx * 64 + 6, sy * 64 - 6, 52, 64);
            c.clip();
            c.globalAlpha = 0.75;
            c.drawImage(T, 64, 64, 64, 64, sx * 64, sy * 64 - 4, 64, 64);
            c.restore();
            c.fillStyle = "rgba(30,60,40,.35)";
            for (let k = 1; k < 4; k++) c.fillRect(sx * 64 + 8, sy * 64 + k * 15, 48, 3);
          }
    }
    // Foam: the beach layer blurred outwards, two rings.
    const mk = (r: number, col: string) => {
      const f = document.createElement("canvas");
      f.width = LW;
      f.height = LH;
      const x = f.getContext("2d")!;
      for (let a = 0; a < 16; a++) x.drawImage(LY[0].canvas, Math.cos((a / 16) * Math.PI * 2) * r, Math.sin((a / 16) * Math.PI * 2) * r);
      x.globalCompositeOperation = "source-in";
      x.fillStyle = col;
      x.fillRect(0, 0, LW, LH);
      return f;
    };
    const f1 = mk(26, "rgba(255,255,255,.35)"), f2 = mk(12, "#e9fbff"), fc = document.createElement("canvas");
    fc.width = LW;
    fc.height = LH;
    const fx = fc.getContext("2d")!;
    fx.drawImage(f1, 0, 0);
    fx.drawImage(f2, 0, 0);
    this.foamC = fc;
    // Gutter trenches: from each farm to the nearest sea tile, not cutting through home, the storefront or the gate.
    this.TR = {};
    for (const [id, x0, y0] of [
      ["lumber", 175, 95],
      ["meat", 140, 205],
      ["gold", 360, 80],
    ] as [FarmId, number, number][]) {
      const fxx = x0 * 4, fy = y0 * 4 + 40;
      let best: Pt | null = null, bd = 1e9;
      for (let y = Y0; y < Y1; y++)
        for (let x = X0; x < X1; x++) {
          if (lv(x, y) >= 0 || lv(x, y - 1) >= 1) continue;
          if (!([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => lv(x + dx, y + dy) >= 0)) continue;
          const cx = x * 64 + 32, cy = y * 64 + 32;
          let d = Math.hypot(cx - fxx, cy - fy);
          for (const [ox, oy] of TRENCH_AVOID) {
            const vx = cx - fxx, vy = cy - fy, L2 = vx * vx + vy * vy || 1, k = Math.max(0, Math.min(1, ((ox - fxx) * vx + (oy - fy) * vy) / L2));
            if (Math.hypot(fxx + vx * k - ox, fy + vy * k - oy) < 130) d += 5000;
          }
          if (d < bd) {
            bd = d;
            best = [cx, cy];
          }
        }
      if (!best) continue;
      bd = Math.hypot(best[0] - fxx, best[1] - fy);
      const pts: number[][] = [], n = Math.max(2, Math.round(bd / 24));
      for (let i = 0; i <= n; i++) pts.push([fxx + ((best[0] - fxx) * i) / n, fy + ((best[1] - fy) * i) / n]);
      this.TR[id] = pts;
    }
  }
  private buildProj() {
    if (!this.layers) return null;
    const key = this.th.toFixed(4);
    if (this.projKey === key && this.proj) return this.proj;
    if (!this.proj) {
      this.proj = document.createElement("canvas");
      this.proj.width = WORLD_W;
      this.proj.height = WORLD_H;
    }
    const c = this.proj.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, WORLD_W, WORLD_H);
    c.imageSmoothingEnabled = false;
    this.layers.forEach((ly, L) => {
      const top = L * ZL, bot = L === 0 ? -SLAB : (L - 1) * ZL;
      for (let z = bot; z < top; z += 3) {
        const k = (z - bot) / Math.max(1, top - bot);
        c.setTransform(...this.aff(z));
        c.filter = `brightness(${(0.42 + k * 0.25).toFixed(2)}) saturate(.8)`;
        c.drawImage(ly.canvas, TX0 * 64, TY0 * 64);
      }
      c.filter = "none";
      c.setTransform(...this.aff(top));
      c.drawImage(ly.canvas, TX0 * 64, TY0 * 64);
    });
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.projKey = key;
    return this.proj;
  }

  // ---------- sprites ----------
  private blit(c: Ctx, k: string, sx: number, sy: number, sw: number, sh: number, x: number, y: number, ax: number, ay: number, s = 1, flip = false) {
    const im = this.img[k];
    if (!im) return;
    if (!flip) {
      c.drawImage(im, sx, sy, sw, sh, Math.round(x - ax * s), Math.round(y - ay * s), Math.round(sw * s), Math.round(sh * s));
      return;
    }
    c.save();
    c.translate(Math.round(x), Math.round(y));
    c.scale(-1, 1);
    c.drawImage(im, sx, sy, sw, sh, -Math.round(ax * s), -Math.round(ay * s), Math.round(sw * s), Math.round(sh * s));
    c.restore();
  }
  private pawn(c: Ctx, k: string, row: number, fr: number, x: number, y: number, face: number) {
    this.blit(c, k, (fr % 6) * 192, row * 192, 192, 192, x, y, 96, 122, 1, face < 0);
  }
  private faceOf(a: { lx?: number; face?: number }, x: number) {
    if (a.lx != null && Math.abs(x - a.lx) > 0.01) a.face = x > a.lx ? 1 : -1;
    a.lx = x;
    return a.face ?? 1;
  }
  private good(c: Ctx, id: FarmId, x: number, y: number, s = 0.55) {
    if (id === "lumber") this.blit(c, "W", 0, 0, 128, 128, x, y, 63, 99, s);
    else if (id === "meat") this.blit(c, "M", 0, 0, 128, 128, x, y, 67, 95, s);
    else this.blit(c, "G", 0, 0, 128, 128, x, y, 69, 95, s);
  }
  private pile(c: Ctx, x: number, y: number, n: number, id: FarmId) {
    const sl = [
      [-22, 0],
      [22, 0],
      [0, 12],
      [-11, -16],
      [11, -16],
      [0, -32],
    ];
    sl.slice(0, n).forEach(([dx, dy]) => this.good(c, id, x + dx, y + dy, 0.6));
  }
  private tree(c: Ctx, x: number, y: number, o: number, t: number, v = 0) {
    this.blit(c, ["tree", "treeY", "treeO"][v % 3], (Math.floor(t / 180 + o * 2) % 4) * 192, 0, 192, 192, x, y, 96, 170);
  }
  private gateDraw(c: Ctx, open: boolean) {
    const z = zAt(GATE[0], GATE[1]), a = this.P(GATE[0], GATE[1] - 46, z), b = this.P(GATE[0], GATE[1] + 46, z);
    const post = (p: Pt) => {
      c.fillStyle = "#2a2018";
      c.fillRect(Math.round(p[0] - 9), Math.round(p[1] - 70), 18, 74);
      c.fillStyle = "#935c33";
      c.fillRect(Math.round(p[0] - 6), Math.round(p[1] - 67), 12, 68);
      c.fillStyle = "#c4844c";
      c.fillRect(Math.round(p[0] - 6), Math.round(p[1] - 67), 4, 68);
    };
    post(a);
    const pa = [a[0], a[1] - 56], pb = open ? [a[0] + 14, a[1] - 56 - 100] : [b[0], b[1] - 56];
    c.save();
    c.lineCap = "butt";
    c.strokeStyle = "#2a2018";
    c.lineWidth = 13;
    c.beginPath();
    c.moveTo(pa[0], pa[1]);
    c.lineTo(pb[0], pb[1]);
    c.stroke();
    c.lineWidth = 7;
    for (let i = 0; i < 6; i++) {
      c.strokeStyle = i % 2 ? "#fff6e3" : "#d0503a";
      c.beginPath();
      c.moveTo(pa[0] + ((pb[0] - pa[0]) * i) / 6, pa[1] + ((pb[1] - pa[1]) * i) / 6);
      c.lineTo(pa[0] + ((pb[0] - pa[0]) * (i + 1)) / 6, pa[1] + ((pb[1] - pa[1]) * (i + 1)) / 6);
      c.stroke();
    }
    c.restore();
    post(b);
    c.fillStyle = "#2a2018";
    c.fillRect(Math.round(b[0] - 36), Math.round(b[1] - 108), 72, 32);
    c.fillStyle = "#f2c14e";
    c.fillRect(Math.round(b[0] - 33), Math.round(b[1] - 105), 66, 26);
    c.fillStyle = "#2a2018";
    c.font = "700 17px Silkscreen, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("TOLL", b[0], b[1] - 91);
  }
  private bag(c: Ctx, x: number, y: number) {
    c.fillStyle = "#2a2018";
    c.fillRect(Math.round(x - 16), Math.round(y - 11), 32, 22);
    c.fillStyle = "#c9a66b";
    c.fillRect(Math.round(x - 13), Math.round(y - 8), 26, 16);
    c.fillStyle = "#8a6a3c";
    c.fillRect(Math.round(x - 2), Math.round(y - 8), 4, 16);
  }
  private ledger(c: Ctx, x: number, y: number, f: number) {
    const lx = Math.round(x + f * 16 - 10), ly = Math.round(y - 62);
    c.fillStyle = "#2a2018";
    c.fillRect(lx, ly, 20, 24);
    c.fillStyle = "#fff6e3";
    c.fillRect(lx + 3, ly + 3, 14, 18);
    c.fillStyle = "#9a3326";
    c.fillRect(lx + 5, ly + 7, 10, 2);
    c.fillRect(lx + 5, ly + 12, 10, 2);
  }
  private sandRings(c: Ctx, view: IslandView) {
    for (const f of view.farms) {
      const n = this.rings[f.id] ?? 0;
      if (!n) continue;
      const cx = f.x * 4, cy = f.y * 4 + 10, z = zAt(cx, cy);
      for (const [dz, fill] of [
        [0, "#7a5a30"],
        [9, "#d9b57a"],
      ] as const) {
        c.save();
        c.setTransform(...this.aff(z + dz));
        c.fillStyle = fill;
        c.strokeStyle = "#2a2018";
        c.lineWidth = 3;
        for (let k = 0; k < n; k++) {
          const r = 112 + k * 24, nb = Math.round((Math.PI * 2 * r) / 30);
          for (let j = 0; j < nb; j++) {
            const an = ((j + (k % 2) * 0.5) / nb) * Math.PI * 2;
            c.save();
            c.translate(cx + Math.cos(an) * r, cy + Math.sin(an) * r);
            c.rotate(an + Math.PI / 2);
            c.beginPath();
            if (c.roundRect) c.roundRect(-13, -8, 26, 16, 5);
            else c.rect(-13, -8, 26, 16);
            c.fill();
            c.stroke();
            c.restore();
          }
        }
        c.restore();
      }
    }
  }
  private path(c: Ctx, pts: number[][], k: number) {
    const n = Math.max(1, Math.round((pts.length - 1) * k));
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = pts[i], q = this.P(p[0], p[1], zAt(p[0], p[1]) + 2);
      if (i) c.lineTo(q[0], q[1]);
      else c.moveTo(q[0], q[1]);
    }
  }
  /** The flood on the ground: a pond spreading from the farm and a stream to the sea; a dug gutter drains it. */
  private groundWater(c: Ctx, view: IslandView, t: number) {
    const pos = view.position;
    for (const f of view.farms) {
      const pts = this.TR[f.id], tn = this.trench[f.id], r = pos?.farm === f.id ? pos.flood : 0;
      if (!pts) continue;
      if (tn && tn.prog > 0) {
        c.save();
        c.lineCap = "round";
        c.lineJoin = "round";
        this.path(c, pts, tn.prog);
        c.strokeStyle = "#2a2018";
        c.lineWidth = 26;
        c.stroke();
        c.strokeStyle = "#6e4425";
        c.lineWidth = 20;
        c.stroke();
        c.strokeStyle = "#3e2615";
        c.lineWidth = 10;
        c.stroke();
        if (tn.prog >= 1 && r > 0.55) {
          this.path(c, pts, 1);
          c.strokeStyle = "rgba(90,170,220,.9)";
          c.lineWidth = 9;
          c.stroke();
          c.setLineDash([10, 16]);
          c.lineDashOffset = -t / 14;
          c.strokeStyle = "#e9fbff";
          c.lineWidth = 3;
          c.stroke();
        }
        c.restore();
      }
      const k = Math.max(0, (r - 0.6) / 0.4) * (tn && tn.prog >= 1 ? 0.45 : 1);
      if (k <= 0) continue;
      const cx = f.x * 4, cy = f.y * 4 + 30, z = zAt(cx, cy) + 1, R = 50 + k * 230;
      c.save();
      c.setTransform(...this.aff(z));
      c.beginPath();
      c.ellipse(cx, cy, R, R * 0.8, 0, 0, Math.PI * 2);
      c.fillStyle = "rgba(64,140,196,.62)";
      c.fill();
      c.lineWidth = 5;
      c.strokeStyle = "rgba(233,251,255,.7)";
      c.stroke();
      for (let i = 0; i < 10; i++) {
        const ph = (t / 900 + i * 0.37) % 1, a = i * 2.4, rr = (0.2 + ((i * 37) % 70) / 100) * R;
        c.beginPath();
        c.ellipse(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8, 4 + ph * 20, (4 + ph * 20) * 0.6, 0, 0, Math.PI * 2);
        c.strokeStyle = `rgba(233,251,255,${((1 - ph) * 0.8).toFixed(2)})`;
        c.lineWidth = 2;
        c.stroke();
      }
      c.restore();
      if (!(tn && tn.prog >= 1) && k > 0.3) {
        c.save();
        c.lineCap = "round";
        c.lineJoin = "round";
        this.path(c, pts, 1);
        c.strokeStyle = "rgba(64,140,196,.65)";
        c.lineWidth = 12 + k * 40;
        c.stroke();
        c.setLineDash([14, 20]);
        c.lineDashOffset = -t / 10;
        c.strokeStyle = "rgba(233,251,255,.75)";
        c.lineWidth = 4;
        c.stroke();
        c.restore();
      }
    }
  }
  private hive(c: Ctx, x: number, y: number, t: number) {
    const L = [
      [0, -60, 20],
      [0, -44, 26],
      [0, -26, 30],
      [0, -8, 24],
    ];
    for (const [dx, dy, w] of L) {
      c.fillStyle = "#2a2018";
      c.fillRect(Math.round(x + dx - w - 3), Math.round(y + dy - 3), (w + 3) * 2, 20);
    }
    L.forEach(([dx, dy, w], i) => {
      c.fillStyle = i % 2 ? "#c8922a" : "#f2c14e";
      c.fillRect(Math.round(x + dx - w), Math.round(y + dy), w * 2, 14);
    });
    c.fillStyle = "#2a2018";
    c.fillRect(Math.round(x - 6), Math.round(y - 24), 12, 9);
    for (let i = 0; i < 3; i++) {
      const a = t / 300 + i * 2.1;
      this.bee(c, x + Math.cos(a) * 34, y - 40 + Math.sin(a * 1.3) * 16, t + i * 50);
    }
  }
  private bee(c: Ctx, x: number, y: number, t: number) {
    x = Math.round(x);
    y = Math.round(y);
    c.fillStyle = "#2a2018";
    c.fillRect(x - 6, y - 4, 12, 9);
    c.fillStyle = "#f2c14e";
    c.fillRect(x - 4, y - 2, 3, 5);
    c.fillRect(x + 1, y - 2, 3, 5);
    c.fillStyle = Math.floor(t / 60) % 2 ? "#e9fbff" : "rgba(233,251,255,.5)";
    c.fillRect(x - 3, y - 9, 6, 5);
  }
  private drawBees(c: Ctx, t: number) {
    const pn = performance.now(), H = this.P(HIVE[0], HIVE[1] - 40, zAt(...HIVE));
    for (const b of this.bees) {
      const e = pn - b.t0;
      if (e < 0) continue;
      const T = this.onGround(b.tx, b.ty);
      T[1] -= 50;
      let p: Pt;
      const wob = Math.sin(e / 90 + b.k) * 14;
      if (e < 1000) {
        const k = e / 1000;
        p = [H[0] + (T[0] - H[0]) * k + wob, H[1] + (T[1] - H[1]) * k - Math.sin(k * Math.PI) * 120];
      } else if (e < 1800) {
        const a = e / 160 + b.k;
        p = [T[0] + Math.cos(a) * (26 + (b.k % 4) * 8), T[1] + Math.sin(a) * 18];
      } else {
        const k = (e - 1800) / 1200;
        p = [T[0] + (H[0] - T[0]) * k + wob, T[1] + (H[1] - T[1]) * k - Math.sin(k * Math.PI) * 120];
      }
      this.bee(c, p[0], p[1], t + b.k * 30);
      if (e >= 1800 && b.k % 3 === 0) {
        c.fillStyle = "#f2c14e";
        c.fillRect(Math.round(p[0]) - 3, Math.round(p[1]) + 6, 6, 6);
      }
    }
  }
  private shieldAt(c: Ctx, x: number, y: number, col: string, prog: number, t: number, hit: boolean) {
    const PS = [
      [-30, -36],
      [30, -36],
      [30, 6],
      [0, 40],
      [-30, 6],
    ];
    const pathS = (dx: number, dy: number, s = 1) => {
      c.beginPath();
      PS.forEach(([px, py], i) => {
        const X2 = x + dx + px * s, Y2 = y + dy + py * s;
        if (i) c.lineTo(X2, Y2);
        else c.moveTo(X2, Y2);
      });
      c.closePath();
    };
    if (prog > 0.8 || hit) {
      pathS(0, 0, 1.25 + Math.sin(t / 150) * 0.06);
      c.fillStyle = `rgba(250,238,109,${(hit ? 0.8 : 0.35 + Math.sin(t / 150) * 0.15).toFixed(2)})`;
      c.fill();
    }
    pathS(4, 5);
    c.fillStyle = "rgba(22,28,46,.35)";
    c.fill();
    pathS(0, 0);
    c.fillStyle = col;
    c.fill();
    c.save();
    pathS(0, 0, 0.72);
    c.clip();
    c.fillStyle = "#fff6e3";
    c.fillRect(x - 40, y - 50, 80, 100);
    const fh = 74 * Math.max(0, Math.min(1, prog));
    c.fillStyle = "#f2c14e";
    c.fillRect(x - 40, y + 30 - fh, 80, fh + 10);
    c.restore();
    pathS(0, 0);
    c.lineWidth = 5;
    c.strokeStyle = "#161c2e";
    c.stroke();
  }
  /** The shield (take-profit) hovers over the storefront and fills as the price nears the target. */
  private shields(c: Ctx, view: IslandView, t: number) {
    const pos = view.position;
    const base = this.P(960, 1040, zAt(960, 1040));
    if (pos && pos.shield != null) {
      const f = view.farms.find((x) => x.id === pos.farm)!;
      const x = base[0] + 200, y = base[1] - 300 + Math.sin(t / 520) * 8;
      c.fillStyle = "rgba(22,28,46,.18)";
      c.beginPath();
      c.ellipse(x, base[1] - 60, 26, 8, 0, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.setLineDash([6, 8]);
      c.lineDashOffset = -t / 40;
      c.strokeStyle = "rgba(250,238,109,.9)";
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(x - 20, y + 50);
      c.lineTo(base[0] + 110, base[1] - 200);
      c.stroke();
      c.restore();
      c.save();
      c.translate(x, y);
      c.scale(1.45, 1.45);
      this.shieldAt(c, 0, 0, f.colour, pos.shield, t, false);
      c.restore();
    }
    if (this.shHit) {
      const e = performance.now() - this.shHit.t0;
      if (e > 1600) this.shHit = null;
      else {
        const y = base[1] - 300 - e / 10;
        c.save();
        c.globalAlpha = 1 - e / 1600;
        c.translate(base[0] + 200, y);
        c.scale(1.6, 1.6);
        this.shieldAt(c, 0, 0, this.shHit.col, 1, t, true);
        c.restore();
      }
    }
  }
  /** Storm clouds over the farm from flood 0.5, rain from 0.75; lightning, and with no gutter it can hit the lookout. */
  private storm(c: Ctx, view: IslandView, t: number) {
    const pn = performance.now(), pos = view.position;
    if (pos && pos.flood >= 0.5) {
      const r = pos.flood, f = view.farms.find((x) => x.id === pos.farm)!;
      const g = this.ground(f.x, f.y), a = Math.min(1, (r - 0.5) / 0.25), cx = g[0], cy = g[1] - 330;
      if (r >= 0.75) {
        const n = Math.round(40 + (r - 0.75) * 360);
        c.save();
        c.strokeStyle = "rgba(200,225,255,.75)";
        c.lineWidth = 3;
        c.beginPath();
        for (let i = 0; i < n; i++) {
          const x = cx + ((i * 97) % 440) - 220, y = cy + 30 + ((t * 0.9 + i * 53) % 320);
          c.moveTo(x, y);
          c.lineTo(x - 7, y + 20);
        }
        c.stroke();
        c.restore();
        if (Math.random() < 0.01 + (r - 0.75) * 0.06) {
          const toTower = !pos.hasStop && Math.random() < 0.35;
          const tg: Pt = toTower ? this.P(-640, 640, zAt(-640, 860) + 200) : [cx + (Math.random() - 0.5) * 200, g[1] - 10];
          const pts: Pt[] = [[cx + (Math.random() - 0.5) * 80, cy + 20]];
          for (let i = 1; i <= 6; i++) pts.push([pts[0][0] + ((tg[0] - pts[0][0]) * i) / 6 + (i < 6 ? (Math.random() - 0.5) * 60 : 0), pts[0][1] + ((tg[1] - pts[0][1]) * i) / 6]);
          this.bolts.push({ pts, t0: pn });
          this.flashL = 1;
        }
      }
      c.save();
      c.globalAlpha = 0.35 + a * 0.6;
      const blobs = [
        [0, 0, 70],
        [-80, 16, 52],
        [82, 14, 56],
        [-30, -36, 50],
        [38, -32, 54],
        [130, 26, 36],
        [-130, 28, 34],
      ];
      for (const [fill, gr, oy] of [
        ["#161c2e", 4, 0],
        ["#3b4256", 0, 0],
        ["#545c72", 0, -8],
      ] as const) {
        c.fillStyle = fill;
        for (const [dx, dy, rr] of blobs) {
          c.beginPath();
          c.arc(cx + dx + Math.sin(t / 900 + dx) * 4, cy + dy + oy * (dy < 10 ? 1 : 0), Math.max(1, rr + gr - (oy ? 8 : 0)), 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }
    this.bolts = this.bolts.filter((b) => pn - b.t0 < 220);
    for (const b of this.bolts) {
      c.save();
      c.lineJoin = "miter";
      c.beginPath();
      b.pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
      c.strokeStyle = "#faee6d";
      c.lineWidth = 12;
      c.stroke();
      c.strokeStyle = "#ffffff";
      c.lineWidth = 5;
      c.stroke();
      c.restore();
    }
    if (this.flashL > 0) {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = `rgba(255,255,255,${(0.22 * this.flashL).toFixed(2)})`;
      c.fillRect(0, 0, WORLD_W, WORLD_H);
      c.restore();
      this.flashL = Math.max(0, this.flashL - 0.34);
    }
  }
  private drawClouds(c: Ctx, t: number) {
    const W = WORLD_W + 700;
    for (const [o, y, s] of this.clouds) {
      const x = ((t * 0.012 * (0.7 + s * 0.3) + o * W) % W) - 340;
      const fa = Math.max(0, Math.min(1, (x - 160) / 260, (WORLD_W - 160 - x) / 260));
      if (fa <= 0) continue;
      c.save();
      c.globalAlpha = fa;
      const blobs = [
        [0, 0, 58],
        [-62, 14, 42],
        [64, 12, 46],
        [-24, -30, 40],
        [30, -26, 44],
        [104, 22, 30],
        [-104, 24, 28],
      ];
      c.fillStyle = "rgba(22,28,46,.13)";
      for (const [dx, dy, r] of blobs) {
        c.beginPath();
        c.ellipse(x + dx * s + 60, y + 170 + dy * s * 0.5, r * s, r * s * 0.5, 0, 0, Math.PI * 2);
        c.fill();
      }
      for (const [fill, grow, oy] of [
        ["#161c2e", 3, 0],
        ["#c9dbe6", 0, 0],
        ["#ffffff", 0, -7],
      ] as const) {
        c.fillStyle = fill;
        for (const [dx, dy, r] of blobs) {
          c.beginPath();
          c.arc(x + dx * s, y + dy * s + oy * (dy < 10 ? 1 : 0), Math.max(1, r * s + grow - (fill === "#ffffff" ? 6 : 0)), 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }
  }

  // ---------- frame ----------
  private draw(t: number) {
    if (this.thT != null && Math.abs(this.thT - this.th) > 0.001) {
      this.th += (this.thT - this.th) * 0.35;
      if (Math.abs(this.thT - this.th) < 0.002) this.th = this.thT;
    }
    this.positionOverlays();
    const c = this.ctx, view = this.getView();
    this.syncEvents(view);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    if (!this.wPat && this.img.wbg) this.wPat = c.createPattern(this.img.wbg, "repeat");
    c.fillStyle = this.wPat ?? "#47aba9";
    c.fillRect(0, 0, WORLD_W, WORLD_H);
    const ff = Math.floor(t / 110) % 8;
    for (const [r, x, y, o] of [
      ["r1", 70, 360, 0],
      ["r2", 2820, 560, 3],
      ["r3", 90, 1720, 5],
      ["r4", 2800, 1820, 1],
      ["r2", 1450, 70, 2],
      ["r1", 2840, 1300, 4],
      ["r3", 1000, 1860, 6],
    ] as const)
      this.blit(c, r, ((ff + o) % 8) * 128, 0, 128, 128, x, y, 64, 70);
    if (this.foamC) {
      c.save();
      c.setTransform(...this.aff(-SLAB));
      c.globalAlpha = 0.7 + Math.sin(t / 700) * 0.25;
      c.drawImage(this.foamC, TX0 * 64, TY0 * 64);
      c.restore();
    }
    const pj = this.buildProj();
    if (pj) c.drawImage(pj, 0, 0);

    const dt = Math.min(200, t - (this.lastT || t));
    this.lastT = t;
    const pos = view.position;
    this.syncFlows(pos);
    const mood = pos && pos.margin ? Math.max(-0.6, Math.min(2.5, (pos.pnl / pos.margin) * 40)) : 0;
    this.stepFlow(dt, !!pos, mood);
    this.stepTrips(dt);
    if (this.flash > 0) this.flash--;

    // Rings around the open farm (wider with sandbags) and the farm the trade sheet is on.
    for (const s of view.farms) {
      const sel = view.selected === s.id, open = pos?.farm === s.id;
      if (!sel && !open) continue;
      const z = zAt(s.x * 4, s.y * 4);
      c.save();
      c.setTransform(...this.aff(z));
      c.setLineDash([16, 12]);
      c.lineDashOffset = -t / 25;
      c.lineWidth = 7;
      c.strokeStyle = open ? "#faee6d" : "#f4ecd0";
      c.beginPath();
      const n = this.rings[s.id] ?? 0;
      c.arc(s.x * 4, s.y * 4 + 10, n ? 150 + 24 * n : 150, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    this.sandRings(c, view);
    this.syncTrench(pos, dt);
    this.groundWater(c, view, t);

    // Everything standing on the ground, back to front.
    const sp: { y: number; f: () => void }[] = [], fr = Math.floor(t / 100);
    const add = (x: number, y: number, f: (sx: number, sy: number) => void) => {
      const q = this.onGround(x, y);
      sp.push({ y: this.depth(x, y), f: () => f(q[0], q[1]) });
    };
    for (const [k, x, y] of DECO) if (okAt(x, y)) add(x, y, (sx, sy) => this.blit(c, k, 0, 0, 64, 64, sx, sy, 32, 48));
    for (const [x, y, o, v] of TREES) if (okAt(x, y)) add(x, y, (sx, sy) => this.tree(c, sx, sy, o, t, v));
    add(SPOTS.mine.x, SPOTS.mine.y, (x, y) => {
      this.blit(c, "mine", 0, 0, 192, 128, x, y, 96, 112, 1.2);
      if (Math.floor(t / 300) % 5 === 0) {
        c.fillStyle = "#faee6d";
        c.fillRect(x - 30 + (fr % 3) * 22, y - 76, 5, 5);
      }
    });
    add(SPOTS.home.x, SPOTS.home.y, (x, y) => this.blit(c, "house", 0, 0, 128, 192, x, y, 64, 165));
    add(SPOTS.tower.x, SPOTS.tower.y, (x, y) => {
      this.blit(c, "tower", 0, 0, 128, 256, x, y, 64, 223);
      this.blit(c, "arch", (fr % 6) * 192, 0, 192, 192, x + 2, y - 126, 96, 122);
      // No gutter on an open farm: the lookout catches fire (and burns harder once the storm is up).
      if (pos && !pos.hasStop) {
        const hot = pos.flood >= 0.5;
        for (const [dx, dy, o] of hot
          ? [
              [-26, -150, 0],
              [22, -176, 3],
              [0, -214, 5],
              [-10, -96, 2],
            ]
          : [
              [14, -170, 0],
              [-18, -120, 4],
            ])
          this.blit(c, "fire", ((fr + o) % 7) * 128, 0, 128, 128, x + dx, y + dy, 64, 110, 0.75);
      }
    });
    for (const [hx, hy] of GOB_HOUSES) add(hx, hy, (x, y) => this.blit(c, "gobHouse", 0, 0, 128, 192, x, y, 64, 172));
    if (!this.gobs.length) {
      add(-90, 1050, (x, y) => this.pawn(c, "gob", 0, fr, x, y, 1));
      add(-210, 1030, (x, y) => this.pawn(c, "gob", 0, fr + 3, x, y, -1));
    }
    add(HIVE[0], HIVE[1], (x, y) => this.hive(c, x, y, t));
    add(-560, 900, (x, y) => this.pawn(c, "war", 0, fr + 2, x, y, 1));
    add(-700, 880, (x, y) => this.pawn(c, "war", 0, fr + 4, x, y, -1));
    add(-570, 790, (x, y) => this.pawn(c, "war", 0, fr + 1, x, y, 1));
    add(SPOTS.shop.x, SPOTS.shop.y, (x, y) => this.blit(c, "castle", 0, 0, 320, 256, x, y, 160, 240));
    add(1110, 1062, (x, y) => this.pawn(c, "war", 0, fr, x, y, -1));
    add(SPOTS.chest.x, SPOTS.chest.y, (x, y) => {
      for (const [dx, dy] of [
        [-18, 0],
        [18, 0],
        [0, -14],
      ])
        this.good(c, "gold", x + dx, y + dy, 0.6);
    });
    {
      const it: FarmId[] = [];
      for (const id of Object.keys(this.shop.stock) as FarmId[]) for (let k = 0; k < this.shop.stock[id]!; k++) it.push(id);
      it.slice(0, 12).forEach((id, k) => add(880 + (k % 6) * 30 + (k >= 6 ? 15 : 0), 1072 + (k >= 6 ? 14 : 0), (x, y) => this.good(c, id, x, y, 0.45)));
    }
    for (const [x0, y0, o] of SHEEP) {
      const x = x0 + Math.sin(t / 2600 + o) * 60, y = y0 + Math.cos(t / 3300 + o) * 18, face = Math.cos(t / 2600 + o) >= 0 ? 1 : -1;
      add(x, y, (sx, sy) => this.blit(c, "sheep", (Math.floor(t / 120 + o * 3) % 8) * 128, 0, 128, 128, sx, sy, 64, 80, 1, face < 0));
    }
    for (const w of WALKERS) {
      const ph = t * w.sp + w.o, k0 = ph % 2, k = k0 > 1 ? 2 - k0 : k0, dir = k0 > 1 ? -1 : 1;
      const x = w.a[0] + (w.b[0] - w.a[0]) * k, y = w.a[1] + (w.b[1] - w.a[1]) * k, face = Math.sign(w.b[0] - w.a[0]) * dir || 1;
      add(x, y, (sx, sy) => this.pawn(c, w.k, 1, fr, sx, sy, face));
    }
    for (const id of Object.keys(this.flows) as FarmId[]) {
      const f = this.flows[id]!, F = FLOW[id];
      add(F.pile[0] * 4, F.pile[1] * 4, (x, y) => this.pile(c, x, y, f.pile, id));
      const fa = f.farmer, fp = this.at(fa), work = fa.wait > 0 && fa.s <= 0, ffc = this.faceOf(fa, fp[0]);
      const frow = work ? (id === "lumber" ? 3 : 2) : fa.carry ? (fa.wait > 0 ? 4 : 5) : fa.wait > 0 ? 0 : 1;
      if (!(id === "gold" && work))
        add(fp[0] * 4, fp[1] * 4, (x, y) => {
          this.pawn(c, "pB", frow, fr, x, y, ffc);
          if (fa.carry && !work) this.good(c, id, x, y - 58, 0.5);
        });
      f.workers.forEach((w, k) => {
        const wp = this.at(w), wf = this.faceOf(w, wp[0]), row = w.carry ? (w.wait > 0 ? 4 : 5) : w.wait > 0 ? 0 : 1;
        add(wp[0] * 4, wp[1] * 4, (x, y) => {
          this.pawn(c, "pB", row, fr + k * 2, x, y, wf);
          if (w.carry) this.good(c, id, x, y - 58, 0.5);
        });
      });
    }
    for (const cu of this.shop.cust) {
      const cp = this.at(cu), cf = this.faceOf(cu, cp[0]), row = cu.carry ? (cu.wait > 0 ? 4 : 5) : cu.wait > 0 ? 0 : 1;
      add(cp[0] * 4, cp[1] * 4, (x, y) => {
        this.pawn(c, cu.k!, row, fr, x, y, cf);
        if (cu.carry && cu.good) this.good(c, cu.good, x, y - 58, 0.5);
      });
    }
    {
      const pn = performance.now();
      const near = this.trips.some((tr) => (tr.kind === "sand" || tr.kind === "back" || tr.kind === "build") && Math.hypot(this.tripPos(tr, 0)[0] - GATE[0], this.tripPos(tr, 0)[1] - GATE[1]) < 90);
      add(GATE[0], GATE[1], () => this.gateDraw(c, pn < this.gateOpen || near));
      for (const tr of this.trips)
        for (let k = 0; k < tr.n; k++) {
          const q = this.tripPos(tr, k), mv = !(tr.holding || (tr.wait ?? 0) > 0 || tr.arrived), ag = tr.f[k] ?? (tr.f[k] = agent0()), fc = this.faceOf(ag, q[0]);
          add(q[0], q[1], (x, y) => {
            this.pawn(c, "pB", tr.kind === "sand" ? (mv ? 5 : 4) : mv ? 1 : 0, fr + k * 2, x, y, fc);
            if (tr.kind === "sand") this.bag(c, x, y - 64);
          });
        }
      for (const sq of this.gobs)
        for (let k = 0; k < 2; k++) {
          const a2 = sq.a, back = sq.ph === "back", q = this.at({ ...a2, s: Math.max(0, Math.min(a2.L, a2.s + (back ? k : -k) * 30)) }), ag = sq.f[k] ?? (sq.f[k] = agent0()), fc = this.faceOf(ag, q[0]);
          const row = sq.ph === "hit" ? 2 : sq.ph === "wait" ? 0 : 1;
          add(q[0] + k * 26, q[1] - k * 8, (x, y) => {
            this.pawn(c, "gob", row, fr + k * 2, x, y, sq.ph === "wait" || sq.ph === "hit" ? 1 : fc);
            if (back && sq.coin) this.blit(c, "Gs", 0, 0, 128, 128, x, y - 62, 64, 96, 0.5);
          });
        }
      for (const co of this.coll) {
        const q = this.at(co.a), fc = this.faceOf(co, q[0]), mv = co.ph !== 1, coin = (co.ph === 2 && co.amt > 0) || (co.ph === 0 && co.amt < 0);
        add(q[0], q[1], (x, y) => {
          this.pawn(c, this.img.coll ? "coll" : "pP", mv ? 1 : 0, fr, x, y, fc);
          this.ledger(c, x, y, fc);
          if (coin) this.blit(c, "Gs", 0, 0, 128, 128, x, y - 70, 64, 96, 0.5);
        });
      }
      for (const id of Object.keys(this.trench) as FarmId[]) {
        const tn = this.trench[id]!, pts = this.TR[id];
        if (!tn.dig || !pts) continue;
        const p = pts[Math.min(pts.length - 1, Math.round((pts.length - 1) * tn.prog))], f = pts[pts.length - 1][0] >= pts[0][0] ? 1 : -1;
        add(p[0] + 10, p[1] + 14, (x, y) => this.pawn(c, "pB", tn.prog < 1 ? 2 : 0, fr, x, y, f));
      }
      // Coins on the storefront counter: more while the farm is in profit.
      if (pos) {
        const n = Math.max(1, Math.min(7, Math.round(3 + (pos.margin ? pos.pnl / pos.margin : 0) * 30)));
        add(1060, 1116, (x, y) => {
          for (let k = 0; k < n; k++) this.blit(c, "Gs", 0, 0, 128, 128, x, y - k * 9, 64, 96, 0.42);
        });
      }
    }
    sp.sort((a, b) => a.y - b.y).forEach((s) => s.f());
    this.shields(c, view, t);
    this.storm(c, view, t);
    this.drawBees(c, t);
    this.drawClouds(c, t);

    const now = performance.now();
    this.fx = this.fx.filter((e) => {
      if (e.k === "lbl") {
        const el = now - e.t0;
        if (el > 2600) return false;
        const q = this.onGround(e.wx, e.wy), y = q[1] - 130 - Math.min(1, el / 700) * 44;
        c.save();
        c.globalAlpha = el > 2000 ? (2600 - el) / 600 : 1;
        c.font = '700 40px "Pixelify Sans", var(--font-pixel), sans-serif';
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        c.lineJoin = "round";
        c.lineWidth = 10;
        c.strokeStyle = "#161c2e";
        c.strokeText(e.text, q[0], y);
        c.fillStyle = e.col;
        c.fillText(e.text, q[0], y);
        c.restore();
        return true;
      }
      const n = ((now - e.t0) / (e.k === "boom" ? 70 : 80)) | 0;
      if (e.k === "boom") {
        if (n >= 9) return false;
        this.blit(c, "boom", n * 192, 0, 192, 192, e.x, e.y, 96, 130, 1.4);
        return true;
      }
      if (n >= 10) return false;
      this.blit(c, "Gs", Math.min(6, n) * 128, 0, 128, 128, e.x, e.y - n * 3, 64, 96, 0.7);
      return true;
    });
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const p of this.parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.14;
      p.life--;
      c.fillStyle = "#161c2e";
      c.fillRect(Math.round(p.x * 4) - 5, Math.round(p.y * 4) - 5, 10, 10);
      c.fillStyle = p.col;
      c.fillRect(Math.round(p.x * 4) - 3, Math.round(p.y * 4) - 3, 6, 6);
    }
  }
}

/** Small amounts keep four decimals (SPEC-ADDONS.md "Small amounts"). */
const fa = (n: number) => {
  n = Math.abs(n);
  return n < 0.01 ? n.toFixed(4) : n.toFixed(2);
};
