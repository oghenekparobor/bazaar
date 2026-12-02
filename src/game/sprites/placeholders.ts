// Placeholder art: flat shapes drawn into textures under the real sprite keys.
// Replaced automatically when a sprite in manifest.ts gets a `file`.

import type * as Phaser from "phaser";
import { SPRITES, type SpriteKey } from "./manifest";

type G = Phaser.GameObjects.Graphics;

const WOOD = 0x8b5a2b;
const WOOD_DARK = 0x5e3b1a;
const CLOTH = 0xd9a441;
const SKIN = 0xf1c27d;

const person = (g: G, w: number, h: number, shirt: number) => {
  g.fillStyle(shirt).fillRoundedRect(w / 2 - 9, h * 0.38, 18, h * 0.42, 5);
  g.fillStyle(0x3a3a5a).fillRect(w / 2 - 8, h * 0.78, 6, h * 0.22).fillRect(w / 2 + 2, h * 0.78, 6, h * 0.22);
  g.fillStyle(SKIN).fillCircle(w / 2, h * 0.24, 8);
};

const stallBase = (g: G, w: number, h: number) => {
  g.fillStyle(WOOD).fillRect(10, h * 0.45, w - 20, h * 0.45);
  g.fillStyle(WOOD_DARK).fillRect(12, h * 0.15, 6, h * 0.75).fillRect(w - 18, h * 0.15, 6, h * 0.75);
};

const awning = (g: G, w: number, h: number, a: number, b: number) => {
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle(i % 2 ? a : b).fillRect(4 + (i * (w - 8)) / stripes, h * 0.05, (w - 8) / stripes + 1, h * 0.18);
  }
};

const crates = (g: G, w: number, h: number, full: boolean) => {
  for (let i = 0; i < 3; i++) {
    const x = 20 + i * ((w - 40) / 3);
    g.fillStyle(0xc68642).fillRect(x, h * 0.32, (w - 40) / 3 - 4, h * 0.16);
    g.lineStyle(2, WOOD_DARK).strokeRect(x, h * 0.32, (w - 40) / 3 - 4, h * 0.16);
    if (full) g.fillStyle(0x6aa84f).fillRect(x + 3, h * 0.29, (w - 40) / 3 - 10, 5);
    else g.fillStyle(0xffffff).fillRect(x + 6, h * 0.36, 14, 8); // IOU tag
  }
};

const WATER = 0x3a7bd5;
const WATER_LIGHT = 0x8fc1f0;

/** Flood water: a flat isometric pool with a lighter ripple. */
const water = (g: G, w: number, h: number, top: number) => {
  g.fillStyle(WATER, 0.85).fillEllipse(w / 2, top + (h - top) / 2, w, h - top);
  g.lineStyle(2, WATER_LIGHT, 0.9).strokeEllipse(w / 2, top + (h - top) / 2, w * 0.6, (h - top) * 0.5);
};

const DRAW: Record<SpriteKey, (g: G, w: number, h: number) => void> = {
  "trader-idle": (g, w, h) => person(g, w, h, 0x3d85c6),
  "trader-backpack": (g, w, h) => {
    person(g, w, h, 0x3d85c6);
    g.fillStyle(WOOD).fillRoundedRect(w / 2 + 5, h * 0.36, 11, h * 0.3, 3);
  },
  "trader-cart": (g, w, h) => {
    person(g, 28, h, 0x3d85c6);
    g.fillStyle(WOOD).fillRect(28, h * 0.45, w - 30, h * 0.3);
    g.fillStyle(WOOD_DARK).fillCircle(38, h * 0.82, 7).fillCircle(w - 10, h * 0.82, 7);
  },
  "trader-caravan": (g, w, h) => {
    person(g, 28, h, 0x3d85c6);
    g.fillStyle(0x9e9e9e).fillEllipse(48, h * 0.55, 30, 18); // donkey
    g.fillStyle(CLOTH).fillRoundedRect(62, h * 0.2, w - 64, h * 0.55, 10);
    g.fillStyle(WOOD_DARK).fillCircle(70, h * 0.85, 7).fillCircle(w - 8, h * 0.85, 7);
  },

  "stall-closed": (g, w, h) => {
    stallBase(g, w, h);
    g.fillStyle(0x7f7f7f).fillRect(4, h * 0.05, w - 8, h * 0.18);
    g.fillStyle(WOOD_DARK).fillRect(20, h * 0.3, w - 40, h * 0.15);
  },
  "stall-long": (g, w, h) => {
    stallBase(g, w, h);
    awning(g, w, h, 0xcc3333, 0xffffff);
    crates(g, w, h, true);
  },
  "stall-short": (g, w, h) => {
    stallBase(g, w, h);
    awning(g, w, h, 0x6d4c9f, 0xffffff);
    crates(g, w, h, false);
  },
  "stall-flooding": (g, w, h) => {
    stallBase(g, w, h);
    awning(g, w, h, 0xcc3333, 0xffffff);
    water(g, w, h, h * 0.6);
  },
  "stall-washed": (g, w, h) => {
    // Only a tilted post and a few planks are left in a puddle.
    g.fillStyle(WATER, 0.5).fillEllipse(w / 2, h * 0.85, w - 10, h * 0.25);
    g.fillStyle(WOOD_DARK).fillRect(18, h * 0.45, 6, h * 0.42);
    g.fillStyle(WOOD).fillRect(30, h * 0.78, 34, 6).fillRect(w - 52, h * 0.82, 28, 5);
  },

  "good-meat": (g, w, h) => {
    g.fillStyle(0xb8323a).fillEllipse(w / 2, h / 2, w - 6, h - 6);
    g.fillStyle(0xf3e3d3).fillCircle(w - 6, h / 2, 4);
  },
  "good-fish": (g, w, h) => {
    g.fillStyle(0x4f8fc0).fillEllipse(w / 2 - 4, h / 2, w - 12, h - 4);
    g.fillTriangle(w - 10, h / 2, w, 2, w, h - 2);
  },
  "good-grain": (g, w, h) => {
    g.fillStyle(0xe0b84c).fillRoundedRect(4, 6, w - 8, h - 8, 6);
    g.fillStyle(0xc9982a).fillRect(w / 2 - 6, 2, 12, 6);
  },

  "buyer-walk": (g, w, h) => person(g, w, h, 0x93c47d),
  "buyer-happy": (g, w, h) => person(g, w, h, 0x6aa84f),
  "buyer-angry": (g, w, h) => {
    person(g, w, h, 0xcc4125);
    g.fillStyle(0xffffff).fillRect(w - 10, 2, 10, 8);
  },

  "chest-0": (g, w, h) => chest(g, w, h, 0),
  "chest-1": (g, w, h) => chest(g, w, h, 1),
  "chest-2": (g, w, h) => chest(g, w, h, 2),
  "chest-3": (g, w, h) => chest(g, w, h, 3),
  "chest-4": (g, w, h) => chest(g, w, h, 4),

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

function chest(g: G, w: number, h: number, step: number) {
  g.fillStyle(WOOD).fillRoundedRect(2, h * 0.35, w - 4, h * 0.62, 4);
  g.fillStyle(WOOD_DARK).fillRoundedRect(0, h * 0.25, w, h * 0.18, 4);
  for (let i = 0; i < step; i++) g.fillStyle(0xf1c232).fillCircle(8 + i * ((w - 16) / 3), h * 0.22, 5);
}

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
