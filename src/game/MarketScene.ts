// The market scene (step 8): static isometric market, three stalls with live price tags,
// and the trader walking from home to a stall with the chosen load.
// Reads and writes only the game store. No maths here: values come from the store.

import * as Phaser from "phaser";
import { GOODS, type Good } from "@/engine/types";
import { gameStore, type GameStore } from "@/store/gameStore";
import {
  FIRE_EDGE,
  GOOD_NAME,
  HOME,
  SQUARE,
  STALLS,
  WATCHTOWER,
  WORLD,
  pathToStall,
  type Point,
} from "./layout";
import { SPRITES, type SpriteKey } from "./sprites/manifest";
import { makePlaceholders } from "./sprites/placeholders";

const WALK_SPEED: Record<GameStore["trip"]["load"], number> = { backpack: 170, cart: 130, caravan: 100 }; // px/s
const TILE_W = 64;
const TILE_H = 32;

interface StallView {
  sprite: Phaser.GameObjects.Image;
  icon: Phaser.GameObjects.Image;
  tag: Phaser.GameObjects.Text;
  ring: Phaser.GameObjects.Ellipse;
}

export class MarketScene extends Phaser.Scene {
  private stalls = {} as Record<Good, StallView>;
  private trader!: Phaser.GameObjects.Image;
  private walkTween: Phaser.Tweens.TweenChain | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super("market");
  }

  preload() {
    for (const [key, s] of Object.entries(SPRITES) as [SpriteKey, (typeof SPRITES)[SpriteKey]][]) {
      const file = s.file as string | null;
      if (file) this.load.image(key, file);
    }
  }

  create() {
    makePlaceholders(this);
    this.drawGround();

    this.add.image(WATCHTOWER.x, WATCHTOWER.y, "watchtower").setOrigin(0.5, 1).setDepth(WATCHTOWER.y);
    this.add
      .text(WATCHTOWER.x, WATCHTOWER.y + 8, "watchtower", { fontSize: "12px", color: "#3b2a14" })
      .setOrigin(0.5, 0)
      .setDepth(WATCHTOWER.y);
    this.add.image(HOME.hut.x, HOME.hut.y, "hut").setOrigin(0.5, 1).setDepth(HOME.hut.y);
    this.add.image(HOME.vault.x, HOME.vault.y, "vault").setOrigin(0.5, 1).setDepth(HOME.vault.y);
    this.add
      .text(FIRE_EDGE.x, FIRE_EDGE.y, "fire edge", { fontSize: "12px", color: "#7a2e0e" })
      .setOrigin(0.5)
      .setAlpha(0.6);

    for (const good of GOODS) this.stalls[good] = this.makeStall(good);

    this.trader = this.add.image(HOME.door.x, HOME.door.y, "trader-idle").setOrigin(0.5, 1);
    this.trader.setDepth(this.trader.y);

    // Mirror the store: apply now, then on every change.
    this.apply(gameStore.getState(), null);
    this.unsubscribe = gameStore.subscribe((s, prev) => this.apply(s, prev));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
  }

  // --- store -> scene ---

  private apply(s: GameStore, prev: GameStore | null) {
    if (!prev || s.prices !== prev.prices) this.updatePriceTags(s);
    if (!prev || s.selectedGood !== prev.selectedGood) this.updateSelection(s.selectedGood);
    if (!prev || s.trader.phase !== prev.trader.phase) this.onTraderPhase(s, prev);
  }

  private updatePriceTags(s: GameStore) {
    for (const good of GOODS) {
      const mark = s.prices[good]?.mark;
      this.stalls[good].tag.setText(
        `${GOOD_NAME[good]} · ${good}\n${mark ? "$" + mark.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "…"}`,
      );
    }
  }

  private updateSelection(selected: Good | null) {
    for (const good of GOODS) this.stalls[good].ring.setVisible(good === selected);
  }

  private onTraderPhase(s: GameStore, prev: GameStore | null) {
    const { phase, good, load, side } = s.trader;
    if (phase === "walking-out" && good) {
      this.walk(pathToStall(good), `trader-${load}`);
    } else if (phase === "at-stall" && good) {
      this.trader.setTexture("trader-idle");
      this.stalls[good].sprite.setTexture(side === "long" ? "stall-long" : "stall-short");
    } else if (phase === "walking-home") {
      const from = prev?.trader.good ?? good;
      if (from) this.stalls[from].sprite.setTexture("stall-closed");
      if (from) this.walk([...pathToStall(from)].reverse(), `trader-${load}`);
    } else if (phase === "home") {
      this.trader.setTexture("trader-idle").setPosition(HOME.door.x, HOME.door.y);
    }
  }

  // --- building blocks ---

  private makeStall(good: Good): StallView {
    const { x, y } = STALLS[good];
    const ring = this.add.ellipse(x, y + 6, 150, 50).setStrokeStyle(3, 0xffe066).setVisible(false).setDepth(y - 1);
    const sprite = this.add.image(x, y, "stall-closed").setOrigin(0.5, 1).setDepth(y);
    const icon = this.add.image(x, y - SPRITES["stall-closed"].h - 6, `good-${GOOD_NAME[good]}`).setDepth(y + 1);
    const tag = this.add
      .text(x, y + 8, "", {
        fontSize: "14px",
        fontStyle: "bold",
        color: "#1d1d1d",
        backgroundColor: "#fff8e1",
        padding: { x: 6, y: 3 },
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setDepth(y + 2);

    sprite.setInteractive({ useHandCursor: true }).on("pointerdown", () => gameStore.getState().selectGood(good));
    return { sprite, icon, tag, ring };
  }

  private walk(path: Point[], texture: string) {
    this.walkTween?.stop();
    this.trader.setTexture(texture);
    const speed = WALK_SPEED[gameStore.getState().trader.load];
    let from: Point = { x: this.trader.x, y: this.trader.y };
    const steps = path.map((to) => {
      const ms = (Phaser.Math.Distance.Between(from.x, from.y, to.x, to.y) / speed) * 1000;
      const flip = to.x < from.x;
      from = to;
      return {
        x: to.x,
        y: to.y,
        duration: Math.max(ms, 1),
        onStart: () => this.trader.setFlipX(flip),
        onUpdate: () => this.trader.setDepth(this.trader.y),
      };
    });
    this.walkTween = this.tweens.chain({
      targets: this.trader,
      tweens: steps,
      onComplete: () => {
        this.walkTween = null;
        gameStore.getState().traderArrived();
      },
    });
  }

  private drawGround() {
    const g = this.add.graphics().setDepth(-1000);
    g.fillStyle(0x9cc46b).fillRect(0, 0, WORLD.width, WORLD.height);

    // Isometric grass tiles: tile (i, j) sits at ((i - j) * W/2, (i + j) * H/2); (i + j) parity gives a true checker.
    const span = Math.ceil((WORLD.width + WORLD.height * 2) / TILE_W) + 2;
    for (let i = -span; i <= span; i++) {
      for (let j = -span; j <= span; j++) {
        const x = WORLD.width / 2 + ((i - j) * TILE_W) / 2;
        const y = ((i + j) * TILE_H) / 2;
        if (x < -TILE_W || x > WORLD.width + TILE_W || y < -TILE_H || y > WORLD.height + TILE_H) continue;
        g.fillStyle((i + j) % 2 === 0 ? 0x9cc46b : 0xa5cc75);
        this.diamond(g, x, y, TILE_W, TILE_H);
      }
    }

    // Market square: a large stone diamond around the stalls.
    g.fillStyle(0xd8cbb0);
    this.diamond(g, SQUARE.x, SQUARE.y + 20, 760, 380);
    g.lineStyle(3, 0xb9a988).strokePoints(this.diamondPoints(SQUARE.x, SQUARE.y + 20, 760, 380), true);

    // Road from home to the square.
    g.lineStyle(34, 0xc9a66b, 1);
    const road = [HOME.door, { x: 380, y: 700 }, { x: 470, y: 640 }, { x: 560, y: 590 }];
    for (let i = 1; i < road.length; i++) g.lineBetween(road[i - 1].x, road[i - 1].y, road[i].x, road[i].y);
    for (const p of road) g.fillStyle(0xc9a66b).fillCircle(p.x, p.y, 17);

    // Scorched corner where the fire will come from.
    g.fillStyle(0x6b5a3a, 0.35);
    this.diamond(g, FIRE_EDGE.x, FIRE_EDGE.y + 30, 320, 160);
  }

  private diamondPoints(cx: number, cy: number, w: number, h: number) {
    return [
      new Phaser.Math.Vector2(cx, cy - h / 2),
      new Phaser.Math.Vector2(cx + w / 2, cy),
      new Phaser.Math.Vector2(cx, cy + h / 2),
      new Phaser.Math.Vector2(cx - w / 2, cy),
    ];
  }

  private diamond(g: Phaser.GameObjects.Graphics, cx: number, cy: number, w: number, h: number) {
    g.fillPoints(this.diamondPoints(cx, cy, w, h), true);
  }
}
