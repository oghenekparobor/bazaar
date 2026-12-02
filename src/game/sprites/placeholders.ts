// Placeholder art: flat shapes drawn into textures under the real sprite keys.
// Replaced automatically when a sprite in manifest.ts gets a `file`.

import type * as Phaser from "phaser";
import { SPRITES, type SpriteKey } from "./manifest";

type G = Phaser.GameObjects.Graphics;
type Kind = "maize" | "cattle" | "trees";
type Produce = "maize" | "meat" | "logs" | "iou";

const WOOD = 0x8b5a2b;
const WOOD_DARK = 0x5e3b1a;
const SKIN = 0xf1c27d;
const WATER = 0x3a7bd5;
const WATER_LIGHT = 0x8fc1f0;
const GOLD = 0xf1c232;

/** Plot textures are 300 × 180; the diamond sits in the lower part, leaving room for anything tall. */
export const PLOT_CENTRE_Y = 105;

const person = (g: G, cx: number, h: number, shirt: number) => {
  g.fillStyle(shirt).fillRoundedRect(cx - 9, h * 0.38, 18, h * 0.42, 5);
  g.fillStyle(0x3a3a5a).fillRect(cx - 8, h * 0.78, 6, h * 0.22).fillRect(cx + 2, h * 0.78, 6, h * 0.22);
  g.fillStyle(SKIN).fillCircle(cx, h * 0.24, 8);
};

const WORKER_SHIRT = 0x3d85c6;

const diamond = (g: G, cx: number, cy: number, w: number, h: number) =>
  g.fillPoints(
    [
      { x: cx, y: cy - h / 2 },
      { x: cx + w / 2, y: cy },
      { x: cx, y: cy + h / 2 },
      { x: cx - w / 2, y: cy },
    ] as Phaser.Math.Vector2[],
    true,
  );

const GROUND: Record<Kind, number> = { maize: 0x9b6b3d, cattle: 0x7fae4f, trees: 0x5f8f3e };

function plot(g: G, kind: Kind, state: "idle" | "work" | "flooding" | "washed") {
  const cx = 150;
  const cy = PLOT_CENTRE_Y;
  if (state === "washed") {
    g.fillStyle(0x6f6150).fillPoints([{ x: 0, y: cy }, { x: cx, y: cy - 75 }, { x: 300, y: cy }, { x: cx, y: cy + 75 }] as Phaser.Math.Vector2[], true);
    g.fillStyle(WATER, 0.45).fillEllipse(cx, cy + 8, 220, 90);
    // A few broken fence rails and a tilted post.
    g.fillStyle(WOOD).fillRect(60, cy + 20, 40, 5).fillRect(190, cy - 10, 34, 5);
    g.fillStyle(WOOD_DARK).fillRect(240, cy - 30, 6, 34);
    return;
  }
  g.fillStyle(GROUND[kind]);
  diamond(g, cx, cy, 300, 150);
  if (kind === "maize") {
    // Furrows along one isometric axis.
    g.lineStyle(3, 0x7a5230, 0.8);
    for (let k = -3; k <= 3; k++) g.lineBetween(cx + k * 24 - 60, cy - k * 12 - 30, cx + k * 24 + 60, cy - k * 12 + 30);
  } else if (kind === "cattle") {
    g.fillStyle(0x8b6a3e).fillRect(cx + 40, cy + 18, 46, 12); // trough
  } else {
    g.fillStyle(WOOD).fillCircle(cx - 70, cy + 22, 7).fillCircle(cx + 72, cy + 30, 7); // stumps
  }
  // Low fence along the plot edges.
  g.lineStyle(3, WOOD, 1);
  const pts = [
    { x: 6, y: cy },
    { x: cx, y: cy - 72 },
    { x: 294, y: cy },
    { x: cx, y: cy + 72 },
  ];
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    g.lineBetween(a.x, a.y - 8, b.x, b.y - 8);
  }
  g.fillStyle(WOOD_DARK);
  for (const p of pts) g.fillRect(p.x - 2, p.y - 16, 4, 16);
  if (state === "work") {
    // Being worked: a trampled, lighter patch at the front.
    g.fillStyle(0xffffff, 0.18).fillEllipse(cx - 10, cy + 34, 120, 40);
  }
  if (state === "flooding") {
    g.fillStyle(WATER, 0.65).fillEllipse(cx + 20, cy, 230, 100);
    g.lineStyle(2, WATER_LIGHT, 0.9).strokeEllipse(cx + 20, cy, 140, 56);
  }
}

function item(g: G, p: Produce, x: number, y: number) {
  if (p === "maize") {
    g.fillStyle(0xe8c547).fillEllipse(x, y, 10, 20);
    g.fillStyle(0x6aa84f).fillTriangle(x - 6, y + 8, x, y - 4, x - 2, y + 10);
  } else if (p === "meat") {
    g.fillStyle(0xb8323a).fillEllipse(x, y, 20, 13);
    g.fillStyle(0xf3e3d3).fillCircle(x + 9, y, 3);
  } else if (p === "logs") {
    g.fillStyle(WOOD).fillRoundedRect(x - 12, y - 5, 24, 10, 4);
    g.fillStyle(0xd9b38c).fillCircle(x + 11, y, 4);
  } else {
    // Empty crate with an IOU tag.
    g.fillStyle(0xc68642).fillRect(x - 11, y - 8, 22, 16);
    g.lineStyle(2, WOOD_DARK).strokeRect(x - 11, y - 8, 22, 16);
    g.fillStyle(0xffffff).fillRect(x - 6, y - 4, 12, 7);
  }
}

/** Piles grow with the crew: 3, 6 or 9 items stacked in a little mound. */
function pile(g: G, p: Produce, size: 1 | 2 | 3) {
  const spots = [
    [32, 36], [18, 38], [46, 38],
    [25, 28], [39, 28], [12, 30],
    [52, 30], [32, 20], [32, 12],
  ];
  for (const [x, y] of spots.slice(0, size * 3)) item(g, p, x, y);
}

function carry(g: G, w: number, h: number, p: Produce) {
  person(g, w / 2, h, WORKER_SHIRT);
  item(g, p, w / 2, h * 0.14); // held over the head
  g.fillStyle(SKIN).fillRect(w / 2 - 10, h * 0.18, 3, 10).fillRect(w / 2 + 7, h * 0.18, 3, 10);
}

function working(g: G, w: number, h: number, tool: "sickle" | "cleaver" | "axe") {
  person(g, 14, h, WORKER_SHIRT);
  g.fillStyle(WOOD_DARK).fillRect(20, h * 0.32, 12, 3); // arm and handle
  g.fillStyle(0xbfc5cc);
  if (tool === "sickle") g.fillEllipse(32, h * 0.26, 10, 14);
  else if (tool === "cleaver") g.fillRect(28, h * 0.2, 8, 12);
  else g.fillTriangle(28, h * 0.18, 36, h * 0.24, 28, h * 0.36);
}

function desk(g: G, w: number, h: number, goods: "none" | "long" | "short") {
  g.fillStyle(WOOD_DARK).fillRect(10, 20, 6, h - 22).fillRect(w - 16, 20, 6, h - 22);
  g.fillStyle(0xd9a441).fillRect(4, 8, w - 8, 16); // awning
  for (let i = 0; i < 6; i++) g.fillStyle(i % 2 ? 0xcc3333 : 0xffffff).fillRect(4 + (i * (w - 8)) / 6, 8, (w - 8) / 6 + 1, 14);
  g.fillStyle(WOOD).fillRect(8, h * 0.52, w - 16, h * 0.42); // counter
  g.fillStyle(0xa8763f).fillRect(8, h * 0.52, w - 16, 7);
  if (goods === "long") for (let i = 0; i < 4; i++) item(g, i % 2 ? "maize" : "logs", 30 + i * 22, h * 0.46);
  if (goods === "short") for (let i = 0; i < 3; i++) item(g, "iou", 34 + i * 26, h * 0.44);
}

function cash(g: G, w: number, h: number, step: number) {
  // A small tray, then up to four bundles of notes topped with coins.
  g.fillStyle(WOOD_DARK).fillRoundedRect(4, h - 12, w - 8, 10, 3);
  for (let i = 0; i < step; i++) {
    g.fillStyle(0x6aa84f).fillRect(10, h - 22 - i * 11, w - 20, 10);
    g.fillStyle(0x93c47d).fillRect(14, h - 20 - i * 11, w - 28, 3);
  }
  if (step > 0) g.fillStyle(GOLD).fillCircle(w / 2 - 8, h - 24 - step * 11 + 4, 5).fillCircle(w / 2 + 8, h - 24 - step * 11 + 4, 5);
}

const water = (g: G, w: number, h: number, top: number) => {
  g.fillStyle(WATER, 0.85).fillEllipse(w / 2, top + (h - top) / 2, w, h - top);
  g.lineStyle(2, WATER_LIGHT, 0.9).strokeEllipse(w / 2, top + (h - top) / 2, w * 0.6, (h - top) * 0.5);
};

const DRAW: Record<SpriteKey, (g: G, w: number, h: number) => void> = {
  "worker-idle": (g, w, h) => person(g, w / 2, h, WORKER_SHIRT),
  "worker-maize": (g, w, h) => working(g, w, h, "sickle"),
  "worker-cattle": (g, w, h) => working(g, w, h, "cleaver"),
  "worker-trees": (g, w, h) => working(g, w, h, "axe"),
  "worker-carry-maize": (g, w, h) => carry(g, w, h, "maize"),
  "worker-carry-meat": (g, w, h) => carry(g, w, h, "meat"),
  "worker-carry-logs": (g, w, h) => carry(g, w, h, "logs"),
  "worker-carry-iou": (g, w, h) => carry(g, w, h, "iou"),

  "farm-maize-idle": (g) => plot(g, "maize", "idle"),
  "farm-maize-work": (g) => plot(g, "maize", "work"),
  "farm-maize-flooding": (g) => plot(g, "maize", "flooding"),
  "farm-maize-washed": (g) => plot(g, "maize", "washed"),
  "farm-cattle-idle": (g) => plot(g, "cattle", "idle"),
  "farm-cattle-work": (g) => plot(g, "cattle", "work"),
  "farm-cattle-flooding": (g) => plot(g, "cattle", "flooding"),
  "farm-cattle-washed": (g) => plot(g, "cattle", "washed"),
  "farm-trees-idle": (g) => plot(g, "trees", "idle"),
  "farm-trees-work": (g) => plot(g, "trees", "work"),
  "farm-trees-flooding": (g) => plot(g, "trees", "flooding"),
  "farm-trees-washed": (g) => plot(g, "trees", "washed"),

  "crop-maize": (g, w, h) => {
    g.fillStyle(0x6aa84f).fillRect(w / 2 - 1, 8, 3, h - 8);
    g.fillTriangle(w / 2, h * 0.5, 0, h * 0.35, w / 2, h * 0.62).fillTriangle(w / 2, h * 0.7, w, h * 0.5, w / 2, h * 0.8);
    g.fillStyle(0xe8c547).fillEllipse(w / 2 + 3, 12, 7, 16);
  },
  "crop-cattle": (g, w, h) => {
    g.fillStyle(0xf4f1ea).fillEllipse(w / 2, h * 0.5, w - 8, h * 0.55);
    g.fillStyle(0x3b3b3b).fillCircle(w * 0.4, h * 0.45, 4).fillCircle(w * 0.62, h * 0.55, 3);
    g.fillStyle(0xf4f1ea).fillCircle(w - 6, h * 0.36, 6);
    g.fillStyle(0x5e5e5e).fillRect(8, h * 0.7, 3, h * 0.3).fillRect(w - 14, h * 0.7, 3, h * 0.3);
  },
  "crop-trees": (g, w, h) => {
    g.fillStyle(WOOD_DARK).fillRect(w / 2 - 3, h * 0.55, 6, h * 0.45);
    g.fillStyle(0x2f6b2f).fillTriangle(w / 2, 0, 2, h * 0.62, w - 2, h * 0.62);
    g.fillStyle(0x3d8b3d).fillTriangle(w / 2, h * 0.12, 6, h * 0.5, w - 6, h * 0.5);
  },

  "pile-maize-1": (g) => pile(g, "maize", 1),
  "pile-maize-2": (g) => pile(g, "maize", 2),
  "pile-maize-3": (g) => pile(g, "maize", 3),
  "pile-meat-1": (g) => pile(g, "meat", 1),
  "pile-meat-2": (g) => pile(g, "meat", 2),
  "pile-meat-3": (g) => pile(g, "meat", 3),
  "pile-logs-1": (g) => pile(g, "logs", 1),
  "pile-logs-2": (g) => pile(g, "logs", 2),
  "pile-logs-3": (g) => pile(g, "logs", 3),
  "pile-iou-1": (g) => pile(g, "iou", 1),
  "pile-iou-2": (g) => pile(g, "iou", 2),
  "pile-iou-3": (g) => pile(g, "iou", 3),

  "desk-empty": (g, w, h) => desk(g, w, h, "none"),
  "desk-long": (g, w, h) => desk(g, w, h, "long"),
  "desk-short": (g, w, h) => desk(g, w, h, "short"),
  "desk-washed": (g, w, h) => {
    g.fillStyle(WATER, 0.5).fillEllipse(w / 2, h * 0.85, w - 10, h * 0.25);
    g.fillStyle(WOOD_DARK).fillRect(22, h * 0.45, 6, h * 0.42);
    g.fillStyle(WOOD).fillRect(40, h * 0.8, 44, 6).fillRect(w - 70, h * 0.84, 36, 5);
  },

  "buyer-walk": (g, w, h) => person(g, w / 2, h, 0x93c47d),
  "buyer-happy": (g, w, h) => person(g, w / 2, h, 0x6aa84f),
  "buyer-angry": (g, w, h) => {
    person(g, w / 2, h, 0xcc4125);
    g.fillStyle(0xffffff).fillRect(w - 10, 2, 10, 8); // waving an IOU
  },

  "cash-0": (g, w, h) => cash(g, w, h, 0),
  "cash-1": (g, w, h) => cash(g, w, h, 1),
  "cash-2": (g, w, h) => cash(g, w, h, 2),
  "cash-3": (g, w, h) => cash(g, w, h, 3),
  "cash-4": (g, w, h) => cash(g, w, h, 4),

  "storm-clouds": (g, w, h) => {
    g.fillStyle(0x5d6673, 0.9)
      .fillCircle(w * 0.3, h * 0.6, w * 0.22)
      .fillCircle(w * 0.55, h * 0.45, w * 0.28)
      .fillCircle(w * 0.75, h * 0.62, w * 0.2);
    g.fillStyle(0x4a525e, 0.9).fillRect(w * 0.12, h * 0.6, w * 0.76, h * 0.22);
  },
  "storm-rain": (g, w, h) => {
    g.lineStyle(2, WATER_LIGHT, 0.9);
    for (let i = 0; i < 9; i++) {
      const x = 4 + ((i * 7) % (w - 8));
      const y = (i * 13) % (h / 2);
      g.lineBetween(x, y, x - 5, y + 16);
      g.lineBetween(x + 3, y + h / 2, x - 2, y + h / 2 + 16);
    }
  },
  "flood-water": (g, w, h) => water(g, w, h, h * 0.55),

  gutter: (g, w, h) => {
    // A dug channel: dark earth with a lighter lip.
    g.fillStyle(0x5a3f22).fillRoundedRect(0, h / 4, w, h / 2, 6);
    g.fillStyle(0x3b2914).fillRoundedRect(4, h / 3, w - 8, h / 3, 4);
  },
  "bell-hanging": (g, w, h) => {
    g.fillStyle(WOOD_DARK).fillRect(w / 2 - 1, 0, 2, 10);
    g.fillStyle(0xd4af37).fillTriangle(4, h - 4, w - 4, h - 4, w / 2, 10);
  },
  "bell-ringing": (g, w, h) => {
    g.fillStyle(0xd4af37).fillTriangle(6, h - 4, w - 2, h - 10, w / 2, 8);
    g.lineStyle(2, 0xd4af37).strokeCircle(w / 2, h / 2, w / 2 - 1);
  },

  hut: (g, w, h) => {
    g.fillStyle(0xc9a26b).fillRect(15, h * 0.42, w - 30, h * 0.55);
    g.fillStyle(0x8e3b2e).fillTriangle(0, h * 0.45, w, h * 0.45, w / 2, 0);
    g.fillStyle(WOOD_DARK).fillRect(w / 2 - 14, h * 0.62, 28, h * 0.35);
  },
  vault: (g, w, h) => {
    g.fillStyle(0x6f6f6f).fillRoundedRect(2, 8, w - 4, h - 10, 6);
    g.fillStyle(0xd4af37).fillCircle(w / 2, h / 2 + 4, 8);
  },
  watchtower: (g, w, h) => {
    g.fillStyle(WOOD_DARK).fillRect(14, 50, 8, h - 50).fillRect(w - 22, 50, 8, h - 50);
    g.lineStyle(3, WOOD).lineBetween(18, 70, w - 18, h - 10).lineBetween(w - 18, 70, 18, h - 10);
    g.fillStyle(WOOD).fillRect(4, 36, w - 8, 18);
    g.fillStyle(0x8e3b2e).fillTriangle(0, 38, w, 38, w / 2, 0);
  },
};

/** Draw a placeholder texture for every sprite that has no file. */
export function makePlaceholders(scene: Phaser.Scene) {
  for (const key of Object.keys(SPRITES) as SpriteKey[]) {
    if (scene.textures.exists(key)) continue;
    const { w, h } = SPRITES[key];
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    DRAW[key](g, w, h);
    g.generateTexture(key, w, h);
    g.destroy();
  }
}
