// The Market Day island: canvas renderer, harvest animation and camera (port of the Market Day v8 design).
// It reads a snapshot from the store each frame (getView) and never does trading maths itself.
// The world is a 1920 × 1280 canvas inside a CSS-transformed div; the camera pans, zooms and rotates it.
// Overlay labels in the DOM carry data-wx / data-wy (island units) and are placed here every frame.

import type { FarmId } from "../farms";
import { DECO, FLOW, IMGS, ROT, SHEEP, SLAB, SPOTS, STAIRS, TREES, WALKERS, WORLD_H, WORLD_W, ZL, isStair, lv, okAt, zAt } from "./world";

export interface IslandFarm {
  id: FarmId;
  x: number;
  y: number;
}

/** What the island draws this frame. */
export interface IslandView {
  farms: IslandFarm[];
  /** The open position, if any. */
  position: { farm: FarmId; leverage: number; pnl: number; margin: number } | null;
  /** 0..1, how close the flood (liquidation) is. */
  risk: number;
  /** A farm the trade sheet is open on. */
  selected: FarmId | null;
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

const INK = { water: "#4aa8cc", foam: "#a6dcea", gold: "#f2c14e", goldD: "#c8922a" };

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
  private foamT: Pt[] = [];
  private parts: { x: number; y: number; vx: number; vy: number; life: number; col: string }[] = [];
  private fx: { k: "boom" | "coin"; x: number; y: number; t0: number }[] = [];
  private flows: Partial<Record<FarmId, Flow>> = {};
  private shop = { stock: {} as Partial<Record<FarmId, number>>, cust: [] as Agent[], spawn: 800 };
  private flash = 0;
  private lastT = 0;
  private lastFrame = 0;
  private raf = 0;
  private clouds = [
    [0, 160, 1.1],
    [0.22, 520, 0.8],
    [0.45, 300, 1.3],
    [0.63, 760, 0.9],
    [0.82, 420, 1],
  ];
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

  // ---------- projection ----------
  private aff(z = 0): [number, number, number, number, number, number] {
    const co = Math.cos(this.th), si = Math.sin(this.th), a = 0.86 * co, c = -0.86 * si, b = 0.6 * si, d = 0.6 * co;
    return [a, b, c, d, 960 - a * 960 - c * 672, 700 - b * 960 - d * 672 - z];
  }
  /** Ground px (and height) → world canvas px. */
  P(gx: number, gy: number, z = 0): Pt {
    const [a, b, c, d, e, f] = this.aff(z);
    return [a * gx + c * gy + e, b * gx + d * gy + f];
  }
  private depth(gx: number, gy: number) {
    const co = Math.cos(this.th), si = Math.sin(this.th);
    return (gx - 960) * si + (gy - 672) * co;
  }
  /** Island units → world canvas px, standing on the ground. */
  ground(x: number, y: number): Pt {
    return this.P(x * 4, y * 4, zAt(x * 4, y * 4));
  }

  // ---------- camera ----------
  private clampS(s: number) {
    return Math.min(4, Math.max(0.25, s));
  }
  private clampCam(c: Island["cam"]) {
    const vw = window.innerWidth, vh = window.innerHeight, s = this.clampS(c.s);
    return { s, x: Math.min(vw * 0.5 - 100 * s, Math.max(vw * 0.5 - 1820 * s, c.x)), y: Math.min(vh * 0.5 - 60 * s, Math.max(vh * 0.5 - 1250 * s, c.y)) };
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
  fitView(anim: boolean) {
    const vw = window.innerWidth, vh = window.innerHeight, narrow = vw < 720;
    const r = narrow ? [320, 260, 1600, 1100] : [80, 170, 1840, 1170];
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

  // ---------- effects the UI triggers ----------
  /** Particles over a farm when a trade ends; a splash and blue screen tint for a flood. */
  burst(farm: IslandFarm, kind: "flood" | "win" | "loss") {
    const q = this.ground(farm.x, farm.y);
    if (kind === "flood") {
      this.fx.push({ k: "boom", x: q[0], y: q[1], t0: performance.now() });
      this.flash = 30;
    }
    for (let i = 0; i < 22; i++) {
      const col = kind === "flood" ? (i % 2 ? INK.water : INK.foam) : kind === "loss" ? (i % 2 ? "#9a8f80" : "#c9bfae") : i % 2 ? INK.gold : INK.goldD;
      this.parts.push({ x: q[0] / 4 + Math.random() * 16 - 8, y: (q[1] - 60) / 4, vx: (Math.random() - 0.5) * 2.2, vy: -1.6 - Math.random() * 2, life: 24 + Math.random() * 16, col });
    }
    this.clearFlow(farm.id);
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
    return { pts, segs, L, s: 0, dir: 1, carry: false, wait: 0, spd };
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
  private syncFlows(pos: IslandView["position"]) {
    if (pos && !this.flows[pos.farm]) {
      const F = FLOW[pos.farm], nW = pos.leverage >= 5 ? 2 : 1;
      const farmer = this.mkAgent([F.crop, ...(F.via ?? []), F.pile], 0.012);
      const workers = Array.from({ length: nW }, (_, i) => {
        const w = this.mkAgent([F.pile, ...F.route], 0.014);
        w.s = w.L * (0.5 + i * 0.4);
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
    tint("tree", "#f2c84b", 0.42, "treeY");
    tint("tree", "#e0782e", 0.36, "treeO");
  }
  /** One flat canvas per terrain level; buildProj extrudes them for the current rotation. */
  private buildBg() {
    const LY = (this.layers = [0, 1, 2, 3].map(() => {
      const k = document.createElement("canvas");
      k.width = WORLD_W;
      k.height = WORLD_H;
      const x = k.getContext("2d")!;
      x.imageSmoothingEnabled = false;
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
        for (let y = 0; y < 20; y++)
          for (let x = 0; x < 30; x++)
            if (m(x, y)) {
              const [cx, cy] = idx(m, x, y);
              c.drawImage(T, cx * 64, cy * 64, 64, 64, x * 64, y * 64, 64, 64);
            }
        continue;
      }
      if (SH) {
        c.globalAlpha = 0.7;
        for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) if (m(x, y) && !m(x, y + 1)) c.drawImage(SH, x * 64 - 64, y * 64 - 24);
        c.globalAlpha = 1;
      }
      for (let y = 0; y < 20; y++)
        for (let x = 0; x < 30; x++) {
          if (!m(x, y) || m(x, y + 1) || isStair(x, y + 1)) continue;
          const bl = (k: number) => m(k, y) && !m(k, y + 1) && !isStair(k, y + 1), l = bl(x - 1), r = bl(x + 1);
          const col = 5 + (l && r ? 1 : r ? 0 : l ? 2 : 3), row = lv(x, y + 1) < 0 ? 5 : 4;
          c.drawImage(T, col * 64, row * 64, 64, 64, x * 64, (y + 1) * 64, 64, 64);
        }
      for (let y = 0; y < 20; y++)
        for (let x = 0; x < 30; x++)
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
    this.foamT = [];
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 30; x++) {
        const land = lv(x, y) >= 0 || lv(x, y - 1) >= 1;
        if (!land) continue;
        let w = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (lv(x + dx, y + dy) < 0 && !(lv(x + dx, y + dy - 1) >= 1)) w = true;
        if (w) this.foamT.push([x, y]);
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
        c.drawImage(ly.canvas, 0, 0);
      }
      c.filter = "none";
      c.setTransform(...this.aff(top));
      c.drawImage(ly.canvas, 0, 0);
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
  private faceOf(a: Agent, x: number) {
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
  private drawClouds(c: Ctx, t: number) {
    const W = 2600;
    for (const [o, y, s] of this.clouds) {
      const x = ((t * 0.012 * (0.7 + s * 0.3) + o * W) % W) - 340;
      const fa = Math.max(0, Math.min(1, (x - 160) / 260, (1760 - x) / 260));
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
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    if (!this.wPat && this.img.wbg) this.wPat = c.createPattern(this.img.wbg, "repeat");
    c.fillStyle = this.wPat ?? "#47aba9";
    c.fillRect(0, 0, WORLD_W, WORLD_H);
    const ff = Math.floor(t / 110) % 8, f16 = Math.floor(t / 90) % 16;
    for (const [r, x, y, o] of [
      ["r1", 40, 200, 0],
      ["r2", 1880, 400, 3],
      ["r3", 60, 1150, 5],
      ["r4", 1850, 1210, 1],
      ["r2", 1000, 60, 2],
      ["r1", 1880, 960, 4],
      ["r3", 700, 1230, 6],
    ] as const)
      this.blit(c, r, ((ff + o) % 8) * 128, 0, 128, 128, x, y, 64, 70);
    if (this.foamT.length) {
      c.save();
      c.setTransform(...this.aff(-SLAB));
      const f2 = !!this.img.foam2;
      for (const [x, y] of this.foamT) this.blit(c, f2 ? "foam2" : "foam", ((f16 + x + y) % (f2 ? 16 : 8)) * 192, 0, 192, 192, x * 64 + 32, y * 64 + 32, 96, 96);
      c.restore();
    }
    const pj = this.buildProj();
    if (pj) c.drawImage(pj, 0, 0);

    const dt = Math.min(200, t - (this.lastT || t));
    this.lastT = t;
    const pos = view.position;
    this.syncFlows(pos);
    let risk = view.risk;
    const mood = pos && pos.margin ? Math.max(-0.6, Math.min(2.5, (pos.pnl / pos.margin) * 40)) : 0;
    this.stepFlow(dt, !!pos, mood);
    if (this.flash > 0) {
      risk = Math.max(risk, this.flash / 30);
      this.flash--;
    }

    // The flood: a sheet of water rising from the east edge as liquidation gets closer.
    const fw = Math.round(20 + risk * 760), fx0 = 1856 - fw;
    c.save();
    c.setTransform(...this.aff(Math.min(3, risk) * 20));
    c.fillStyle = "rgba(71,171,169,.85)";
    c.fillRect(fx0, 128, fw + 2, 1088);
    c.restore();
    for (let y = 128; y < 1216; y += 64) this.blit(c, "foam", ((ff + (y >> 6)) % 8) * 192, 0, 192, 192, ...this.P(fx0, y + 32, risk * 20), 96, 96, 0.7);

    // Rings around the open farm and the farm the trade sheet is on.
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
      c.arc(s.x * 4, s.y * 4 + 10, 150, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Everything standing on the ground, back to front.
    const sp: { y: number; f: () => void }[] = [], fr = Math.floor(t / 100);
    const add = (x: number, y: number, f: (sx: number, sy: number) => void) => {
      const q = this.P(x, y, zAt(x, y));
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
    });
    add(256, 900, (x, y) => this.pawn(c, "war", 0, fr + 2, x, y, 1));
    add(140, 940, (x, y) => this.pawn(c, "war", 0, fr + 4, x, y, -1));
    add(270, 790, (x, y) => this.pawn(c, "war", 0, fr + 1, x, y, 1));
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
    sp.sort((a, b) => a.y - b.y).forEach((s) => s.f());
    this.drawClouds(c, t);

    const now = performance.now();
    this.fx = this.fx.filter((e) => {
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

