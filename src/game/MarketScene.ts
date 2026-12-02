// The market scene (step 8): static isometric market, three stalls with live price tags,
// and the trader walking from home to a stall with the chosen load.
// Reads and writes only the game store. No maths here: values come from the store.

import * as Phaser from "phaser";
import { GOODS, type Good } from "@/engine/types";
import { gameStore, type GameStore } from "@/store/gameStore";
import type { StallView as StallScene } from "./mapping";
import {
  FLOOD_EDGE,
  GOOD_NAME,
  HOME,
  SQUARE,
  STALLS,
  WATCHTOWER,
  WORLD,
  buyerSlot,
  chestSpot,
  floodFront,
  pathToStall,
  stallFront,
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
  private buyers: Phaser.GameObjects.Image[] = [];
  private chest!: Phaser.GameObjects.Image;
  private chestLabel!: Phaser.GameObjects.Text;
  private shownPnl = 0;
  private pnlTween: Phaser.Tweens.Tween | null = null;
  /** The storm front: clouds above, rain below them. Moves from the flood edge toward the stall. */
  private flood!: Phaser.GameObjects.Container;
  private clouds: Phaser.GameObjects.Image[] = [];
  private rain: Phaser.GameObjects.Image[] = [];
  /** Rising water on the ground under the storm front. */
  private water!: Phaser.GameObjects.Image;
  private floodTween: Phaser.Tweens.Tween | null = null;
  private gutter!: Phaser.GameObjects.Image;
  private gutterAt: number | null = null; // 0..1 along the flood's path
  private bell!: Phaser.GameObjects.Image;
  private bellSwing: Phaser.Tweens.Tween | null = null;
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

    this.add
      .image(WATCHTOWER.x, WATCHTOWER.y, "watchtower")
      .setOrigin(0.5, 1)
      .setDepth(WATCHTOWER.y)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => gameStore.getState().setWatchtower(true)); // climb it: the price chart
    this.add
      .text(WATCHTOWER.x, WATCHTOWER.y + 8, "watchtower", { fontSize: "12px", color: "#3b2a14" })
      .setOrigin(0.5, 0)
      .setDepth(WATCHTOWER.y);
    this.add.image(HOME.hut.x, HOME.hut.y, "hut").setOrigin(0.5, 1).setDepth(HOME.hut.y);
    this.add.image(HOME.vault.x, HOME.vault.y, "vault").setOrigin(0.5, 1).setDepth(HOME.vault.y);
    this.add
      .text(FLOOD_EDGE.x, FLOOD_EDGE.y, "flood edge", { fontSize: "12px", color: "#1f4e79" })
      .setOrigin(0.5)
      .setAlpha(0.6);

    for (const good of GOODS) this.stalls[good] = this.makeStall(good);

    this.chest = this.add.image(0, 0, "chest-2").setOrigin(0.5, 1).setVisible(false);
    this.chestLabel = this.add
      .text(0, 0, "", {
        fontSize: "26px",
        fontStyle: "bold",
        color: "#ffffff",
        stroke: "#1d1d1d",
        strokeThickness: 5,
      })
      .setOrigin(0.5, 0)
      .setVisible(false);

    this.gutter = this.add.image(0, 0, "gutter").setDepth(8_999).setAlpha(0);
    this.bell = this.add.image(0, 0, "bell-hanging").setOrigin(0.5, 0).setAlpha(0);
    this.makeStorm();

    this.trader = this.add.image(HOME.door.x, HOME.door.y, "trader-idle").setOrigin(0.5, 1);
    this.trader.setDepth(this.trader.y);

    this.fitCamera();
    this.scale.on("resize", () => this.fitCamera());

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
    if (!prev || s.stall !== prev.stall || s.trader.phase !== prev.trader.phase) this.updateStall(s);
    if (prev && s.ending !== prev.ending && s.ending) {
      if (s.ending.reason === "liquidated") this.washAway(s.ending.good);
      else if (s.ending.reason === "gutter") this.gutterHeld(s.ending.good);
      else if (s.ending.reason === "bell") this.bellRang();
    }
  }

  /** Crowd and chest are shown only while the trader is at an open stall. */
  private updateStall(s: GameStore) {
    const view = s.trader.phase === "at-stall" ? s.stall : null;
    this.updateCrowd(view);
    this.updateChest(view);
    this.updateGuards(view);
    this.updateFlood(view);
  }

  // --- gutter (a dug channel across the flood's path) and bell (hung on the stall) ---

  private updateGuards(view: StallScene | null) {
    const at = view?.guards.gutter ?? null;
    if (view && at != null) {
      const p = floodFront(view.good, at);
      const a = floodFront(view.good, 0);
      const b = floodFront(view.good, 1);
      // Lie across the path along whichever isometric axis is most nearly perpendicular to it.
      const path = Math.atan2(b.y - a.y, b.x - a.x);
      const iso = Math.atan2(1, 2);
      const angle = [iso, -iso].reduce((best, c) => (Math.abs(Math.sin(c - path)) > Math.abs(Math.sin(best - path)) ? c : best));
      if (this.gutterAt == null) this.gutter.setScale(0.2, 1);
      this.gutter.setPosition(p.x, p.y).setRotation(angle);
      this.tweens.add({ targets: this.gutter, alpha: 1, scaleX: GUTTER_SCALE, duration: 500, ease: "Back.easeOut" });
    } else if (this.gutterAt != null && !this.endingGuard) {
      this.tweens.add({ targets: this.gutter, alpha: 0, duration: 400 });
    }
    this.gutterAt = at;
    if (at != null) this.lastGutterAt = at;

    const bell = !!view?.guards.bell;
    if (view && bell) {
      const st = this.stalls[view.good].sprite;
      this.bell.setTexture("bell-hanging").setPosition(st.x + st.displayWidth / 2 - 6, st.y - st.displayHeight + 6).setDepth(st.depth + 2);
      if (!this.bellSwing) {
        this.bell.setAlpha(1).setAngle(-6);
        this.bellSwing = this.tweens.add({ targets: this.bell, angle: 6, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
    } else if (!this.endingGuard) {
      this.bellSwing?.stop();
      this.bellSwing = null;
      this.bell.setAlpha(0);
    }
  }

  /** Set while an ending animation owns the gutter or bell, so the stall closing does not hide them early. */
  private endingGuard = false;
  private lastGutterAt: number | null = null;

  /** Gutter held: the storm stops at the gutter, the rain ends and the water drains away through the channel. */
  private gutterHeld(good: Good) {
    const at = this.lastGutterAt ?? 0.5;
    const stop = floodFront(good, Math.max(0, at - 0.06));
    this.endingGuard = true;
    this.tweens.killTweensOf([this.flood, this.water, this.gutter]);
    this.gutter.setAlpha(1).setScale(GUTTER_SCALE, 1);
    this.showRain(true);
    this.floodTween = null;
    this.water.setVisible(true).setAlpha(0.9);
    this.tweens.add({ targets: [this.flood, this.water], x: stop.x, y: stop.y, alpha: 1, duration: 500 });
    this.tweens.add({ targets: this.water, scaleX: 1.2, scaleY: 1.2, duration: 500 });
    this.time.delayedCall(600, () => {
      this.showRain(false);
      // Water runs into the channel: the pool shrinks toward the gutter and the channel fills blue for a moment.
      const g = this.gutter;
      this.tweens.add({ targets: this.water, x: g.x, y: g.y, scaleX: 0.05, scaleY: 0.05, alpha: 0.2, duration: 1400, ease: "Quad.easeIn" });
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 1400,
        yoyo: true,
        onUpdate: (t) => g.setTint(Phaser.Display.Color.GetColor(...lerpRgb(0xffffff, 0x8fc1f0, t.getValue() ?? 0))),
        onComplete: () => g.clearTint(),
      });
      this.tweens.add({
        targets: [this.flood, this.gutter],
        alpha: 0,
        delay: 2200,
        duration: 1000,
        onComplete: () => {
          this.water.setVisible(false);
          this.endingGuard = false;
        },
      });
    });
  }

  /** Bell rang: the bell swings hard and rings, then fades as the trader heads home. */
  private bellRang() {
    this.endingGuard = true;
    this.bellSwing?.stop();
    this.bellSwing = null;
    this.tweens.killTweensOf(this.bell);
    this.bell.setTexture("bell-ringing").setAlpha(1).setAngle(-20);
    this.tweens.add({
      targets: this.bell,
      angle: 20,
      duration: 140,
      yoyo: true,
      repeat: 9,
      onComplete: () => {
        this.bell.setTexture("bell-hanging").setAngle(0);
        this.tweens.add({ targets: this.bell, alpha: 0, delay: 600, duration: 800, onComplete: () => (this.endingGuard = false) });
      },
    });
    // A ring of coins bursts from the bell.
    for (let i = 0; i < 8; i++) {
      const c = this.add.circle(this.bell.x, this.bell.y + 20, 5, 0xf2c94c).setDepth(this.bell.depth + 1);
      const a = (i / 8) * Math.PI * 2;
      this.tweens.add({
        targets: c,
        x: c.x + Math.cos(a) * 50,
        y: c.y + Math.sin(a) * 30 - 20,
        alpha: 0,
        duration: 900,
        ease: "Quad.easeOut",
        onComplete: () => c.destroy(),
      });
    }
  }

  // --- camera: frame the market for the screen it is on ---

  /**
   * Wide screens see the whole world, as before. Tall (phone) screens zoom in on home, the watchtower and the
   * stalls, and sit the market in the upper part of the screen: the HUD is on top and the trip panel slides up
   * from the bottom. The flood edge is then partly off screen; the storm drifts in from that side.
   */
  private fitCamera() {
    const cam = this.cameras.main;
    const { width: w, height: h } = this.scale.gameSize;
    const portrait = h > w;
    const focus = portrait ? { x: 125, y: 60, w: 940, h: 770 } : { x: 0, y: 0, w: WORLD.width, h: WORLD.height };
    const zoom = Math.min(w / focus.w, h / focus.h);
    cam.setZoom(zoom);
    const cx = focus.x + focus.w / 2;
    // Portrait: top of the focus just under the HUD (~110 px), the rest of the screen below it for the panel.
    const cy = portrait ? focus.y - 110 / zoom + h / zoom / 2 : focus.y + focus.h / 2;
    cam.centerOn(cx, cy);

    // Zoomed far out (phones), the price tags and the coin label would be unreadable: grow them back toward
    // their on-screen size. Tags stay at most ~2.2x so neighbours do not overlap.
    const tagScale = Phaser.Math.Clamp(0.8 / zoom, 1, 2.2);
    for (const g of GOODS) this.stalls[g]?.tag.setScale(tagScale);
    this.chestLabel?.setScale(Phaser.Math.Clamp(0.6 / zoom, 1, 1.6));
  }

  // --- flood: clouds from 0.5, rain and rising water from 0.75, moving from the flood edge to the stall ---

  private makeStorm() {
    this.water = this.add.image(FLOOD_EDGE.x, FLOOD_EDGE.y, "flood-water").setOrigin(0.5, 0.75).setDepth(8_990).setVisible(false);
    this.flood = this.add.container(FLOOD_EDGE.x, FLOOD_EDGE.y).setDepth(9_000).setAlpha(0);
    const offsets = [
      { x: -55, y: -150 },
      { x: 0, y: -170 },
      { x: 55, y: -148 },
    ];
    for (const o of offsets) {
      const rain = this.add.image(o.x, o.y + 70, "storm-rain").setOrigin(0.5, 0).setVisible(false);
      const cloud = this.add.image(o.x, o.y, "storm-clouds").setOrigin(0.5, 0.5);
      this.flood.add([rain, cloud]);
      this.clouds.push(cloud);
      this.rain.push(rain);
      // Idle motion: clouds drift, rain falls.
      this.tweens.add({ targets: cloud, x: o.x + 12, duration: 1800 + Math.random() * 800, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      this.tweens.add({ targets: rain, y: o.y + 92, alpha: 0.5, duration: 380 + Math.random() * 120, repeat: -1 });
    }
  }

  private showRain(on: boolean) {
    for (const r of this.rain) r.setVisible(on);
  }

  private updateFlood(view: StallScene | null) {
    const stage = view?.flood.stage ?? "none";
    if (!view || stage === "none") {
      if (!this.endingGuard) {
        this.tweens.add({ targets: this.flood, alpha: 0, duration: 600 });
        this.tweens.add({ targets: this.water, alpha: 0, duration: 600, onComplete: () => this.water.setVisible(false) });
      }
      return;
    }
    // The storm never crosses a dug gutter while it holds.
    const limit = view.guards.gutter != null ? Math.max(0, view.guards.gutter - 0.06) : 1;
    const to = floodFront(view.good, Math.min(view.flood.value, limit));
    const raining = stage === "rain" || stage === "washed";
    this.showRain(raining);
    this.floodTween?.stop();
    this.floodTween = this.tweens.add({ targets: this.flood, x: to.x, y: to.y, alpha: 1, duration: 800, ease: "Sine.easeOut" });

    // Water rises from 0.75 (small pool) to 1 (a pool as wide as a stall).
    if (raining) {
      const size = 0.5 + Math.min(1, (view.flood.value - 0.75) / 0.25) * 0.9;
      if (!this.water.visible) this.water.setVisible(true).setAlpha(0).setScale(0.3).setPosition(to.x, to.y);
      this.tweens.add({ targets: this.water, x: to.x, y: to.y, scaleX: size, scaleY: size, alpha: 0.9, duration: 800, ease: "Sine.easeOut" });
    } else if (this.water.visible) {
      this.tweens.add({ targets: this.water, alpha: 0, duration: 600, onComplete: () => this.water.setVisible(false) });
    }
  }

  /** Liquidated: the water reaches the stall, floods it, and leaves it washed away until the next trip. */
  private washAway(good: Good) {
    const stall = this.stalls[good].sprite;
    const at = floodFront(good, 1);
    this.showRain(true);
    this.tweens.killTweensOf([this.flood, this.water]); // cancel the fade-out started when the stall closed
    this.floodTween = null;
    this.tweens.add({ targets: this.flood, x: at.x, y: at.y, alpha: 1, duration: 400 });
    stall.setTexture("stall-flooding");
    this.water.setVisible(true).setAlpha(0.9).setPosition(stall.x, stall.y + 10).setDepth(stall.depth + 3);
    this.tweens.add({ targets: this.water, scaleX: 1.8, scaleY: 1.6, duration: 1200, ease: "Sine.easeOut" });
    this.time.delayedCall(2600, () => {
      stall.setTexture("stall-washed");
      this.showRain(false);
      this.tweens.add({
        targets: [this.water, this.flood],
        alpha: 0,
        duration: 1200,
        onComplete: () => this.water.setVisible(false).setDepth(8_990),
      });
    });
  }

  private updateCrowd(view: StallScene | null) {
    const target = view?.crowd.count ?? 0;
    const texture = !view ? "buyer-walk" : view.crowd.mood === "happy" ? "buyer-happy" : view.crowd.mood === "angry" ? "buyer-angry" : "buyer-walk";

    // Buyers leave from the back of the queue.
    while (this.buyers.length > target) {
      const b = this.buyers.pop()!;
      b.setTexture("buyer-walk");
      this.tweens.add({ targets: b, x: b.x + 160, y: b.y + 80, alpha: 0, duration: 900, onComplete: () => b.destroy() });
    }
    // New buyers walk in to the next free slot.
    while (view && this.buyers.length < target) {
      const slot = buyerSlot(view.good, this.buyers.length);
      const b = this.add.image(slot.x + 160, slot.y + 80, "buyer-walk").setOrigin(0.5, 1).setAlpha(0).setDepth(slot.y);
      this.tweens.add({ targets: b, x: slot.x, y: slot.y, alpha: 1, duration: 900, ease: "Sine.easeOut" });
      this.buyers.push(b);
    }
    for (const b of this.buyers) b.setTexture(texture);
  }

  private updateChest(view: StallScene | null) {
    if (!view) {
      this.chest.setVisible(false);
      this.chestLabel.setVisible(false);
      this.pnlTween?.stop();
      this.shownPnl = 0;
      return;
    }
    const spot = chestSpot(view.good);
    this.chest.setTexture(`chest-${view.chest.step}`).setPosition(spot.x, spot.y).setDepth(spot.y).setVisible(true);
    this.chestLabel
      .setPosition(spot.x, spot.y + 4)
      .setDepth(10_000)
      .setColor(view.chest.tone === "profit" ? "#7CFC6B" : view.chest.tone === "loss" ? "#FF5A4E" : "#ffffff")
      .setVisible(true);

    // Ease the number toward the new value so nothing jumps.
    this.pnlTween?.stop();
    const counter = { v: this.shownPnl };
    this.pnlTween = this.tweens.add({
      targets: counter,
      v: view.chest.pnl,
      duration: 800,
      ease: "Sine.easeOut",
      onUpdate: () => {
        this.shownPnl = counter.v;
        this.chestLabel.setText(formatUsdc(counter.v));
      },
    });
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
      for (const g of GOODS) this.stalls[g].sprite.setTexture("stall-closed"); // rebuild any washed-away stall
      this.walk(pathToStall(good), `trader-${load}`);
    } else if (phase === "at-stall" && good) {
      // Arrived by walking, or restored from a save straight onto the stall.
      if (!this.walkTween) {
        const spot = stallFront(good);
        this.trader.setPosition(spot.x, spot.y).setDepth(spot.y);
      }
      this.trader.setTexture("trader-idle").setFlipX(false);
      this.stalls[good].sprite.setTexture(side === "long" ? "stall-long" : "stall-short");
    } else if (phase === "walking-home") {
      const from = prev?.trader.good ?? good;
      if (from && s.ending?.reason !== "liquidated") this.stalls[from].sprite.setTexture("stall-closed");
      if (from) this.walk([...pathToStall(from)].reverse(), `trader-${load}`);
    } else if (phase === "home") {
      this.walkTween?.stop();
      this.walkTween = null;
      this.trader.setTexture("trader-idle").setFlipX(false).setPosition(HOME.door.x, HOME.door.y);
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
    // Tall screens see past the world's edges, so the grass runs on beyond them.
    const M = 900;
    g.fillStyle(0x9cc46b).fillRect(-M, -M, WORLD.width + 2 * M, WORLD.height + 2 * M);

    // Isometric grass tiles: tile (i, j) sits at ((i - j) * W/2, (i + j) * H/2); (i + j) parity gives a true checker.
    const span = Math.ceil((WORLD.width + WORLD.height * 2 + 4 * M) / TILE_W) + 2;
    for (let i = -span; i <= span; i++) {
      for (let j = -span; j <= span; j++) {
        const x = WORLD.width / 2 + ((i - j) * TILE_W) / 2;
        const y = ((i + j) * TILE_H) / 2;
        if (x < -M || x > WORLD.width + M || y < -M || y > WORLD.height + M) continue;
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

    // Low, muddy corner where the flood will come from.
    g.fillStyle(0x4f6b7a, 0.35);
    this.diamond(g, FLOOD_EDGE.x, FLOOD_EDGE.y + 30, 320, 160);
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

/** The dug channel is drawn a little shorter than the sprite so it does not reach across neighbouring stalls. */
const GUTTER_SCALE = 0.7;

/** Blend two 0xRRGGBB colours, t = 0..1. */
const lerpRgb = (a: number, b: number, t: number): [number, number, number] => {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  return [16, 8, 0].map((sh) => Math.round(ch(a, sh) + (ch(b, sh) - ch(a, sh)) * t)) as [number, number, number];
};

const formatUsdc = (x: number) => {
  const sign = x > 0.005 ? "+" : x < -0.005 ? "−" : "";
  return `${sign}${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;
};
