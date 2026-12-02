// Every sprite the scene uses, named after SPEC.md "Sprites needed".
// To swap in Claude Design's art: put the PNG in public/assets/ and set `file` below.
// Anything without a file is drawn as a simple placeholder shape (see placeholders.ts).

export const SPRITES = {
  // Trader: idle, walking with backpack / cart / caravan
  "trader-idle": { file: null, w: 28, h: 48 },
  "trader-backpack": { file: null, w: 32, h: 50 },
  "trader-cart": { file: null, w: 64, h: 48 },
  "trader-caravan": { file: null, w: 96, h: 56 },

  // Stall (one set, tinted per good by the good icon): closed, full crates, IOU crates, flooding, washed away
  "stall-closed": { file: null, w: 120, h: 96 },
  "stall-long": { file: null, w: 120, h: 96 },
  "stall-short": { file: null, w: 120, h: 96 },
  "stall-flooding": { file: null, w: 120, h: 96 },
  "stall-washed": { file: null, w: 120, h: 96 },

  // Goods shown on each stall
  "good-meat": { file: null, w: 36, h: 28 },
  "good-fish": { file: null, w: 40, h: 22 },
  "good-grain": { file: null, w: 30, h: 34 },

  // Buyer NPC: walking in, queuing happy, queuing angry with IOU, walking out
  "buyer-walk": { file: null, w: 20, h: 40 },
  "buyer-happy": { file: null, w: 20, h: 40 },
  "buyer-angry": { file: null, w: 24, h: 40 },

  // Coin chest: empty to full in five steps
  "chest-0": { file: null, w: 44, h: 34 },
  "chest-1": { file: null, w: 44, h: 34 },
  "chest-2": { file: null, w: 44, h: 34 },
  "chest-3": { file: null, w: 44, h: 34 },
  "chest-4": { file: null, w: 44, h: 34 },

  // Storm: clouds, rain, rising flood water
  "storm-clouds": { file: null, w: 64, h: 64 },
  "storm-rain": { file: null, w: 64, h: 72 },
  "flood-water": { file: null, w: 96, h: 96 },

  // Gutter and bell
  gutter: { file: null, w: 160, h: 24 },
  "bell-hanging": { file: null, w: 28, h: 40 },
  "bell-ringing": { file: null, w: 36, h: 40 },

  // Scenery
  hut: { file: null, w: 150, h: 130 },
  vault: { file: null, w: 70, h: 60 },
  watchtower: { file: null, w: 80, h: 170 },
} as const satisfies Record<string, { file: string | null; w: number; h: number }>;

export type SpriteKey = keyof typeof SPRITES;
