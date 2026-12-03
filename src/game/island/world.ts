// The Market Day island: terrain levels, stairs, decoration and walking routes (Market Day v8 design).
// Ground pixels: 64 px tiles on a 30 × 20 grid (1920 × 1280). Farm and route points are in island units (× 4 = ground px).

import type { FarmId } from "../farms";

/** Terrain level per tile: '.' water, 0 beach, 1–3 raised ground. */
export const MAP = [
  "..............................",
  "..............................",
  "..1111111111111111122222221...",
  "..11111123332222111222222211..",
  ".012222123332222111222222211..",
  ".012222122222222111222222211..",
  ".012222122222222111222222211..",
  ".012222122222222111222222211..",
  ".011111122222222111222222211..",
  ".011111111111111111111111110..",
  ".01111111111111111111111111000",
  "..1111111111111111111111111000",
  "..1111111111111111111111111000",
  "..111111111111111111222221100.",
  "..11111111111111111122222110..",
  "..1111111111111111111111111...",
  "..1111111111111111111111111...",
  "...11111111111111111111111....",
  ".00...........................",
  ".00...........................",
];

export const STAIRS: [number, number][] = [
  [14, 9],
  [19, 9],
  [5, 8],
  [11, 5],
  [22, 15],
];

export const DECO: [string, number, number][] = [
  ["d06", 1330, 300], ["d05", 1560, 270], ["d04", 1530, 400], ["d05", 1320, 420], ["d04", 1380, 230], ["d08", 300, 680], ["d09", 470, 700],
  ["d07", 900, 640], ["d01", 1000, 690], ["d02", 1030, 710], ["d11", 1270, 520], ["d12", 1680, 470], ["d13", 1220, 260], ["d10", 720, 1000],
  ["d08", 1400, 1060], ["d03", 430, 960], ["d14", 1500, 940], ["d07", 240, 420], ["d09", 1100, 330], ["d10", 410, 300], ["d08", 1820, 700],
  ["d09", 100, 400], ["d07", 120, 1200],
];

/** x, y, animation offset, tint (0 green, 1 yellow, 2 orange). */
export const TREES: [number, number, number, number][] = [
  [600, 300, 0, 0], [700, 270, 1, 1], [800, 300, 2, 0], [640, 410, 3, 2], [760, 420, 1, 0], [870, 370, 0, 1], [560, 380, 2, 0], [190, 260, 1, 1],
  [270, 220, 3, 2], [150, 300, 2, 0], [1250, 180, 0, 1], [1630, 200, 2, 0], [1700, 340, 1, 2], [1050, 180, 1, 0], [1140, 230, 3, 1], [1260, 640, 3, 0],
  [1180, 620, 1, 1], [1660, 640, 0, 2], [1740, 560, 2, 0], [420, 590, 0, 1], [560, 640, 1, 0], [1060, 650, 0, 2], [1340, 860, 2, 1], [1420, 830, 0, 0],
  [1500, 880, 3, 2], [1560, 840, 1, 1], [1650, 920, 2, 0], [1600, 1040, 3, 1], [330, 1060, 1, 2], [180, 1010, 2, 0], [250, 1050, 0, 1], [1260, 990, 0, 0],
  [1700, 1060, 1, 2],
];

export const WALKERS = [
  { a: [400, 640], b: [880, 640], sp: 0.00004, k: "pP", o: 0 },
  { a: [1180, 760], b: [1560, 690], sp: 0.00005, k: "pY", o: 0.5 },
];

export const SHEEP: [number, number, number][] = [
  [520, 790, 0],
  [600, 840, 1.7],
  [540, 870, 3.1],
  [620, 780, 4.4],
];

/** Landmarks in ground px. */
export const SPOTS = {
  home: { x: 330, y: 470, w: 128, h: 175 },
  chest: { x: 260, y: 650, w: 88, h: 62 },
  shop: { x: 960, y: 1040, w: 320, h: 210 },
  tower: { x: 180, y: 860, w: 120, h: 240 },
  mine: { x: 1440, y: 340 },
};

/** Harvest routes per farm, island units: farmer crop → pile, farmhands pile → storefront. */
export const FLOW: Record<FarmId, { crop: number[]; via?: number[][]; pile: number[]; route: number[][] }> = {
  lumber: { crop: [162, 104], pile: [232, 106], route: [[232, 140], [232, 166], [230, 240], [228, 263]] },
  meat: { crop: [140, 208], pile: [176, 222], route: [[200, 246], [222, 263]] },
  gold: { crop: [362, 86], via: [[360, 104], [360, 124]], pile: [345, 134], route: [[312, 134], [312, 140], [312, 166], [275, 240], [256, 263]] },
};

/** Images in public/assets/ts (Tiny Swords by Pixel Frog). */
export const IMGS = [
  "t1", "t2", "t4", "t5", "wbg", "foam2", "shadow2", "arch", "mine", "elev", "shadow", "flat", "foam", "r1", "r2", "r3", "r4", "tree", "sheep",
  "W", "M", "G", "Gs", "house", "houseR", "tower", "castle", "pB", "pR", "pP", "pY", "war", "boom",
  "d01", "d02", "d03", "d04", "d05", "d06", "d07", "d08", "d09", "d10", "d11", "d12", "d13", "d14",
];

export const ZL = 34;
export const SLAB = 30;
export const ROT = 0.7;
export const WORLD_W = 1920;
export const WORLD_H = 1280;

/** Terrain level at a tile, -1 for water or off the map. */
export const lv = (tx: number, ty: number) => {
  const r = MAP[ty];
  if (!r) return -1;
  const ch = r[tx];
  return ch == null || ch === "." ? -1 : +ch;
};

export const isStair = (tx: number, ty: number) => STAIRS.some(([a, b]) => a === tx && b === ty);

/** Height (px) of the ground at a ground point, ramps on stairs. */
export const zAt = (gx: number, gy: number) => {
  const tx = Math.floor(gx / 64), ty = Math.floor(gy / 64), L = Math.max(0, lv(tx, ty));
  if (isStair(tx, ty)) {
    const up = Math.max(0, lv(tx, ty - 1)), f = gy / 64 - ty;
    return (up + (L - up) * f) * ZL;
  }
  if (L === 0 && lv(tx, ty - 1) >= 1) return Math.max(0, lv(tx, ty - 1)) * ZL;
  return L * ZL;
};

/** A sprite can stand here (raised ground, not on a cliff face). */
export const okAt = (x: number, y: number) => {
  const tx = Math.floor(x / 64), ty = Math.floor(y / 64), l = lv(tx, ty);
  return l >= 1 && l >= lv(tx, ty - 1);
};
