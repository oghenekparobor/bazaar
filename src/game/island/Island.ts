// The Market Day island: canvas renderer, harvest animation and camera (port of the Market Day v13 design).
// It reads a snapshot from the store each frame (getView) and never does trading maths itself.
// Danger (SPEC-CORRECTION-1.md): attackers walk from the forest (or the hills, on a short) along a track to each working farm.
// How far they are is the danger number. Guards stand on the line where the stop loss sits, and nothing passes them.
// Rain shows how deep a market is; it never has anything to do with danger.
// Beats are played once per store event, keyed on its time:
//   opening       the crew walks from home to the toll gate and waits there while the order confirms
//   lastFill      the troll takes the toll and lifts the gate, bandits steal the slippage, the crew walks on (or home)
//   rent visit    the rent collector walks to the farm's counter and takes (or drops) coins
//   added margin  a worker carries timber from home and a fence grows around the farm
//   close         a stop loss: the guards drive the attackers back. A liquidation: the farm burns to ash
// The world is a 3000 x 2060 canvas inside a CSS-transformed div; the camera pans, zooms and rotates it.
// Overlay labels in the DOM carry data-wx / data-wy (island units) and are placed here every frame.

import type { VolatilityLevel } from "@/engine/volatility";
import type { FarmId, LiquidityLevel } from "@/engine/types";
import { attackerOf, banditCount, dangerStage, defenderOf, herd, ATTACKERS, type Animal } from "../mapping";
import {
  CAVE,
  COUNTER,
  DECO,
  DEN,
  FLOW,
  GATE,
  JETTY,
  MOORING,
  HILLS,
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
  HALL,
  STAIRS,
  TREES,
  TX0,
  TY0,
  WALKERS,
  WORLD_H,
  WORLD_W,
  ZL,
  deskRoad,
  isStair,
  lv,
  okAt,
  zAt,
} from "./world";
import { PLACES } from "../farms";
import { snowOn, snowingOn, standing } from "./season";

export type Workers = 1 | 2 | 3;

export interface IslandPosition {
  crew: Workers;
  /** Profit after costs. */
  pnl: number;
  margin: number;
  side: "long" | "short";
  /** 0..1: adverse move / move to liquidation. */
  danger: number;
  /** The guards' line on the same scale. null with no stop loss. */
  stop: number | null;
  /** Shield (take-profit) fill 0..1, null when none is set. */
  shield: number | null;
  addedMargin: number;
  funding: number;
}

/** One farm this frame. Every farm has its own trade, so its own beats. */
export interface IslandFarm {
  id: FarmId;
  x: number;
  y: number;
  colour: string;
  /** The market behind it, on its counter. */
  ticker: string;
  /** That market is outside its trading hours. */
  closed: boolean;
  position: IslandPosition | null;
  /** How deep the market is: rain and ground. */
  liquidity: LiquidityLevel;
  /** null: not known yet. */
  wind: VolatilityLevel | null;
  /** Rival crews on the crowded side: produce plots on the left, IOU plots on the right. */
  rivals: { side: "long" | "short"; n: number } | null;
  /** Burned down: ash until the summary is closed. */
  ash: boolean;
  /** A crew on its way to the toll gate (order sent, not filled yet). */
  opening: { crew: Workers; at: number } | null;
  lastFill: { kind: "open" | "close"; fee: number; builder: number; slip: number; bps: number; estimate: boolean; maker?: boolean; at: number } | null;
  rentVisit: { amount: number; at: number } | null;
  lastClose: { reason: string; win: boolean; funding: number; at: number } | null;
}

/** What the island draws this frame. */
export interface IslandView {
  farms: IslandFarm[];
  /** The farm the weather over the whole island follows: the one being looked at. */
  focus: FarmId | null;
  /** A sudden violent move on that farm: the herd runs. */
  stampede: { up: boolean; since: number } | null;
  /** A farm the trade sheet is open on. */
  selected: FarmId | null;
}

type Img = HTMLImageElement | HTMLCanvasElement | ImageBitmap;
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
  /** The counter a customer is going to, and whether they bought there. */
  good?: FarmId;
}

interface Flow {
  pile: number;
  farmer: Agent;
  workers: Agent[];
}

interface Receipt {
  fee: number;
  builder: number;
  /** A sprung trap: the troll waves the crew through for the smaller toll. */
  maker?: boolean;
  bps: number;
  slip: number;
  est: boolean;
}

interface Trip {
  id: FarmId;
  kind: "out" | "home" | "back" | "fence";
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

interface Collector {
  id: FarmId;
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
  | { k: "lbl"; wx: number; wy: number; text: string; col: string; small?: boolean; t0: number };

/** The guards driving the attackers back, or being overrun. */
interface Fight {
  farm: FarmId;
  side: "long" | "short";
  at: number;
  overrun: boolean;
  t0: number;
}

interface SeaTrip {
  k: string;
  a: Pt;
  b: Pt;
  t0: number;
  dur: number;
}

const FIRES = [
  [-90, -30, 1],
  [70, -50, 4],
  [-20, 40, 2],
  [100, 30, 5],
  [0, -80, 6],
];

type Add = (x: number, y: number, f: (sx: number, sy: number) => void) => void;

const perFarm = <T>(make: () => T): Record<FarmId, T> => ({ lumber: make(), meat: make(), gold: make() });

const INK = { gold: "#f2c14e", goldD: "#c8922a" };
const agent0 = (): Agent => ({ pts: [], segs: [], L: 0, s: 0, dir: 1, carry: false, wait: 0, spd: 0 });

/**
 * A plain copy of a finished canvas. Drawing from a canvas makes the browser move its pixels between graphics and main
 * memory on every draw (70 ms a frame with the tinted trees); a decoded image does not (18 ms).
 */
function still(cv: HTMLCanvasElement, done: (im: ImageBitmap) => void) {
  cv.toBlob((b) => b && createImageBitmap(b).then(done, () => {}));
}

/** Radians two fingers must twist before the island turns. */
const TWIST_FROM = 0.1;

/**
 * What is slow to make: the images, their tints and the built terrain. Kept for the life of the page, so coming
 * back to the island (from the sea, say) shows it at once instead of loading and building it again.
 */
/**
 * How far the island is from being on screen, 0 to 1, for the preloader: images loading take it to 0.9, the first
 * frame with the land drawn takes it to 1. It stays at 1 for the life of the page.
 */
let progress = 0;
const watchers = new Set<() => void>();
const setProgress = (p: number) => {
  if (p <= progress) return;
  progress = p;
  watchers.forEach((f) => f());
};
export const islandProgress = () => progress;
export function onIslandProgress(f: () => void) {
  watchers.add(f);
  return () => void watchers.delete(f);
}

/** The island's images, asked for once per page, as soon as this code loads rather than when the island mounts. */
let images: Promise<Record<string, Img>> | null = null;
function islandImages() {
  let n = 0;
  const names = snowOn(new Date()) ? [...IMGS, "snowman"] : IMGS;
  const one = () => setProgress((++n / names.length) * 0.9);
  images ??= Promise.all(
    names.map(
      (k) =>
        new Promise<[string, HTMLImageElement | null]>((done) => {
          const im = new Image();
          im.onload = () => (one(), done([k, im]));
          im.onerror = () => (one(), done([k, null]));
          im.src = k.startsWith("sea:") ? `/assets/sea/${k.slice(4)}.webp` : `/assets/ts/${k}.webp`;
        }),
    ),
  ).then((all) => Object.fromEntries(all.filter((e): e is [string, HTMLImageElement] => e[1] != null)));
  return images;
}
if (typeof window !== "undefined") void islandImages();

let keep: {
  img: Record<string, Img>;
  layers: Img[];
  sides: Img[] | null;
  foamC: HTMLCanvasElement | ImageBitmap | null;
  proj: HTMLCanvasElement | null;
  projStill: ImageBitmap | null;
  projKey: string | null;
  snow: number;
} | null = null;

/** Waves for each wind level: grid cell (px), share of cells with a crest, crest length, opacity, life (wind-clock ms), drift downwind (px). */
const WAVES: Record<VolatilityLevel, { cell: number; density: number; len: number; alpha: number; period: number; drift: number; swell: number; caps: boolean; spray: boolean }> = {
  low: { cell: 240, density: 0.4, len: 30, alpha: 0.35, period: 5200, drift: 12, swell: 0, caps: false, spray: false },
  normal: { cell: 180, density: 0.65, len: 48, alpha: 0.5, period: 4200, drift: 30, swell: 6, caps: false, spray: false },
  high: { cell: 150, density: 0.7, len: 66, alpha: 0.65, period: 3600, drift: 54, swell: 12, caps: true, spray: false },
  extreme: { cell: 112, density: 0.85, len: 84, alpha: 0.8, period: 3000, drift: 84, swell: 18, caps: true, spray: true },
};
/** A steady 0..1 number for a grid cell. */
const hash2 = (x: number, y: number) => {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
};

/** Snow lies in cells this big (ground px), in drifts about DRIFT across. */
const FLAKE = 8, DRIFT = 190;
const COLS = (MAP_W * 64) / FLAKE, ROWS = (MAP_H * 64) / FLAKE;
/** The ground round a farm shows how deep its market is (liquidityGround), so snow never covers it. */
const FARM_GROUND = Object.values(PLACES).map((p) => [p.x * 4, p.y * 4 + 20]);
/**
 * Which cells of the map have snow on them, row by row: smooth noise, so it makes drifts, with slightly ragged edges.
 * Worked out once for all levels, and the noise's coarse grid once per row: this runs while the island is loading.
 */
function snowCover(snow: number) {
  const lies = new Uint8Array(COLS * ROWS), ease = (k: number) => k * k * (3 - 2 * k), from = 1 - 0.58 * snow;
  const g0 = Math.floor((TX0 * 64) / DRIFT), coarse = new Float64Array(Math.ceil((MAP_W * 64) / DRIFT) + 3);
  // The map's last row has no cliff face of its own: its lowest strip is what the cliff is drawn from, so it stays grass.
  for (let r = 0; r < ROWS - 2; r++) {
    const y = TY0 * 64 + r * FLAKE, gy = Math.floor(y / DRIFT), v = ease(y / DRIFT - gy);
    for (let k = 0; k < coarse.length; k++) coarse[k] = hash2(g0 + k, gy) * (1 - v) + hash2(g0 + k, gy + 1) * v;
    for (let q = 0; q < COLS; q++) {
      const x = TX0 * 64 + q * FLAKE, gx = Math.floor(x / DRIFT), u = ease(x / DRIFT - gx);
      const n = coarse[gx - g0] * (1 - u) + coarse[gx - g0 + 1] * u;
      if (n + 0.04 <= from || n + (hash2(x, y) - 0.5) * 0.08 <= from) continue;
      if (!FARM_GROUND.some(([fx, fy]) => ((x - fx) / 215) ** 2 + ((y - fy) / 175) ** 2 < 1)) lies[r * COLS + q] = 1;
    }
  }
  return lies;
}
/** The falling flakes: where each starts across and down, its sway, and how near it is (size, speed, opacity). */
const FLAKES = [0, 1, 2].map((near) => ({
  size: 5 + near * 2,
  alpha: 0.6 + near * 0.15,
  blown: 0.015 + near * 0.008,
  fall: 0.045 + near * 0.02,
  at: Array.from({ length: 140 }, (_, k) => k * 3 + near).map((i) => [hash2(i, 1) * WORLD_W, hash2(i, 2) * WORLD_H, i]),
}));

export class Island {
  // --- camera ---
  cam = { x: 0, y: 0, s: 1 };
  private th = 0.32;
  private thT: number | null = null;
  private touched = false;
  private dragged = false;
  private ptrs = new Map<number, { x: number; y: number }>();
  private g: { sx: number; sy: number; cam: Island["cam"] } | null = null;
  private pz: { d: number; mx: number; my: number; cam: Island["cam"]; angle: number; th: number } | null = null;
  private ar = 0;
  private fst: ReturnType<typeof setTimeout> | null = null;

  // --- render state ---
  private ctx: Ctx;
  private img: Record<string, Img> = {};
  /** One flat image per terrain level (canvases until their decoded copies are ready). */
  private layers: Img[] | null = null;
  /** Half-size, pre-shaded copies of the layers: the cliff sides while the island is turning. */
  private sides: Img[] | null = null;
  /** When the island last turned: the terrain is built the quick way until it has been still a moment. */
  private turnedAt = -1e9;
  /** When the camera was last moved by a gesture: the canvas is not repainted while one runs (unless turning). */
  private gestureAt = -1e9;
  /** A camera waiting to be put on screen at the next animation frame. */
  private camRaf = 0;
  /** The angle the tap areas were placed for. */
  private hitTh: number | null = null;
  private proj: HTMLCanvasElement | null = null;
  private projStill: ImageBitmap | null = null;
  private projKey: string | null = null;
  /** The sea's tiled background, painted once: a repeating pattern fill across the whole world is too slow for a phone's GPU every frame. */
  private water: HTMLCanvasElement | ImageBitmap | null = null;
  private foamC: HTMLCanvasElement | ImageBitmap | null = null;
  private parts: { x: number; y: number; vx: number; vy: number; life: number; col: string }[] = [];
  private fx: Fx[] = [];
  private flows: Partial<Record<FarmId, Flow>> = {};
  private shop = { stock: {} as Partial<Record<FarmId, number>>, cust: [] as Agent[], spawn: 800 };
  private trips: Trip[] = [];
  private fights: Fight[] = [];
  private seaTrips: SeaTrip[] = [];
  private nextSea = 0;
  private coll: Collector[] = [];
  private bandits: { k: number; t0: number }[] = [];
  private rings: Partial<Record<FarmId, number>> = {};
  /** The danger shown at each farm, easing toward the real one. */
  private shown = perFarm(() => 0);
  private ashAt = perFarm(() => 0);
  private trollT = -1e9;
  private fontUi = "sans-serif";
  private gateOpen = 0;
  private shHit: { t0: number; col: string } | null = null;
  private lastT = 0;
  private windT = 0;
  private lastFrame = 0;
  private raf = 0;
  private clouds = [
    [0, 200, 1.1],
    [0.22, 720, 0.8],
    [0.45, 420, 1.3],
    [0.63, 1080, 0.9],
    [0.82, 560, 1],
  ];
  /** Per farm: store events already played (keyed on their time) and the last position seen. */
  private seen = perFarm(() => ({ opening: 0, fill: 0, visit: 0, close: 0, added: 0, init: false, pos: null as IslandPosition | null }));
  /** How much snow the land and trees are painted with, and when the calendar was last looked at. */
  private snow = snowOn(new Date());
  private snowAt = 0;
  private snowing = snowingOn(new Date());
  private readonly still = window.matchMedia("(prefers-reduced-motion: reduce)");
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
    // Canvas text cannot read CSS variables: take the resolved font names.
    this.fontUi = getComputedStyle(canvas).fontFamily;
    if (keep) {
      this.img = keep.img;
      this.layers = keep.layers;
      this.sides = keep.sides;
      this.foamC = keep.foamC;
      this.proj = keep.proj;
      this.projStill = keep.projStill;
      this.projKey = keep.projKey;
      this.snow = keep.snow;
    } else this.loadImages();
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
      // While a pinch, drag or wheel is moving the camera the browser only has to move the finished picture; repainting
      // the whole world under it held up the gesture. Turning still repaints: the picture itself changes.
      const turning = this.thT != null && this.thT !== this.th;
      if (!turning && t - this.gestureAt < 150 && t - this.lastFrame < 250) return;
      if (t - this.lastFrame < (turning ? 33 : 50)) return;
      this.lastFrame = t;
      this.draw(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    this.disposed = true;
    if (this.layers) keep = { img: this.img, layers: this.layers, sides: this.sides, foamC: this.foamC, proj: this.proj, projStill: this.projStill, projKey: this.projKey, snow: this.snow };
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.ar);
    cancelAnimationFrame(this.camRaf);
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
    return Math.min(4, Math.max(0.2, s));
  }
  private clampCam(c: Island["cam"]) {
    const vw = window.innerWidth, vh = window.innerHeight, s = this.clampS(c.s);
    return {
      s,
      x: Math.min(vw * 0.5 - 100 * s, Math.max(vw * 0.5 - (WORLD_W - 100) * s, c.x)),
      y: Math.min(vh * 0.5 - 60 * s, Math.max(vh * 0.5 - (WORLD_H - 30) * s, c.y)),
    };
  }
  /**
   * The camera changes at once; the screen follows at the next animation frame. Pointer and wheel events come faster
   * than frames, and moving the labels for each one made the browser lay the page out again and again.
   */
  private setCam(c: Island["cam"]) {
    this.cam = this.clampCam(c);
    if (this.camRaf) return;
    this.camRaf = requestAnimationFrame(() => {
      this.camRaf = 0;
      this.applyCam();
    });
  }
  private applyCam() {
    this.world.style.transform = `translate3d(${this.cam.x}px,${this.cam.y}px,0) scale(${this.cam.s})`;
    this.positionOverlays();
  }
  /** A gesture is moving the camera: let the compositor have the frames. */
  private gesture() {
    this.gestureAt = performance.now();
  }
  private animateTo(tgt: Island["cam"], ms = 450) {
    cancelAnimationFrame(this.ar);
    const from = { ...this.cam }, to = this.clampCam(tgt), t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      // Already inside a frame: put it on screen now rather than a frame later.
      this.cam = this.clampCam({ s: from.s + (to.s - from.s) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      this.applyCam();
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
  /** Whole island in view (phones: the main island, the gate at the edge). */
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
    const r = narrow ? [mx + (Mx - mx) * 0.36, my + (My - my) * 0.22, Mx - (Mx - mx) * 0.05, My] : [mx - 10, my - 150, Mx + 10, My + 60];
    const hp = this.getView().farms.some((f) => f.position);
    const top = 76, bot = this.hudBottom(narrow ? 100 : hp ? 224 : 120), left = narrow ? 12 : 68;
    const aw = vw - left - 12, ah = Math.max(100, vh - top - bot);
    const s = this.clampS(Math.min(aw / (r[2] - r[0]), ah / (r[3] - r[1])));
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
      const top = 76;
      let cx = vw / 2, cy = vh / 2, s2 = sc;
      if (sheetOpen) {
        cx = narrow ? vw / 2 : (vw - 400) / 2 + 34;
        cy = narrow ? vh * 0.17 : (top + vh) / 2;
      } else {
        const bot = Math.max(top + 120, vh - this.hudBottom(narrow ? 100 : 224));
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
    // Every size is read before anything is written, so the page is laid out at most once, not once per label.
    const labels = [...this.overlay.querySelectorAll<HTMLElement>("[data-wx]")].map((el) => ({ el, w: el.offsetWidth, h: el.offsetHeight }));
    const hits = this.hitTh === this.th ? [] : [...this.world.querySelectorAll<HTMLElement>("[data-hx]")].map((el) => ({ el, w: el.offsetWidth, h: el.offsetHeight }));
    for (const { el, w: w0, h: h0 } of labels) {
      if (el.dataset.minor) el.style.visibility = compact ? "hidden" : "visible";
      const q = this.ground(+el.dataset.wx!, +el.dataset.wy!);
      const sx = c.x + (q[0] + (+(el.dataset.ox ?? 0) || 0)) * c.s, sy = c.y + (q[1] + (+(el.dataset.oy ?? 0) || 0)) * c.s;
      const kk = el.dataset.clamp ? 1 : k, w = w0 * kk, h = h0 * kk;
      let l = sx - w / 2, t = el.dataset.anchor === "bottom" ? sy - h : sy;
      if (el.dataset.clamp) {
        l = Math.max(64, Math.min(vw - w - 8, l));
        t = Math.max(70, Math.min(vh - h - 8, t));
      }
      el.style.transformOrigin = "0 0";
      el.style.transform = `translate(${Math.round(l)}px,${Math.round(t)}px) scale(${kk})`;
    }
    // Tap areas live inside the world, so only turning moves them.
    for (const { el, w, h } of hits) {
      const gx = +el.dataset.hx!, gy = +el.dataset.hy!, q = this.P(gx, gy, zAt(gx, gy));
      el.style.left = `${Math.round(q[0] - w / 2)}px`;
      el.style.top = `${Math.round(q[1] - h + 10)}px`;
    }
    if (hits.length) this.hitTh = this.th;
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
      this.pz = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, cam: { ...this.cam }, angle: Math.atan2(b.y - a.y, b.x - a.x), th: this.thT ?? this.th };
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
      if (this.dragged) {
        this.gesture();
        this.setCam({ ...this.g.cam, x: this.g.cam.x + dx, y: this.g.cam.y + dy });
      }
    } else if (this.ptrs.size >= 2 && this.pz) {
      const [a, b] = [...this.ptrs.values()], c = this.pz.cam;
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const s = this.clampS((c.s * d) / this.pz.d), wx = (this.pz.mx - c.x) / c.s, wy = (this.pz.my - c.y) / c.s;
      this.gesture();
      this.setCam({ s, x: mx - wx * s, y: my - wy * s });
      // Twisting the fingers turns the island with them, past a small angle so a plain pinch does not.
      const turn = Math.atan2(b.y - a.y, b.x - a.x) - this.pz.angle, by = Math.atan2(Math.sin(turn), Math.cos(turn));
      const past = Math.sign(by) * Math.max(0, Math.abs(by) - TWIST_FROM);
      if (past) this.thT = Math.max(-ROT, Math.min(ROT, this.pz.th + past));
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
    this.gesture();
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
  /** Particles over a farm when a trade ends; an explosion for a burn-down. */
  private burst(farm: IslandFarm, kind: "burn" | "win" | "loss") {
    const q = this.ground(farm.x, farm.y);
    if (kind === "burn") this.fx.push({ k: "boom", x: q[0], y: q[1], t0: performance.now() });
    for (let i = 0; i < 22; i++) {
      const col = kind === "burn" ? (i % 2 ? "#e8730c" : "#3b3230") : kind === "loss" ? (i % 2 ? "#9a8f80" : "#c9bfae") : i % 2 ? INK.gold : INK.goldD;
      this.parts.push({ x: q[0] / 4 + Math.random() * 16 - 8, y: (q[1] - 60) / 4, vx: (Math.random() - 0.5) * 2.2, vy: -1.6 - Math.random() * 2, life: 24 + Math.random() * 16, col });
    }
  }
  private coinAt(x: number, y: number) {
    const q = this.onGround(x, y);
    this.fx.push({ k: "coin", x: q[0], y: q[1], t0: performance.now() });
  }
  private label(wx: number, wy: number, text: string, col: string, small = false) {
    this.fx.push({ k: "lbl", wx, wy, text, col, small, t0: performance.now() });
  }

  // ---------- store events → beats ----------
  private syncEvents(farm: IslandFarm) {
    const S = this.seen[farm.id], pos = farm.position, { id, opening, lastFill: fill } = farm;
    if (!S.init) {
      // First frame (page load): adopt what is there without replaying old beats.
      S.init = true;
      S.opening = opening?.at ?? 0;
      S.fill = fill?.at ?? 0;
      S.visit = farm.rentVisit?.at ?? 0;
      S.close = farm.lastClose?.at ?? 0;
      S.added = pos?.addedMargin ?? 0;
      if (pos?.addedMargin) this.rings[id] = 1;
      this.shown[id] = pos ? Math.min(pos.danger, pos.stop ?? 1) : 0;
      S.pos = pos;
      return;
    }
    // A crew sets off for the gate.
    if (opening && opening.at !== S.opening) {
      S.opening = opening.at;
      this.mkTrip(id, "out", HOMEP, opening.crew);
      this.focusGate();
    }
    // The order went through (or not) at the gate.
    if (fill && fill.at !== S.fill) {
      S.fill = fill.at;
      const receipt = { fee: fill.fee, builder: fill.builder, bps: Math.max(0, fill.bps), slip: fill.slip, est: fill.estimate, maker: fill.maker };
      if (fill.kind === "open") {
        const tr = this.trips.find((x) => x.kind === "out" && x.id === id && !x.receipt);
        if (tr) {
          tr.receipt = receipt;
          if (tr.holding) {
            tr.holding = false;
            this.gateBeat(tr);
          }
        }
      } else this.mkTrip(id, "home", [...PAST[id]].reverse(), S.pos?.crew ?? 1).receipt = receipt;
    }
    // Rejected or failed before a fill: the crew turns round, no toll.
    if (!opening) {
      for (const tr of this.trips)
        if (tr.id === id && tr.kind === "out" && !tr.receipt) {
          const q = this.tripPos(tr, 0);
          tr.kind = "back";
          tr.holding = false;
          tr.wait = 0;
          this.newLeg(tr, [q, [-250, 690], [-466, 650]]);
        }
    }
    // Rent collector.
    if (farm.rentVisit && farm.rentVisit.at !== S.visit) {
      S.visit = farm.rentVisit.at;
      this.rentVisit(id, farm.rentVisit.amount);
    }
    // Fence.
    if (pos && pos.addedMargin > S.added + 1e-9) this.mkTrip(id, "fence", [...HOMEP, ...PAST[id]], 1);
    S.added = pos?.addedMargin ?? 0;
    // The farm closed.
    const was = S.pos, lc = farm.lastClose;
    if (was && !pos) {
      if (lc && lc.at !== S.close) {
        S.close = lc.at;
        const burned = lc.reason === "liquidated";
        this.burst(farm, burned ? "burn" : lc.win ? "win" : "loss");
        if (burned) this.ashAt[id] = performance.now();
        if (lc.reason === "stopLoss" || (burned && was.stop != null)) this.fights.push({ farm: id, side: was.side, at: was.stop ?? 0.5, overrun: burned, t0: performance.now() });
        if (lc.reason === "bell") this.shHit = { t0: performance.now(), col: farm.colour };
        const lastRent = lc.funding - was.funding;
        if (Math.abs(lastRent) > 1e-9) this.rentVisit(id, lastRent);
      }
      this.clearFlow(id);
      this.rings[id] = 0;
      this.shown[id] = 0;
      this.trips = this.trips.filter((tr) => !(tr.id === id && (tr.kind === "out" || tr.kind === "fence")));
    }
    S.pos = pos;
  }

  // ---------- trips: toll gate, bandits, fence ----------
  private mkTrip(id: FarmId, kind: Trip["kind"], pts: number[][], n: number) {
    const tr: Trip = { id, kind, n, a: this.mkAgent(pts, 0.12), lag: 34, stage: 0, f: [] };
    this.trips.push(tr);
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
  private rentVisit(id: FarmId, amt: number) {
    this.coll.push({ id, amt, a: this.mkAgent(deskRoad(id), 0.09), ph: 0, wait: 0 });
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
          const D = deskRoad(co.id)[1];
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
    this.bandits = this.bandits.filter((b) => pn - b.t0 < 2200);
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
    } else if (tr.kind === "fence") {
      tr.done = true;
      this.rings[tr.id] = Math.min(3, (this.rings[tr.id] ?? 0) + 1);
    } else tr.done = true;
  }
  /** At the gate: the troll takes the toll and lifts it, bandits grab the slippage, then the crew walks on. */
  private gateBeat(tr: Trip) {
    const r = tr.receipt ?? { fee: 0, builder: 0, bps: 0, slip: 0, est: false }, home = tr.kind === "home";
    this.gateOpen = performance.now() + 3200;
    this.coinAt(GATE[0] - 24, GATE[1]);
    // A sprung trap: the troll glances at the trap crew's token, takes one small coin and waves them through.
    if (r.fee > 0) this.label(GATE[0], GATE[1] - 30, `${r.est ? "~" : ""}−${fa(r.fee)} ${r.maker ? "trap toll" : "toll"}`, r.maker ? "#ffe08a" : "#ffb3a6");
    if (r.builder > 0) this.label(GATE[0], GATE[1] - 30, `exchange ${r.est ? "~" : ""}${fa(r.fee - r.builder)}, Bazaar ${fa(r.builder)}`, "#fff6e3", true);
    this.trollT = performance.now();
    const nb = r.slip > 0 ? banditCount(r.bps) : 0;
    if (nb) {
      const t0 = performance.now() + 300;
      for (let k = 0; k < nb; k++) this.bandits.push({ k, t0: t0 + k * 160 });
      setTimeout(() => this.label(GATE[0] + 150, GATE[1] + 70, `−${fa(r.slip)} bandits`, "#ffb3a6"), 1000);
    }
    tr.wait = nb ? 2500 : r.maker ? 350 : 1100;
    tr.next = () => {
      tr.stage = 1;
      this.newLeg(tr, home ? HOME_BACK : [[-110, 690], ...PAST[tr.id]]);
    };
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
  private syncFlows(id: FarmId, pos: IslandPosition | null) {
    if (!pos) return this.clearFlow(id);
    if (!this.flows[id] && !this.trips.some((tr) => tr.id === id && tr.kind === "out")) {
      const F = FLOW[id], nW = pos.crew;
      const farmer = this.mkAgent([F.crop, ...(F.via ?? []), F.pile], 0.012);
      const workers = Array.from({ length: nW }, (_, i) => {
        const w = this.mkAgent([F.pile, ...F.route], 0.014);
        w.s = w.L * (0.3 + i * 0.3);
        w.dir = -1;
        return w;
      });
      this.flows[id] = { pile: 1, farmer, workers };
    }
  }
  private clearFlow(id: FarmId) {
    delete this.flows[id];
    if (this.shop.stock[id]) this.shop.stock[id] = 0;
  }
  /** mood: per working farm, how well it does. Its counter draws the customers. */
  private stepFlow(dt: number, moods: Map<FarmId, number>) {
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
    if (moods.size && sh.spawn <= 0 && sh.cust.length < 7) {
      const weights = [...moods].map(([id, m]) => [id, Math.max(0.2, 1 + m)] as const);
      let pick = Math.random() * weights.reduce((t, [, w]) => t + w, 0);
      const id = (weights.find(([, w]) => (pick -= w) <= 0) ?? weights[0])[0];
      const cu = this.mkAgent([[392, 286], [COUNTER[id][0], 286], [96, 280]], 0.011);
      cu.k = ["pR", "pP", "pY"][Math.floor(Math.random() * 3)];
      cu.stage = 0;
      cu.good = id;
      sh.cust.push(cu);
      sh.spawn = 2400 / Math.max(0.4, 1 + moods.get(id)!) / Math.sqrt(moods.size);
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
    const st = this.shop.stock, id = cu.good!;
    if (!st[id]) return;
    st[id]!--;
    cu.carry = true;
    this.coinAt(COUNTER[id][0] * 4 + 40, COUNTER[id][1] * 4);
  }

  // ---------- images and terrain ----------
  private loadImages() {
    void islandImages().then((img) => {
      if (this.disposed) return;
      Object.assign(this.img, img);
      this.mkTints();
      this.buildBg();
      // Kept at once (not only on leaving), so a second mount straight after this one reuses it.
      keep = { img: this.img, layers: this.layers!, sides: this.sides, foamC: this.foamC, proj: null, projStill: null, projKey: null, snow: this.snow };
    });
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
      still(cv, (im) => (this.img[out] = im));
    };
    tint("pP", "#2a2018", 0.25, "coll");
    tint("tree", "#f2c84b", 0.42, "treeY");
    tint("tree", "#e0782e", 0.36, "treeO");
    if (this.snow) this.snowTrees();
  }
  /** Trees with snow on the lit tips of their branches: fewer of them, and only the brightest, as it melts. */
  private snowTrees() {
    const base = this.img.tree;
    if (!base) return;
    // Only the swaying row of the sheet is ever drawn. The snow is the same on every tint, so the pixels are read once.
    const w = base.width, h = 192, snow = document.createElement("canvas");
    snow.width = w;
    snow.height = h;
    const x = snow.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(base, 0, 0);
    const px = x.getImageData(0, 0, w, h), d = px.data, from = 215 - 75 * this.snow;
    for (let i = 0; i < d.length; i += 4) {
      // The green of the leaves tells light from shade; the trunk is redder than it is green.
      const green = d[i + 1];
      if (d[i + 3] < 200 || green < from || d[i] > green) {
        d[i + 3] = 0;
        continue;
      }
      const bright = green > 170;
      d[i] = bright ? 246 : 205;
      d[i + 1] = bright ? 250 : 222;
      d[i + 2] = bright ? 253 : 236;
      d[i + 3] = 255;
    }
    x.putImageData(px, 0, 0);
    for (const k of ["tree", "treeY", "treeO"]) {
      const im = this.img[k];
      if (!im) continue;
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const c = cv.getContext("2d")!;
      c.drawImage(im, 0, 0);
      c.globalCompositeOperation = "source-atop";
      c.drawImage(snow, 0, 0);
      this.img[k + "S"] = cv;
      still(cv, (im) => (this.img[k + "S"] = im));
    }
  }
  /** Snow on the tops of one terrain level, with a shaded lower edge. Cliff faces and farm ground stay clear. */
  private snowLayer(c: Ctx, L: number, lies: Uint8Array) {
    const per = 64 / FLAKE;
    c.save();
    c.globalCompositeOperation = "source-atop";
    for (let r = 0; r < ROWS; r++) {
      const y = TY0 * 64 + r * FLAKE, ty = TY0 + Math.floor(r / per);
      // Neighbouring cells of one colour are painted as one strip.
      let from = 0, col = "";
      for (let q = 0; q <= COLS; q++) {
        const i = r * COLS + q;
        let next = "";
        if (q < COLS && lies[i]) {
          const tx = TX0 + Math.floor(q / per);
          if (lv(tx, ty) === L && !isStair(tx, ty)) next = !lies[i + COLS] ? "#b9cedd" : hash2(y, TX0 * 64 + q * FLAKE) < 0.06 ? "#dde9f2" : "#f3f8fc";
        }
        if (next === col) continue;
        if (col) {
          c.fillStyle = col;
          c.fillRect(TX0 * 64 + from * FLAKE, y, (q - from) * FLAKE, FLAKE);
        }
        from = q;
        col = next;
      }
    }
    c.restore();
  }
  /** Once a minute, look at the calendar: a page left open overnight melts (or whitens) with everyone else's. */
  private season(t: number) {
    if (!this.layers || t - this.snowAt < 60_000) return;
    this.snowAt = t;
    const now = new Date(), snow = snowOn(now);
    this.snowing = snowingOn(now);
    if (snow === this.snow) return;
    this.snow = snow;
    this.mkTints();
    this.buildBg();
  }
  /** One flat canvas per terrain level; buildProj extrudes them for the current rotation. */
  private buildBg() {
    const LW = MAP_W * 64, LH = MAP_H * 64, X0 = TX0, X1 = TX0 + MAP_W, Y0 = TY0, Y1 = TY0 + MAP_H;
    const LY = [0, 1, 2, 3].map(() => {
      const k = document.createElement("canvas");
      k.width = LW;
      k.height = LH;
      const x = k.getContext("2d")!;
      x.imageSmoothingEnabled = false;
      x.translate(-X0 * 64, -Y0 * 64);
      return x;
    });
    const layers: Img[] = (this.layers = LY.map((x) => x.canvas));
    this.sides = null;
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
    if (this.snow) {
      const lies = snowCover(this.snow);
      for (let L = 1; L <= 3; L++) this.snowLayer(LY[L], L, lies);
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
    still(fc, (im) => (this.foamC = im));
    // Decoded copies draw several times faster than canvases (see still()).
    LY.forEach((x, L) => still(x.canvas, (im) => (layers[L] = im)));
  }
  /**
   * The cliff sides for turning: each layer at half size, shaded once. Building the sides with a filter on every
   * slice took a phone's GPU far longer than a frame, so turning the island stuttered.
   */
  private sideImages(): Img[] | null {
    if (this.sides || !this.layers) return this.sides;
    const LW = MAP_W * 64, LH = MAP_H * 64;
    const sides: Img[] = (this.sides = this.layers.map((ly) => {
      const cv = document.createElement("canvas");
      cv.width = LW / 2;
      cv.height = LH / 2;
      const x = cv.getContext("2d")!;
      const filters = "filter" in CanvasRenderingContext2D.prototype;
      if (filters) x.filter = "brightness(.55) saturate(.8)";
      x.drawImage(ly, 0, 0, LW / 2, LH / 2);
      if (!filters) {
        // No canvas filters (older Safari): darken what was drawn instead.
        x.globalCompositeOperation = "source-atop";
        x.fillStyle = "rgba(20,24,16,.45)";
        x.fillRect(0, 0, cv.width, cv.height);
      }
      return cv;
    }));
    sides.forEach((cv, L) => still(cv as HTMLCanvasElement, (im) => (sides[L] = im)));
    return sides;
  }
  private buildProj() {
    if (!this.layers) return null;
    // While turning (and a moment after), the quick build; once still, the full one, which is then kept.
    const turning = performance.now() - this.turnedAt < 250;
    const key = this.th.toFixed(4) + (turning ? "~" : "");
    if (this.projKey === key && this.proj) return this.projStill ?? this.proj;
    if (turning && this.projKey === key.slice(0, -1) && this.proj) return this.projStill ?? this.proj;
    if (!this.proj) {
      this.proj = document.createElement("canvas");
      this.proj.width = WORLD_W;
      this.proj.height = WORLD_H;
    }
    const c = this.proj.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, WORLD_W, WORLD_H);
    c.imageSmoothingEnabled = false;
    const sides = turning ? this.sideImages() : null;
    if (sides) {
      const LW = MAP_W * 64, LH = MAP_H * 64;
      this.layers.forEach((ly, L) => {
        const top = L * ZL, bot = L === 0 ? -SLAB : (L - 1) * ZL;
        for (let z = bot; z < top; z += 6) {
          c.setTransform(...this.aff(z));
          c.drawImage(sides[L], TX0 * 64, TY0 * 64, LW, LH);
        }
        c.setTransform(...this.aff(top));
        c.drawImage(ly, TX0 * 64, TY0 * 64);
      });
      c.setTransform(1, 0, 0, 1, 0, 0);
      this.projKey = key;
      this.projStill = null;
      return this.proj;
    }
    this.layers.forEach((ly, L) => {
      const top = L * ZL, bot = L === 0 ? -SLAB : (L - 1) * ZL;
      for (let z = bot; z < top; z += 3) {
        const k = (z - bot) / Math.max(1, top - bot);
        c.setTransform(...this.aff(z));
        c.filter = `brightness(${(0.42 + k * 0.25).toFixed(2)}) saturate(.8)`;
        c.drawImage(ly, TX0 * 64, TY0 * 64);
      }
      c.filter = "none";
      c.setTransform(...this.aff(top));
      c.drawImage(ly, TX0 * 64, TY0 * 64);
    });
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.projKey = key;
    this.projStill = null;
    still(this.proj, (im) => this.projKey === key && (this.projStill = im));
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
  private tree(c: Ctx, x: number, y: number, o: number, _t: number, v = 0) {
    const t = this.windT; // trees sway with the wind
    this.blit(c, ["tree", "treeY", "treeO"][v % 3] + (this.snow ? "S" : ""), (Math.floor(t / 180 + o * 2) % 4) * 192, 0, 192, 192, x, y, 96, 170);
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
    c.font = `700 17px ${this.fontUi}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("TOLL", b[0], b[1] - 91);
  }
  /**
   * Wave crests on the open water, set by the wind of the market the island follows: a few slow ripples when calm,
   * rolling crests with white caps in a gale. They run on the wind's own clock, so stronger wind also moves them faster.
   * The land is drawn over them afterwards, so they only show on water.
   */
  private waves(c: Ctx, view: IslandView) {
    const W = WAVES[this.seaState(view)], ph = this.windT, u = 6; // u: one wave pixel, in island px

    for (let gy = 0; gy < WORLD_H; gy += W.cell)
      for (let gx = 0; gx < WORLD_W; gx += W.cell) {
        const h = hash2(gx, gy);
        if (h > W.density) continue;
        // Each crest swells, runs downwind and fades, at its own time.
        const life = (ph / W.period + h * 7.13) % 1, a = Math.sin(Math.PI * life);
        if (a < 0.12) continue;
        const len = Math.max(3, Math.round((W.len * (0.7 + ((h * 13.7) % 0.6)) * (0.55 + 0.45 * a)) / u)) * u;
        const x = Math.round((gx + ((h * 31.3) % 1) * W.cell * 0.7 + life * W.drift) / u) * u;
        const y = Math.round((gy + ((h * 57.1) % 1) * W.cell * 0.8 + W.swell * Math.sin(ph / 600 + h * 9)) / u) * u;
        c.globalAlpha = W.alpha * a;
        // Shadow under the crest, the crest, then its curl.
        c.fillStyle = "#2c8288";
        c.fillRect(x, y + u, len, u);
        c.fillStyle = "#dff6f4";
        c.fillRect(x + u, y, len - 2 * u, u);
        c.fillRect(x + len - 2 * u, y + u, u, u);
        if (W.caps && a > 0.55) {
          c.fillStyle = "#ffffff";
          c.fillRect(x + Math.round((len * 0.3) / u) * u, y - u, Math.max(2, Math.round((len * 0.35) / u)) * u, u);
        }
        // In a gale, spray streaks off the back of the crest.
        if (W.spray && a > 0.45) {
          c.globalAlpha = W.alpha * a * 0.55;
          c.fillStyle = "#e9fbff";
          c.fillRect(x - 5 * u - Math.round(life * 4) * u, y, 2 * u, u);
          c.fillRect(x - 9 * u - Math.round(life * 6) * u, y + u, u, u);
        }
      }
    c.globalAlpha = 1;
  }
  /** The player's ship at its mooring, bobbing, with foam at the waterline. */
  private homeShip(c: Ctx, t: number) {
    const im = this.img["sea:homeship"];
    if (!im) return;
    const [x, y] = this.P(MOORING[0], MOORING[1], -SLAB), s = 0.62, bob = Math.round(Math.sin(t / 510) * 2);
    c.fillStyle = "rgba(233,251,255,.45)";
    c.beginPath();
    c.ellipse(x, y + 4, 132 * s, 15 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.drawImage(im, Math.round(x - (im.width / 2) * s), Math.round(y - 214 * s + bob), Math.round(im.width * s), Math.round(im.height * s));
  }
  /** The jetty off the home islet: the way out to the open sea (SPEC-UPDATE-3.md "Entry"). */
  private jetty(c: Ctx) {
    const [x0, y0, x1, y1] = JETTY, z = -SLAB * 0.4;
    c.save();
    c.setTransform(...this.aff(z));
    c.fillStyle = "#4a3320";
    for (let y = y0 + 20; y < y1; y += 44) {
      c.fillRect(x0 - 8, y, 10, 10);
      c.fillRect(x1 - 2, y, 10, 10);
    }
    c.fillStyle = "#a67748";
    c.fillRect(x0, y0, x1 - x0, y1 - y0);
    c.fillStyle = "#7d5634";
    for (let y = y0; y < y1; y += 14) c.fillRect(x0, y, x1 - x0, 3);
    c.strokeStyle = "#2a2018";
    c.lineWidth = 4;
    c.strokeRect(x0, y0, x1 - x0, y1 - y0);
    c.restore();
  }
  private timber(c: Ctx, x: number, y: number) {
    c.fillStyle = "#2a2018";
    c.fillRect(Math.round(x - 24), Math.round(y - 7), 48, 14);
    c.fillStyle = "#c4844c";
    c.fillRect(Math.round(x - 22), Math.round(y - 5), 44, 10);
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
  /** One wooden fence ring per margin add, up to three. */
  private fences(c: Ctx, view: IslandView) {
    for (const f of view.farms) {
      const cx = f.x * 4, cy = f.y * 4 + 10, z = zAt(cx, cy);
      for (let k = (this.rings[f.id] ?? 0) - 1; k >= 0; k--) {
        const r = 120 + k * 28, N = Math.round((Math.PI * 2 * r) / 42);
        const q = Array.from({ length: N + 1 }, (_, j) => this.P(cx + Math.cos((j / N) * Math.PI * 2) * r, cy + Math.sin((j / N) * Math.PI * 2) * r, z));
        c.save();
        c.lineJoin = "round";
        for (const dy of [12, 24]) {
          c.beginPath();
          q.forEach((p, i) => (i ? c.lineTo(p[0], p[1] - dy) : c.moveTo(p[0], p[1] - dy)));
          c.strokeStyle = "#2a2018";
          c.lineWidth = 7;
          c.stroke();
          c.strokeStyle = "#c4844c";
          c.lineWidth = 3;
          c.stroke();
        }
        for (const p of q) {
          c.fillStyle = "#2a2018";
          c.fillRect(Math.round(p[0] - 5), Math.round(p[1] - 32), 10, 34);
          c.fillStyle = "#935c33";
          c.fillRect(Math.round(p[0] - 3), Math.round(p[1] - 30), 6, 30);
        }
        c.restore();
      }
    }
  }
  // ---------- liquidity: ground and light rain ----------
  private liquidityGround(c: Ctx, view: IslandView) {
    for (const f of view.farms) {
      const lv = f.liquidity, cx = f.x * 4, cy = f.y * 4 + 20;
      if (lv === "unknown") continue; // neutral ground: never guess
      c.save();
      c.setTransform(...this.aff(zAt(cx, cy) + 1));
      c.beginPath();
      c.ellipse(cx, cy, 190, 150, 0, 0, Math.PI * 2);
      c.fillStyle = lv === "deep" ? "rgba(60,160,70,.26)" : lv === "thin" ? "rgba(214,170,96,.42)" : "rgba(150,170,90,.12)";
      c.fill();
      if (lv === "thin") {
        c.strokeStyle = "rgba(110,68,37,.7)";
        c.lineWidth = 3;
        for (let i = 0; i < 9; i++) {
          const r0 = 40 + ((i * 37) % 110);
          let x = cx + Math.cos(i * 0.7) * r0, y = cy + Math.sin(i * 0.7) * r0 * 0.8;
          c.beginPath();
          c.moveTo(x, y);
          for (let k = 0; k < 3; k++) {
            x += 14 + ((k * 7) % 9);
            y += k % 2 ? 8 : -6;
            c.lineTo(x, y);
          }
          c.stroke();
        }
      }
      c.restore();
    }
  }
  /** Never over a farm that is burning, so rain does not look like it fights fires. */
  private rain(c: Ctx, view: IslandView, t: number) {
    for (const f of view.farms) {
      const lv = f.liquidity;
      if (lv === "thin" || lv === "unknown" || f.ash || (f.position && this.shown[f.id] >= 0.5)) continue;
      const g = this.ground(f.x, f.y), n = lv === "deep" ? 34 : 12;
      c.save();
      c.strokeStyle = "rgba(200,225,255,.55)";
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const x = g[0] + ((i * 97) % 400) - 200, y = g[1] - 300 + ((t * 0.5 + i * 71) % 320);
        c.moveTo(x, y);
        c.lineTo(x - 4, y + 14);
      }
      c.stroke();
      c.restore();
    }
  }

  /** Snow falling over the whole island, as heavy on the last day of the season as on the first, blown by the same wind as the trees. Square flakes: rain, which means a deep market, is streaks. */
  private snowfall(c: Ctx, t: number) {
    if (!this.snowing || this.still.matches) return;
    c.save();
    c.fillStyle = "#ffffff";
    for (const f of FLAKES) {
      c.globalAlpha = f.alpha;
      for (const [x0, y0, i] of f.at) {
        const x = (x0 + this.windT * f.blown + Math.sin(t / 900 + i) * 16) % WORLD_W, y = (y0 + t * f.fall) % WORLD_H;
        c.fillRect(Math.round(x), Math.round(y), f.size, f.size);
      }
    }
    c.restore();
  }

  // ---------- wind, rival crews, stampede ----------
  /** A flag per farm: limp, fluttering, straight out, or torn and snapping. */
  private flags(add: Add, c: Ctx, view: IslandView, t: number) {
    for (const f of view.farms) {
      const w = f.wind;
      if (!w) continue;
      add(f.x * 4 - 150, f.y * 4 + 60, (x, y) => {
        const lift = { low: 0.08, normal: 0.6, high: 1, extreme: 1 }[w], amp = { low: 1, normal: 5, high: 4, extreme: 9 }[w], sp = { low: 900, normal: 260, high: 130, extreme: 60 }[w];
        c.fillStyle = "#2a2018";
        c.fillRect(Math.round(x - 5), Math.round(y - 124), 10, 128);
        c.fillStyle = "#935c33";
        c.fillRect(Math.round(x - 2), Math.round(y - 121), 4, 122);
        const n = 9, part = 8;
        for (const grow of [3, 0]) {
          c.fillStyle = grow ? "#161c2e" : f.colour;
          for (let i = 0; i < n; i++) {
            const torn = w === "extreme" && i >= n - 2, wave = Math.sin(t / sp - i * 0.8) * amp * (i / n);
            const fx = x + 5 + i * part * lift, fy = y - 118 + i * part * (1 - lift) + wave, h = torn ? 10 + ((i * 7) % 9) : 34 - i;
            c.fillRect(Math.round(fx - grow), Math.round(fy - grow), part + 1 + grow * 2, h + grow * 2);
          }
        }
      });
    }
  }
  private rivalCrews(add: Add, c: Ctx, view: IslandView, fr: number) {
    for (const f of view.farms) {
      const r = f.rivals;
      if (!r) continue;
      const way = r.side === "long" ? -1 : 1;
      for (let k = 0; k < r.n; k++) {
        const x0 = f.x * 4 + way * (210 + (k % 2) * 80), y0 = f.y * 4 - 40 + k * 46;
        if (!okAt(x0, y0)) continue;
        add(x0, y0, (x, y) => {
          if (r.side === "long") this.good(c, f.id, x + way * 34, y, 0.45);
          else {
            c.fillStyle = "#2a2018";
            c.fillRect(Math.round(x + 22), Math.round(y - 24), 26, 26);
            c.fillStyle = "#c4844c";
            c.fillRect(Math.round(x + 25), Math.round(y - 21), 20, 20);
          }
          this.pawn(c, ["pP", "pR", "pY"][k % 3], 3, fr + k * 2, x, y, way < 0 ? -1 : 1);
        });
      }
    }
  }
  /** Buyers run to the storefront when the price jumped, away from it when it dropped. */
  private stampede(add: Add, c: Ctx, view: IslandView, fr: number) {
    const s = view.stampede;
    if (!s) return;
    const el = Date.now() - s.since;
    for (let k = 0; k < 14; k++) {
      const run = ((el * 0.22 + k * 67) % 760) / 760, x0 = s.up ? 1560 - run * 620 : 940 + run * 620, y0 = 1205 + ((k * 41) % 130);
      if (!okAt(x0, y0)) continue;
      add(x0, y0, (x, y) => {
        c.fillStyle = "rgba(230,211,166,.75)";
        for (let d = 0; d < 3; d++) {
          const r = 6 + ((fr + d + k) % 4) * 3;
          c.fillRect(Math.round(x + (s.up ? 1 : -1) * (22 + d * 15)), Math.round(y - r), r, r);
        }
        this.pawn(c, ["pY", "pR", "pP"][k % 3], 1, fr * 2 + k, x, y, s.up ? -1 : 1);
      });
    }
  }
  /** The sea's wind: the farm the island follows, else the windiest farm. */
  private seaState(view: IslandView): VolatilityLevel {
    const focus = view.farms.find((f) => f.id === view.focus)?.wind;
    if (focus) return focus;
    const order: VolatilityLevel[] = ["low", "normal", "high", "extreme"];
    return view.farms.reduce<VolatilityLevel | null>((m, f) => (f.wind && (!m || order.indexOf(f.wind) > order.indexOf(m)) ? f.wind : m), null) ?? "normal";
  }
  private gust = (view: IslandView) => view.farms.find((f) => f.id === view.focus)?.wind ?? "normal";
  /** A gale blows streaks across the whole island. */
  private gale(c: Ctx, view: IslandView, t: number) {
    if (this.gust(view) !== "extreme") return;
    c.save();
    c.strokeStyle = "rgba(255,255,255,.5)";
    c.lineWidth = 4;
    c.beginPath();
    for (let i = 0; i < 26; i++) {
      const x = ((t * (1.1 + (i % 4) * 0.2) + i * 397) % (WORLD_W + 400)) - 200, y = 120 + ((i * 271) % (WORLD_H - 240)), len = 120 + (i % 3) * 60;
      c.moveTo(x, y);
      c.lineTo(x + len, y + 6);
    }
    c.stroke();
    c.restore();
  }

  // ---------- danger: attackers, guards, fire ----------
  /** The track from the attackers' home (D) over the farm's fence line (F, danger 0.5) to the farm's wall (E, danger 1). Kept clear of the building so it never hides the animals. */
  private track(f: IslandFarm, side: "long" | "short") {
    const D = side === "long" ? DEN : HILLS, C: Pt = [f.x * 4, f.y * 4 + 20], dx = D[0] - C[0], dy = D[1] - C[1], L = Math.hypot(dx, dy) || 1;
    const F: Pt = [C[0] + (dx / L) * 340, C[1] + (dy / L) * 340], E: Pt = [C[0] + (dx / L) * 160, C[1] + (dy / L) * 160];
    const at = (d: number): Pt => {
      const [A, B, k] = d <= 0.5 ? [D, F, d / 0.5] : [F, E, (d - 0.5) / 0.5];
      return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k];
    };
    return { F, C, at, nx: -dy / L, ny: dx / L, fwd: C[0] >= D[0] ? 1 : -1 };
  }
  private groundLine(c: Ctx, a: Pt, b: Pt) {
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 24));
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const q = this.onGround(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
      if (i) c.lineTo(q[0], q[1]);
      else c.moveTo(q[0], q[1]);
    }
  }
  private trackGround(c: Ctx, view: IslandView) {
    for (const f of view.farms) {
      const pos = f.position;
      if (!pos) continue;
      const tk = this.track(f, pos.side);
      c.save();
      c.lineCap = "round";
      c.lineJoin = "round";
      this.groundLine(c, tk.at(0), tk.F);
      c.strokeStyle = "rgba(110,68,37,.3)";
      c.lineWidth = 22;
      c.stroke();
      if (pos.stop != null) {
        const q = tk.at(pos.stop);
        this.groundLine(c, [q[0] - tk.nx * 110, q[1] - tk.ny * 110], [q[0] + tk.nx * 110, q[1] + tk.ny * 110]);
        c.strokeStyle = "#7fd88f";
        c.lineWidth = 6;
        c.setLineDash([14, 12]);
        c.stroke();
      }
      c.restore();
    }
    for (const [x, y, r, id] of this.ashSpots(view)) {
        if (performance.now() - this.ashAt[id] <= 2600) continue;
        c.save();
        c.setTransform(...this.aff(zAt(x, y) + 1));
        c.fillStyle = "rgba(40,36,34,.8)";
        c.beginPath();
        c.ellipse(x, y, 190 * r, 140 * r, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
    }
  }
  /** A burned farm and its own counter: x, y, scale. The other farms are untouched. */
  private ashSpots(view: IslandView) {
    return view.farms
      .filter((f) => f.ash)
      .flatMap((f) => [[f.x * 4, f.y * 4 + 20, 1, f.id], [COUNTER[f.id][0] * 4, COUNTER[f.id][1] * 4, 0.3, f.id]] as [number, number, number, FarmId][]);
  }
  private smoke(c: Ctx, view: IslandView) {
    const pn = performance.now();
    for (const [x, y, r] of this.ashSpots(view)) {
      const q = this.onGround(x, y);
      for (let i = 0; i < 4; i++) {
        const k = (pn / 2400 + i / 4) % 1;
        c.fillStyle = `rgba(120,116,112,${((1 - k) * 0.5).toFixed(2)})`;
        c.beginPath();
        c.arc(q[0] + (i * 40 - 60) * r, q[1] - 30 - k * 160 * r, (16 + k * 22) * Math.max(0.5, r), 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  private animal(c: Ctx, kind: Animal, mode: "idle" | "run" | "atk", fr: number, x: number, y: number, face: number, alpha = 1) {
    const S =
      kind === "bear"
        ? { idle: ["bearI", 8], run: ["bearR", 5], atk: ["bearA", 9], f: 256, ay: 172, s: 0.8 }
        : { idle: ["bullI", 16], run: ["bullW", 8], atk: ["bullA", 12], f: 320, ay: 205, s: 0.75 };
    const [k, n] = S[mode] as [string, number];
    c.save();
    c.globalAlpha = Math.max(0, alpha);
    this.blit(c, k, (fr % n) * S.f, 0, S.f, S.f, x, y, S.f / 2, S.ay, S.s, face < 0);
    c.restore();
  }
  /** The stable yard beside a farm: always there, so it is always clear whether anyone is on guard. */
  private station(c: Ctx, x: number, y: number) {
    const pts = [
      [-56, -6],
      [56, -6],
      [56, 26],
      [-56, 26],
    ];
    c.save();
    for (const dy of [10, 20]) {
      c.beginPath();
      pts.forEach(([a, b], i) => (i ? c.lineTo(x + a, y + b - dy) : c.moveTo(x + a, y + b - dy)));
      c.closePath();
      c.strokeStyle = "#2a2018";
      c.lineWidth = 6;
      c.stroke();
      c.strokeStyle = "#c4844c";
      c.lineWidth = 2;
      c.stroke();
    }
    for (const [a, b] of pts) {
      c.fillStyle = "#2a2018";
      c.fillRect(x + a - 4, y + b - 30, 8, 32);
      c.fillStyle = "#935c33";
      c.fillRect(x + a - 2, y + b - 28, 4, 28);
    }
    c.restore();
  }
  /** Drawn over the trees: whether anyone is on guard must always be readable. */
  private stationSign(c: Ctx, x: number, y: number, label: string, bg: string) {
    c.save();
    c.font = `700 18px ${this.fontUi}`;
    const w = c.measureText(label).width + 18;
    c.fillStyle = "#2a2018";
    c.fillRect(x - 3, y - 70, 6, 46);
    c.fillRect(Math.round(x - w / 2 - 3), y - 104, Math.round(w + 6), 36);
    c.fillStyle = bg;
    c.fillRect(Math.round(x - w / 2), y - 101, Math.round(w), 30);
    c.fillStyle = "#161c2e";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(label, x, y - 85);
    c.restore();
  }
  private stationSigns(c: Ctx, view: IslandView) {
    for (const f of view.farms) {
      const p = f.position, who = herd(defenderOf(p?.side ?? "long"));
      const label = !p ? "Bull station" : p.stop != null ? `${who} on guard` : `No ${who.toLowerCase()} on guard`;
      const q = this.onGround(f.x * 4 + 180, f.y * 4 - 120);
      this.stationSign(c, q[0], q[1], label, !p ? "#e6d3a6" : p.stop != null ? "#7fd88f" : "#f2c14e");
    }
  }
  private attack(add: Add, c: Ctx, view: IslandView, fr: number, dt: number) {
    const pn = performance.now();
    const fire = (x: number, y: number, s: number, o: number) => add(x, y + 2, (sx, sy) => this.blit(c, "fire", ((fr + o) % 7) * 128, 0, 128, 128, sx, sy, 64, 112, s));
    for (const f of view.farms) add(f.x * 4 + 180, f.y * 4 - 120, (x, y) => this.station(c, x, y));
    for (const f of view.farms) {
      const pos = f.position;
      if (!pos) continue;
      // Nothing gets past the guards: the scene stops at their line.
      const target = Math.min(pos.danger, pos.stop ?? 1);
      const d = (this.shown[f.id] += (target - this.shown[f.id]) * Math.min(1, dt / 600)), moving = Math.abs(target - d) > 0.008, tk = this.track(f, pos.side);
      const face = target < d - 0.008 ? -tk.fwd : tk.fwd, atk = attackerOf(pos.side), n = ATTACKERS[dangerStage(d)];
      for (let k = 0; k < n; k++) {
        const row = Math.ceil(k / 2), q = tk.at(Math.max(0, d - row * 0.05)), side = (k % 2 ? 1 : -1) * row * 40;
        add(q[0] + tk.nx * side, q[1] + tk.ny * side, (x, y) => this.animal(c, atk, moving ? "run" : d >= 0.5 ? "atk" : "idle", fr + k * 2, x, y, face));
      }
      if (pos.stop != null) {
        const q = tk.at(pos.stop), fight = n > 0 && d >= pos.stop - 0.03;
        for (let k = -1; k <= 1; k++) add(q[0] + tk.nx * k * 60, q[1] + tk.ny * k * 60 + 12, (x, y) => this.animal(c, defenderOf(pos.side), fight ? "atk" : "idle", fr + k + 1, x, y, -tk.fwd));
      }
      if (d >= 0.5) for (const s of [-50, 50]) fire(tk.F[0] + tk.nx * s, tk.F[1] + tk.ny * s, 0.55 + (d - 0.5), s > 0 ? 3 : 0);
      if (d >= 0.75) {
        for (const [dx, dy, o] of FIRES) fire(tk.C[0] + dx, tk.C[1] + dy, 0.9, o);
        const F = FLOW[f.id]; // the pile and the path to its counter
        for (const [i, p] of [F.pile, ...F.route.slice(0, -1)].entries()) fire(p[0] * 4 + 30, p[1] * 4, 0.6, i * 2);
      }
    }
    this.fights = this.fights.filter((h) => pn - h.t0 < 2800);
    for (const h of this.fights) {
      const e = (pn - h.t0) / 2800, tk = this.track(view.farms.find((f) => f.id === h.farm)!, h.side), alpha = e > 0.7 ? (1 - e) / 0.3 : 1;
      const loser = h.overrun ? defenderOf(h.side) : attackerOf(h.side), winner = h.overrun ? attackerOf(h.side) : defenderOf(h.side);
      // Held: both move back toward the forest, attackers fleeing first. Overrun: both move to the farm, guards fleeing.
      const run = (v: number) => Math.max(0, Math.min(1, h.at + (h.overrun ? 1 : -1) * v)), dir = h.overrun ? tk.fwd : -tk.fwd;
      const lq = tk.at(run(e * 1.1 + 0.03)), wq = tk.at(run(e * 0.7));
      for (let k = -1; k <= 1; k++) {
        add(lq[0] + tk.nx * k * 40, lq[1] + tk.ny * k * 40, (x, y) => this.animal(c, loser, "run", fr + k + 1, x, y, dir, alpha));
        add(wq[0] + tk.nx * k * 60, wq[1] + tk.ny * k * 60 + 12, (x, y) => {
          this.animal(c, winner, "atk", fr + k + 1, x, y, dir, alpha);
          if (e < 0.5) {
            c.fillStyle = `rgba(230,214,170,${(0.6 - e).toFixed(2)})`;
            c.beginPath();
            c.arc(x + dir * 50, y - 10, 26 + e * 40, 0, Math.PI * 2);
            c.fill();
          }
        });
      }
    }
    for (const [x, y, r, id] of this.ashSpots(view)) if (pn - this.ashAt[id] < 3200) for (const [dx, dy, o] of FIRES) fire(x + dx * r, y + (dy + 60) * r, 1.1 * Math.max(0.5, r), o);
  }
  private drawBandits(c: Ctx, fr: number) {
    const pn = performance.now(), [gx, gy] = GATE;
    for (const b of this.bandits) {
      const e = pn - b.t0;
      if (e < 0) continue;
      const H = this.onGround(gx + 190 + b.k * 40, gy + 120), T = this.onGround(gx + 70 + b.k * 26, gy + 14), A = this.onGround(gx + 300 + b.k * 50, gy + 220);
      const away = e >= 1000, k = away ? Math.min(1, (e - 1000) / 1200) : Math.min(1, e / 500), from = away ? T : H, to = away ? A : T;
      const x = from[0] + (to[0] - from[0]) * k, y = from[1] + (to[1] - from[1]) * k;
      c.save();
      c.globalAlpha = e > 1800 ? Math.max(0, (2200 - e) / 400) : 1;
      this.blit(c, e >= 500 && !away ? "thiefA" : "thiefR", ((fr + b.k) % 6) * 192, 0, 192, 192, x, y, 96, 128, 0.85, !away);
      if (away) this.blit(c, "Gs", 0, 0, 128, 128, x, y - 60, 64, 96, 0.5);
      c.restore();
    }
  }
  /** Boats and the odd shark pass by. Decoration only. */
  private sea(c: Ctx, t: number) {
    const pn = performance.now(), S = -SLAB;
    const pt = this.P(2180, 820, S);
    this.blit(c, "pirT", (Math.floor(t / 140) % 8) * 128, 0, 128, 192, pt[0], pt[1], 64, 170, 1);
    const bt = this.P(2120, 300 + Math.sin(t / 4000) * 80, S);
    this.blit(c, "boat", (Math.floor(t / 150) % 8) * 256, 0, 256, 256, bt[0], bt[1], 128, 170, 0.7);
    if (pn > this.nextSea) {
      this.nextSea = pn + 4000 + Math.random() * 7000;
      const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
      const lane = pick<[Pt, Pt]>([
        [[-900, 1580], [2300, 1580]],
        [[2260, -500], [2260, 1500]],
        [[-800, -640], [2200, -640]],
        [[-980, 260], [-980, 1450]],
      ]);
      const [a, b] = Math.random() < 0.5 ? lane : [lane[1], lane[0]];
      this.seaTrips.push({ k: pick(["sbIdle", "sbBomb", "sbHarp", "sbPad", "shark"]), a, b, t0: pn, dur: 18000 + Math.random() * 9000 });
    }
    this.seaTrips = this.seaTrips.filter((e) => pn - e.t0 < e.dur);
    for (const e of this.seaTrips) {
      const u = (pn - e.t0) / e.dur, q = this.P(e.a[0] + (e.b[0] - e.a[0]) * u, e.a[1] + (e.b[1] - e.a[1]) * u + Math.sin(pn / 600) * 6, S);
      const left = this.P(e.b[0], e.b[1], S)[0] < this.P(e.a[0], e.a[1], S)[0];
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, u * 8, (1 - u) * 8));
      this.blit(c, e.k, (Math.floor(t / 120) % (e.k === "shark" ? 7 : 8)) * 192, 0, 192, 192, q[0], q[1], 96, 140, 0.95, left);
      c.restore();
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
    const base = this.P(960, 1040, zAt(960, 1040));
    for (const f of view.farms) {
      if (f.position?.shield == null) continue;
      const [cx, cy] = COUNTER[f.id], q = this.ground(cx, cy), x = q[0], y = q[1] - 320 + Math.sin(t / 520 + cx) * 8;
      c.save();
      c.setLineDash([6, 8]);
      c.lineDashOffset = -t / 40;
      c.strokeStyle = "rgba(250,238,109,.9)";
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(x, y + 60);
      c.lineTo(x, q[1] - 125);
      c.stroke();
      c.restore();
      c.save();
      c.translate(x, y);
      c.scale(1.2, 1.2);
      this.shieldAt(c, 0, 0, f.colour, f.position.shield, t, false);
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
  /** A farm's counter in the market square: awning in its colour, its market on the board. */
  private counter(c: Ctx, x: number, y: number, f: IslandFarm) {
    x = Math.round(x);
    y = Math.round(y);
    const box = (col: string, dx: number, dy: number, w: number, h: number) => {
      c.fillStyle = col;
      c.fillRect(x + dx, y + dy, w, h);
    };
    box("#2a2018", -42, -80, 7, 80);
    box("#2a2018", 35, -80, 7, 80);
    box("#2a2018", -49, -92, 98, 22);
    for (let i = 0; i < 6; i++) box(i % 2 ? "#fff6e3" : f.colour, -46 + i * 15.4, -89, 15.4, 16);
    box("#2a2018", -47, -36, 94, 36);
    box("#c4844c", -44, -33, 88, 10);
    box("#935c33", -44, -23, 88, 20);
    c.font = `700 18px ${this.fontUi}`;
    const w = Math.round(Math.max(52, c.measureText(f.ticker).width + 14));
    box("#2a2018", -w / 2 - 3, -122, w + 6, 30);
    box(f.position ? "#fff6e3" : "#e6d3a6", -w / 2, -119, w, 24);
    c.fillStyle = "#161c2e";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(f.ticker, x, y - 106);
  }
  /** Lit at a farm whose market is shut. */
  private lantern(c: Ctx, x: number, y: number, t: number) {
    x = Math.round(x);
    y = Math.round(y);
    c.fillStyle = `rgba(250,200,80,${(0.24 + Math.sin(t / 300) * 0.07).toFixed(2)})`;
    c.beginPath();
    c.arc(x + 29, y - 106, 52, 0, Math.PI * 2);
    c.fill();
    for (const [col, dx, dy, w, h] of [
      ["#2a2018", -4, -136, 8, 136],
      ["#2a2018", -4, -136, 36, 6],
      ["#2a2018", 17, -128, 24, 38],
      ["#f2c14e", 20, -125, 18, 32],
      ["#faee6d", 25, -118, 8, 16],
    ] as const) {
      c.fillStyle = col;
      c.fillRect(x + dx, y + dy, w, h);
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

  private paintWater(tile: Img) {
    const cv = document.createElement("canvas");
    cv.width = WORLD_W;
    cv.height = WORLD_H;
    const x = cv.getContext("2d")!;
    x.imageSmoothingEnabled = false;
    x.fillStyle = x.createPattern(tile, "repeat") ?? "#47aba9";
    x.fillRect(0, 0, WORLD_W, WORLD_H);
    still(cv, (im) => (this.water = im));
    return cv;
  }

  // ---------- frame ----------
  private draw(t: number) {
    if (this.thT != null && this.thT !== this.th) {
      // Under the fingers the island turns with them; from the keys it eases round.
      this.th = this.ptrs.size >= 2 ? this.thT : this.th + (this.thT - this.th) * 0.35;
      if (Math.abs(this.thT - this.th) < 0.002) this.th = this.thT;
      this.turnedAt = performance.now();
    }
    this.positionOverlays();
    this.season(t);
    const c = this.ctx, view = this.getView();
    for (const f of view.farms) this.syncEvents(f);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    if (!this.water && this.img.wbg) this.water = this.paintWater(this.img.wbg);
    if (this.water) c.drawImage(this.water, 0, 0);
    else {
      c.fillStyle = "#47aba9";
      c.fillRect(0, 0, WORLD_W, WORLD_H);
    }
    this.waves(c, view);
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
    this.sea(c, t);
    const pj = this.buildProj();
    if (pj) {
      c.drawImage(pj, 0, 0);
      if (progress < 1) requestAnimationFrame(() => setProgress(1)); // after this frame is on screen
    }

    const dt = Math.min(200, t - (this.lastT || t));
    this.lastT = t;
    this.windT += dt * { low: 0.45, normal: 1, high: 2, extreme: 3.4 }[this.gust(view)];
    const moods = new Map<FarmId, number>();
    for (const { id, position: p } of view.farms) {
      this.syncFlows(id, p);
      if (p) moods.set(id, p.margin ? Math.max(-0.6, Math.min(2.5, (p.pnl / p.margin) * 40)) : 0);
    }
    this.stepFlow(dt, moods);
    this.stepTrips(dt);

    // Rings around the open farm (wider with a fence) and the farm the trade sheet is on.
    for (const s of view.farms) {
      const sel = view.selected === s.id, open = !!s.position;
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
    {
      const [x, y] = HALL.court;
      c.save();
      c.transform(...this.aff(zAt(x, y)));
      c.fillStyle = "#d9c79c";
      c.strokeStyle = "#7a6440";
      c.lineWidth = 6;
      c.beginPath();
      c.ellipse(x, y, 205, 95, 0, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.strokeStyle = "rgba(122,100,64,.45)";
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(x, y, 150, 66, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    this.liquidityGround(c, view);
    this.trackGround(c, view);
    this.fences(c, view);
    this.jetty(c);

    // Everything standing on the ground, back to front.
    const sp: { y: number; f: () => void }[] = [], fr = Math.floor(t / 100);
    const add: Add = (x, y, f) => {
      const q = this.onGround(x, y);
      sp.push({ y: this.depth(x, y), f: () => f(q[0], q[1]) });
    };
    // Your ship, moored off the end of the jetty: tap it (or the sign) to set sail.
    sp.push({ y: this.depth(MOORING[0], MOORING[1]), f: () => this.homeShip(c, t) });
    for (const [k, x, y] of DECO) if (okAt(x, y)) add(x, y, (sx, sy) => this.blit(c, k, 0, 0, 64, 64, sx, sy, 32, 48));
    for (const [x, y, o, v] of TREES) if (okAt(x, y)) add(x, y, (sx, sy) => this.tree(c, sx, sy, o, t, v));
    standing(this.snow).forEach(([x, y], i) => add(x, y, (sx, sy) => this.blit(c, "snowman", i * 32, 0, 32, 64, sx, sy, 16, 60, 2)));
    add(SPOTS.mine.x, SPOTS.mine.y, (x, y) => {
      this.blit(c, "mine", 0, 0, 192, 128, x, y, 96, 112, 1.2);
      if (Math.floor(t / 300) % 5 === 0) {
        c.fillStyle = "#faee6d";
        c.fillRect(x - 30 + (fr % 3) * 22, y - 76, 5, 5);
      }
    });
    add(SPOTS.home.x, SPOTS.home.y, (x, y) => this.blit(c, "house", 0, 0, 128, 192, x, y, 64, 165));
    add(SPOTS.hall.x, SPOTS.hall.y, (x, y) => this.blit(c, "houseR", 0, 0, 128, 192, x, y, 64, 165, 1.95));
    for (const fx of HALL.flags)
      add(fx, 430, (x, y) => {
        const w = Math.sin(t / 260 + fx) * 6;
        c.fillStyle = "#4a3726";
        c.fillRect(x - 3, y - 150, 6, 150);
        c.fillStyle = "#f2c14e";
        c.beginPath();
        c.moveTo(x + 3, y - 148);
        c.lineTo(x + 52 + w, y - 132);
        c.lineTo(x + 3, y - 112);
        c.fill();
        c.fillStyle = "#d42a1f";
        c.fillRect(x + 3, y - 140, 22, 8);
      });
    for (const [bx, by] of HALL.beds)
      add(bx, by, (x, y) => {
        c.fillStyle = "#3f7d3a";
        c.beginPath();
        c.ellipse(x, y - 10, 22, 14, 0, 0, Math.PI * 2);
        c.fill();
        for (const [col, dx, dy, s] of [["#f7d14a", -10, -18, 5], ["#e8735a", 6, -16, 5], ["#fff6e3", -2, -22, 4]] as const) {
          c.fillStyle = col;
          c.fillRect(x + dx, y + dy, s, s);
        }
      });
    add(SPOTS.tower.x, SPOTS.tower.y, (x, y) => {
      this.blit(c, "tower", 0, 0, 128, 256, x, y, 64, 223);
      this.blit(c, "arch", (fr % 6) * 192, 0, 192, 192, x + 2, y - 126, 96, 122);
    });
    add(...CAVE, (x, y) => this.blit(c, "cave", (Math.floor(t / 160) % 8) * 192, 0, 192, 192, x, y, 96, 168, 1.3));
    add(...DEN, (x, y) => this.blit(c, "deadTree", 0, 0, 384, 320, x, y, 192, 300, 0.8));
    for (const [x0, y0] of [
      [1540, -250],
      [1720, -240],
    ])
      add(x0, y0, (x, y) => this.blit(c, "skull", 0, 0, 64, 128, x, y, 32, 120, 0.8));
    add(GATE[0] + 40, GATE[1] - 74, (x, y) => {
      const e = performance.now() - this.trollT;
      if (e < 900) this.blit(c, "trollW", Math.min(4, Math.floor(e / 180)) * 384, 0, 384, 384, x, y, 192, 285, 0.5, true);
      else this.blit(c, "trollI", (fr % 12) * 384, 0, 384, 384, x, y, 192, 285, 0.5, true);
    });
    this.attack(add, c, view, fr, dt);
    this.flags(add, c, view, t);
    this.rivalCrews(add, c, view, fr);
    this.stampede(add, c, view, fr);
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
    for (const f of view.farms) {
      const [cx, cy] = COUNTER[f.id], p = f.position, n = Math.min(4, this.shop.stock[f.id] ?? 0);
      // Coins on its counter: more while the farm is in profit.
      const coins = p ? Math.max(1, Math.min(7, Math.round(3 + (p.margin ? p.pnl / p.margin : 0) * 30))) : 0;
      add(cx * 4, cy * 4, (x, y) => {
        this.counter(c, x, y, f);
        for (let k = 0; k < n; k++) this.good(c, f.id, x - 30 + (k % 2) * 26, y - 32 - Math.floor(k / 2) * 14, 0.36);
        for (let k = 0; k < coins; k++) this.blit(c, "Gs", 0, 0, 128, 128, x + 30, y - 30 - k * 7, 64, 96, 0.34);
      });
      if (f.closed && okAt(f.x * 4 - 130, f.y * 4 + 100)) add(f.x * 4 - 130, f.y * 4 + 100, (x, y) => this.lantern(c, x, y, t));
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
      const near = this.trips.some((tr) => (tr.kind === "fence" || tr.kind === "back") && Math.hypot(this.tripPos(tr, 0)[0] - GATE[0], this.tripPos(tr, 0)[1] - GATE[1]) < 90);
      add(GATE[0], GATE[1], () => this.gateDraw(c, pn < this.gateOpen || near));
      for (const tr of this.trips)
        for (let k = 0; k < tr.n; k++) {
          const q = this.tripPos(tr, k), mv = !(tr.holding || (tr.wait ?? 0) > 0 || tr.arrived), ag = tr.f[k] ?? (tr.f[k] = agent0()), fc = this.faceOf(ag, q[0]);
          add(q[0], q[1], (x, y) => {
            this.pawn(c, "pB", tr.kind === "fence" ? (mv ? 5 : 4) : mv ? 1 : 0, fr + k * 2, x, y, fc);
            if (tr.kind === "fence") this.timber(c, x, y - 64);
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
    }
    sp.sort((a, b) => a.y - b.y).forEach((s) => s.f());
    this.shields(c, view, t);
    this.stationSigns(c, view);
    this.smoke(c, view);
    this.rain(c, view, t);
    this.snowfall(c, t);
    this.drawBandits(c, fr);
    this.drawClouds(c, t);
    this.gale(c, view, t);

    const now = performance.now();
    this.fx = this.fx.filter((e) => {
      if (e.k === "lbl") {
        const el = now - e.t0;
        if (el > 2600) return false;
        const q = this.onGround(e.wx, e.wy), y = q[1] - 130 - Math.min(1, el / 700) * 44 + (e.small ? 36 : 0);
        c.save();
        c.globalAlpha = el > 2000 ? (2600 - el) / 600 : 1;
        c.font = `700 ${e.small ? 24 : 40}px ${this.fontUi}`;
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        c.lineJoin = "round";
        c.lineWidth = e.small ? 7 : 10;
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
