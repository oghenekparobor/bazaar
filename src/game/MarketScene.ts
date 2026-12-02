// The farm scene (steps 19-22): three farms with live price tags, one sales desk with the cash stack and bell,
// a harvest crew of 1-3 workers, a produce pile, carriers looping between pile and desk, buyers queuing at the desk,
// and the storm. Reads and writes only the game store. No maths here: values come from the store.

import * as Phaser from "phaser";
import { GOODS, type Good } from "@/engine/types";
import { gameStore, type GameStore } from "@/store/gameStore";
import type { FarmView as FarmState } from "./mapping";
import {
  BELL_SPOT,
  CASH_SPOT,
  DESK,
  DESK_DROP,
  FARMS,
  FARM_KIND,
  FARM_NAME,
  FLOOD_EDGE,
  HOME,
  PLOT,
  PRODUCE,
  ROAD,
  WATCHTOWER,
  WORLD,
  buyerSlot,
  floodFront,
  pathToFarm,
  pileSpot,
  workSpot,
  type Point,
} from "./layout";
import { SPRITES, type SpriteKey } from "./sprites/manifest";
import { PLOT_CENTRE_Y, makePlaceholders } from "./sprites/placeholders";

const WALK_SPEED = 150; // px/s
const CARRY_SPEED = 120;
const TILE_W = 64;
const TILE_H = 32;
/** Two carriers, half a loop apart. A fixed pace: they only say that a trade is running. */
const CARRIERS = 2;
/** How often the crew harvests one crop, and how long it takes to grow back. */
const HARVEST_EVERY_MS = 1400;
const REGROW_MS = 3000;

interface FarmSprites {
  plot: Phaser.GameObjects.Image;
  crops: Phaser.GameObjects.Image[];
  tag: Phaser.GameObjects.Text;
  ring: Phaser.GameObjects.Ellipse;
}

export class MarketScene extends Phaser.Scene {
  private farms = {} as Record<Good, FarmSprites>;
  private desk!: Phaser.GameObjects.Image;
  /** The harvest crew (1-3) and the carriers. Created for a trip, destroyed when everyone is home. */
  private workers: Phaser.GameObjects.Image[] = [];
  private carriers: Phaser.GameObjects.Image[] = [];
  private moving = new Set<Phaser.GameObjects.Image>();
  private pile!: Phaser.GameObjects.Image;
  private harvestTimer: Phaser.Time.TimerEvent | null = null;
  private buyers: Phaser.GameObjects.Image[] = [];
  private cash!: Phaser.GameObjects.Image;
  private cashLabel!: Phaser.GameObjects.Text;
  private shownPnl = 0;
  private pnlTween: Phaser.Tweens.Tween | null = null;
  /** The storm front: clouds above, rain below them. Moves from the flood edge toward the farm. */
  private flood!: Phaser.GameObjects.Container;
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
      .text(WATCHTOWER.x, WATCHTOWER.y + 8, "watchtower", {
        fontSize: "12px",
        color: "#3b2a14",
      })
      .setOrigin(0.5, 0)
      .setDepth(WATCHTOWER.y);
    this.add.image(HOME.hut.x, HOME.hut.y, "hut").setOrigin(0.5, 1).setDepth(HOME.hut.y);
    this.add.image(HOME.vault.x, HOME.vault.y, "vault").setOrigin(0.5, 1).setDepth(HOME.vault.y);
    this.add
      .text(FLOOD_EDGE.x, FLOOD_EDGE.y, "flood edge", {
        fontSize: "12px",
        color: "#1f4e79",
      })
      .setOrigin(0.5)
      .setAlpha(0.6);

    for (const good of GOODS) this.farms[good] = this.makeFarm(good);

    this.desk = this.add.image(DESK.x, DESK.y, "desk-empty").setOrigin(0.5, 1).setDepth(DESK.y);
    this.add
      .text(DESK.x - 40, DESK.y - 92, "sales desk", {
        fontSize: "12px",
        color: "#3b2a14",
      })
      .setOrigin(0.5, 1)
      .setDepth(DESK.y);
    // Bell post beside the desk.
    this.add
      .rectangle(BELL_SPOT.x, BELL_SPOT.y - 4, 4, 100, 0x5e3b1a)
      .setOrigin(0.5, 0)
      .setDepth(DESK.y + 1);
    this.add
      .rectangle(BELL_SPOT.x - 10, BELL_SPOT.y - 4, 24, 4, 0x5e3b1a)
      .setOrigin(0.5, 0)
      .setDepth(DESK.y + 1);

    this.cash = this.add
      .image(CASH_SPOT.x, CASH_SPOT.y, "cash-2")
      .setOrigin(0.5, 1)
      .setDepth(DESK.y + 2)
      .setVisible(false);
    this.cashLabel = this.add
      .text(DESK.x, DESK.y + 6, "", {
        fontSize: "28px",
        fontStyle: "bold",
        color: "#ffffff",
        stroke: "#1d1d1d",
        strokeThickness: 5,
      })
      .setOrigin(0.5, 0)
      .setDepth(10_000)
      .setVisible(false);

    this.pile = this.add.image(0, 0, "pile-maize-1").setOrigin(0.5, 1).setVisible(false);
    this.gutter = this.add.image(0, 0, "gutter").setDepth(8_999).setAlpha(0);
    this.bell = this.add
      .image(BELL_SPOT.x - 18, BELL_SPOT.y, "bell-hanging")
      .setOrigin(0.5, 0)
      .setDepth(DESK.y + 3)
      .setAlpha(0);
    this.makeStorm();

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
    if (!prev || s.crew.phase !== prev.crew.phase) this.onCrewPhase(s, prev);
    if (!prev || s.farm !== prev.farm || s.crew.phase !== prev.crew.phase) this.updateFarm(s);
    if (prev && s.ending !== prev.ending && s.ending) {
      if (s.ending.reason === "liquidated") this.washAway(s.ending.good);
      else if (s.ending.reason === "gutter") this.gutterHeld(s.ending.good);
      else if (s.ending.reason === "bell") this.bellRang();
    }
  }

  /** Buyer queue, cash stack, gutter, bell and storm are shown only while a crew is working an open position. */
  private updateFarm(s: GameStore) {
    const view = s.crew.phase === "at-farm" ? s.farm : null;
    this.updateCrowd(view);
    this.updateCash(view);
    this.updateGuards(view);
    this.updateFlood(view);
  }

  // --- the crew: walk out, work, walk home ---

  private onCrewPhase(s: GameStore, prev: GameStore | null) {
    const { phase, good, size, side } = s.crew;
    if (phase === "walking-out" && good) {
      // A new trip: rebuild anything the last flood washed away.
      for (const g of GOODS) {
        this.farms[g].plot.setTexture(`farm-${FARM_KIND[g]}-idle`);
        for (const c of this.farms[g].crops) {
          this.tweens.killTweensOf(c);
          this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 600, ease: "Back.easeOut" });
        }
      }
      this.desk.setTexture("desk-empty");
      this.clearPeople();
      for (let k = 0; k < size; k++) {
        const w = this.person(HOME.door, "worker-idle");
        this.workers.push(w);
        this.walk(w, pathToFarm(good, k), k * 350, WALK_SPEED, () => this.allArrived());
      }
    } else if (phase === "at-farm" && good) {
      // Arrived by walking, or restored from a save straight onto the farm.
      if (this.workers.length !== size) {
        this.clearPeople();
        for (let k = 0; k < size; k++) this.workers.push(this.person(workSpot(good, k), "worker-idle"));
      }
      this.startWork(good, side);
    } else if (phase === "walking-home") {
      const from = prev?.crew.good ?? good;
      const washed = s.ending?.reason === "liquidated";
      this.stopWork(from, washed);
      if (!from || this.workers.length + this.carriers.length === 0) {
        gameStore.getState().crewArrived();
        return;
      }
      const home = [...ROAD].reverse();
      [...this.workers, ...this.carriers].forEach((p, i) => {
        p.setTexture("worker-idle");
        this.tweens.killTweensOf(p);
        p.setAngle(0).setScale(1);
        this.walk(p, home, i * 200, WALK_SPEED, () => this.allArrived());
      });
    } else if (phase === "home") {
      this.clearPeople();
    }
  }

  /** Called as each person finishes a walk; tells the store once everyone has. */
  private allArrived() {
    if (this.moving.size === 0) gameStore.getState().crewArrived();
  }

  /** The fill is confirmed: the crew works, the pile appears, carriers start, the desk opens. */
  private startWork(good: Good, side: GameStore["crew"]["side"]) {
    const kind = FARM_KIND[good];
    const produce = side === "long" ? PRODUCE[good] : "iou";
    const size = this.workers.length as 1 | 2 | 3;
    this.farms[good].plot.setTexture(`farm-${kind}-work`);
    this.desk.setTexture(side === "long" ? "desk-long" : "desk-short");

    this.workers.forEach((w, k) => {
      const spot = workSpot(good, k);
      w.setPosition(spot.x, spot.y)
        .setDepth(spot.y)
        .setTexture(`worker-${kind}`)
        .setFlipX(k === 2);
      this.tweens.killTweensOf(w);
      // Swing the tool: a quick tilt and back, each worker a little out of step.
      this.tweens.add({
        targets: w,
        angle: { from: -8, to: 10 },
        duration: 380,
        yoyo: true,
        repeat: -1,
        delay: k * 160,
        ease: "Sine.easeInOut",
      });
    });

    const at = pileSpot(good);
    this.tweens.killTweensOf(this.pile);
    this.pile.setTexture(`pile-${produce}-${size}`).setPosition(at.x, at.y).setDepth(at.y).setVisible(true).setAlpha(1).setScale(0.2);
    this.tweens.add({
      targets: this.pile,
      scale: 1,
      duration: 500,
      ease: "Back.easeOut",
    });

    // Carriers: walk the pile's produce (or the IOU slips) to the desk and come back empty-handed.
    if (this.carriers.length === 0) {
      for (let i = 0; i < CARRIERS; i++) {
        const c = this.person(DESK_DROP, "worker-idle");
        this.carriers.push(c);
        this.carryLoop(c, at, `worker-carry-${produce}`, i * 1400);
      }
    }

    // Produce respawn: the crew harvests a crop now and then, and it grows back.
    this.harvestTimer?.remove();
    this.harvestTimer = this.time.addEvent({
      delay: HARVEST_EVERY_MS,
      loop: true,
      callback: () => this.harvestOne(good),
    });
  }

  private stopWork(good: Good | null, washed: boolean) {
    this.harvestTimer?.remove();
    this.harvestTimer = null;
    if (good) {
      for (const c of this.farms[good].crops) {
        this.tweens.killTweensOf(c);
        if (!washed) this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 600 });
      }
      if (!washed) this.farms[good].plot.setTexture(`farm-${FARM_KIND[good]}-idle`);
    }
    if (!washed) this.desk.setTexture("desk-empty");
    this.tweens.killTweensOf(this.pile);
    this.tweens.add({
      targets: this.pile,
      alpha: 0,
      scale: 0.6,
      duration: 700,
      onComplete: () => this.pile.setVisible(false),
    });
  }

  private harvestOne(good: Good) {
    const ready = this.farms[good].crops.filter((c) => c.scale >= 0.99 && !this.tweens.isTweening(c));
    if (ready.length === 0) return;
    const crop = ready[Math.floor(Math.random() * ready.length)];
    this.tweens.chain({
      targets: crop,
      tweens: [
        { scale: 0.05, alpha: 0.3, duration: 350, ease: "Quad.easeIn" }, // harvested
        {
          scale: 1,
          alpha: 1,
          duration: 900,
          delay: REGROW_MS,
          ease: "Back.easeOut",
        }, // regrows
      ],
    });
  }

  private carryLoop(c: Phaser.GameObjects.Image, pile: Point, carryTexture: string, delay: number) {
    const leg = (a: Point, b: Point) => (Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y) / CARRY_SPEED) * 1000;
    const toPile = { x: pile.x - 22, y: pile.y + 4 };
    c.setPosition(DESK_DROP.x, DESK_DROP.y).setDepth(DESK_DROP.y);
    // Start later rather than with a chain delay (see walk). Skipped if the carrier was sent home meanwhile.
    this.time.delayedCall(delay, () => {
      if (!this.carriers.includes(c) || this.moving.has(c)) return;
      this.tweens.chain({
        targets: c,
        loop: -1,
        tweens: [
          {
            x: toPile.x,
            y: toPile.y,
            duration: leg(DESK_DROP, toPile),
            onStart: () => c.setTexture("worker-idle").setFlipX(toPile.x < DESK_DROP.x),
            onUpdate: () => c.setDepth(c.y),
          },
          {
            x: toPile.x,
            duration: 400,
            onStart: () => c.setTexture(carryTexture),
          }, // pick up
          {
            x: DESK_DROP.x,
            y: DESK_DROP.y,
            duration: leg(toPile, DESK_DROP),
            onStart: () => c.setFlipX(DESK_DROP.x < toPile.x),
            onUpdate: () => c.setDepth(c.y),
          },
          {
            x: DESK_DROP.x,
            duration: 400,
            onStart: () => c.setTexture("worker-idle"),
          }, // hand over at the desk
        ],
      });
    });
  }

  private clearPeople() {
    for (const p of [...this.workers, ...this.carriers]) {
      this.tweens.killTweensOf(p);
      p.destroy();
    }
    this.workers = [];
    this.carriers = [];
    this.moving.clear();
  }

  private person(at: Point, texture: string) {
    return this.add.image(at.x, at.y, texture).setOrigin(0.5, 1).setDepth(at.y);
  }

  /** Slide along a path with a small bob (SPEC.md: a simple slide, not a full walk cycle). */
  private walk(p: Phaser.GameObjects.Image, path: Point[], delay: number, speed: number, done: () => void) {
    this.tweens.killTweensOf(p);
    this.moving.add(p);
    const bob = this.tweens.add({
      targets: p,
      scaleY: 0.93,
      duration: 160,
      yoyo: true,
      repeat: -1,
    });
    let from: Point = { x: p.x, y: p.y };
    const steps = path.map((to, i) => {
      const ms = (Phaser.Math.Distance.Between(from.x, from.y, to.x, to.y) / speed) * 1000;
      const flip = to.x < from.x;
      from = to;
      return {
        x: to.x,
        y: to.y,
        duration: Math.max(ms, 1),
        delay: i === 0 ? delay : 0, // on the first step: a chain-level delay never starts the chain
        onStart: () => p.setFlipX(flip),
        onUpdate: () => p.setDepth(p.y),
      };
    });
    this.tweens.chain({
      targets: p,
      tweens: steps,
      onComplete: () => {
        bob.stop();
        p.setScale(1).setFlipX(false);
        this.moving.delete(p);
        done();
      },
    });
  }

  // --- gutter (a dug channel across the flood's path to the farm) and bell (beside the desk) ---

  private updateGuards(view: FarmState | null) {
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
      this.tweens.add({
        targets: this.gutter,
        alpha: 1,
        scaleX: GUTTER_SCALE,
        duration: 500,
        ease: "Back.easeOut",
      });
    } else if (this.gutterAt != null && !this.endingGuard) {
      this.tweens.add({ targets: this.gutter, alpha: 0, duration: 400 });
    }
    this.gutterAt = at;
    if (at != null) this.lastGutterAt = at;

    const bell = !!view?.guards.bell;
    if (view && bell) {
      if (!this.bellSwing) {
        this.bell.setTexture("bell-hanging").setAlpha(1).setAngle(-6);
        this.bellSwing = this.tweens.add({
          targets: this.bell,
          angle: 6,
          duration: 900,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      }
    } else if (!this.endingGuard) {
      this.bellSwing?.stop();
      this.bellSwing = null;
      this.bell.setAlpha(0);
    }
  }

  /** Set while an ending animation owns the gutter or bell, so the crew packing up does not hide them early. */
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
    this.tweens.add({
      targets: [this.flood, this.water],
      x: stop.x,
      y: stop.y,
      alpha: 1,
      duration: 500,
    });
    this.tweens.add({
      targets: this.water,
      scaleX: 1.2,
      scaleY: 1.2,
      duration: 500,
    });
    this.time.delayedCall(600, () => {
      this.showRain(false);
      // Water runs into the channel: the pool shrinks toward the gutter and the channel fills blue for a moment.
      const g = this.gutter;
      this.tweens.add({
        targets: this.water,
        x: g.x,
        y: g.y,
        scaleX: 0.05,
        scaleY: 0.05,
        alpha: 0.2,
        duration: 1400,
        ease: "Quad.easeIn",
      });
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

  /** Bell rang: the bell swings hard and rings, then fades as the crew heads home. */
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
        this.tweens.add({
          targets: this.bell,
          alpha: 0,
          delay: 600,
          duration: 800,
          onComplete: () => (this.endingGuard = false),
        });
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

  // --- camera: frame the scene for the screen it is on ---

  /**
   * Wide screens see the whole world. Tall (phone) screens zoom in on home, the farms and the desk, and sit them
   * in the upper part of the screen: the HUD is on top and the trip panel slides up from the bottom.
   * The flood edge is then partly off screen; the storm drifts in from that side.
   */
  private fitCamera() {
    const cam = this.cameras.main;
    const { width: w, height: h } = this.scale.gameSize;
    const portrait = h > w;
    const focus = portrait ? { x: 120, y: 70, w: 1040, h: 740 } : { x: 0, y: 0, w: WORLD.width, h: WORLD.height };
    const zoom = Math.min(w / focus.w, h / focus.h);
    cam.setZoom(zoom);
    const cx = focus.x + focus.w / 2;
    // Portrait: top of the focus just under the HUD (~110 px), the rest of the screen below it for the panel.
    const cy = portrait ? focus.y - 110 / zoom + h / zoom / 2 : focus.y + focus.h / 2;
    cam.centerOn(cx, cy);

    // Zoomed far out (phones), the price tags and the cash label would be unreadable: grow them back toward
    // their on-screen size. Tags stay at most ~2.2x so neighbours do not overlap.
    const tagScale = Phaser.Math.Clamp(0.8 / zoom, 1, 2.2);
    for (const g of GOODS) this.farms[g]?.tag.setScale(tagScale);
    this.cashLabel?.setScale(Phaser.Math.Clamp(0.6 / zoom, 1, 1.6));
  }

  // --- flood: clouds from 0.5, rain and rising water from 0.75, moving from the flood edge to the farm ---

  private makeStorm() {
    this.water = this.add.image(FLOOD_EDGE.x, FLOOD_EDGE.y, "flood-water").setOrigin(0.5, 0.75).setDepth(8_990).setVisible(false);
    this.flood = this.add.container(FLOOD_EDGE.x, FLOOD_EDGE.y).setDepth(9_000).setAlpha(0);
    const offsets = [
      { x: -55, y: -150 },
      { x: 0, y: -170 },
      { x: 55, y: -148 },
    ];
    for (const o of offsets) {
      const rain = this.add
        .image(o.x, o.y + 70, "storm-rain")
        .setOrigin(0.5, 0)
        .setVisible(false);
      const cloud = this.add.image(o.x, o.y, "storm-clouds").setOrigin(0.5, 0.5);
      this.flood.add([rain, cloud]);
      this.rain.push(rain);
      // Idle motion: clouds drift, rain falls.
      this.tweens.add({
        targets: cloud,
        x: o.x + 12,
        duration: 1800 + Math.random() * 800,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
      this.tweens.add({
        targets: rain,
        y: o.y + 92,
        alpha: 0.5,
        duration: 380 + Math.random() * 120,
        repeat: -1,
      });
    }
  }

  private showRain(on: boolean) {
    for (const r of this.rain) r.setVisible(on);
  }

  private updateFlood(view: FarmState | null) {
    const stage = view?.flood.stage ?? "none";
    if (!view || stage === "none") {
      if (!this.endingGuard) {
        this.tweens.add({ targets: this.flood, alpha: 0, duration: 600 });
        this.tweens.add({
          targets: this.water,
          alpha: 0,
          duration: 600,
          onComplete: () => this.water.setVisible(false),
        });
      }
      return;
    }
    // The storm never crosses a dug gutter while it holds.
    const limit = view.guards.gutter != null ? Math.max(0, view.guards.gutter - 0.06) : 1;
    const to = floodFront(view.good, Math.min(view.flood.value, limit));
    const raining = stage === "rain" || stage === "washed";
    this.showRain(raining);
    this.floodTween?.stop();
    this.floodTween = this.tweens.add({
      targets: this.flood,
      x: to.x,
      y: to.y,
      alpha: 1,
      duration: 800,
      ease: "Sine.easeOut",
    });

    // Water rises from 0.75 (small pool) to 1 (a pool as wide as a plot).
    if (raining) {
      const size = 0.5 + Math.min(1, (view.flood.value - 0.75) / 0.25) * 0.9;
      if (!this.water.visible) this.water.setVisible(true).setAlpha(0).setScale(0.3).setPosition(to.x, to.y);
      this.tweens.add({
        targets: this.water,
        x: to.x,
        y: to.y,
        scaleX: size,
        scaleY: size,
        alpha: 0.9,
        duration: 800,
        ease: "Sine.easeOut",
      });
    } else if (this.water.visible) {
      this.tweens.add({
        targets: this.water,
        alpha: 0,
        duration: 600,
        onComplete: () => this.water.setVisible(false),
      });
    }
  }

  /** Liquidated: the water floods the farm, runs on to the sales desk, and leaves both washed away until the next trip. */
  private washAway(good: Good) {
    const farm = this.farms[good];
    const kind = FARM_KIND[good];
    const at = floodFront(good, 1);
    this.showRain(true);
    this.tweens.killTweensOf([this.flood, this.water]); // cancel the fade-out started when the crew packed up
    this.floodTween = null;
    this.tweens.add({
      targets: this.flood,
      x: at.x,
      y: at.y,
      alpha: 1,
      duration: 400,
    });
    farm.plot.setTexture(`farm-${kind}-flooding`);
    for (const c of farm.crops) this.tweens.add({ targets: c, alpha: 0, scale: 0.3, duration: 1200 });
    this.water
      .setVisible(true)
      .setAlpha(0.9)
      .setPosition(FARMS[good].x, FARMS[good].y + 20)
      .setDepth(DESK.y + 5);
    this.tweens.chain({
      targets: this.water,
      tweens: [
        { scaleX: 2.2, scaleY: 1.6, duration: 1200, ease: "Sine.easeOut" },
        {
          x: DESK.x,
          y: DESK.y,
          scaleX: 2.4,
          scaleY: 1.4,
          duration: 1200,
          ease: "Sine.easeInOut",
          onComplete: () => this.desk.setTexture("desk-washed"),
        },
      ],
    });
    this.time.delayedCall(2900, () => {
      farm.plot.setTexture(`farm-${kind}-washed`);
      this.showRain(false);
      this.tweens.add({
        targets: [this.water, this.flood],
        alpha: 0,
        delay: 600,
        duration: 1200,
        onComplete: () => this.water.setVisible(false).setDepth(8_990),
      });
    });
  }

  // --- buyer queue and cash stack at the desk ---

  private updateCrowd(view: FarmState | null) {
    const target = view?.crowd.count ?? 0;
    const texture = !view ? "buyer-walk" : view.crowd.mood === "happy" ? "buyer-happy" : view.crowd.mood === "angry" ? "buyer-angry" : "buyer-walk";

    // Buyers leave from the back of the queue.
    while (this.buyers.length > target) {
      const b = this.buyers.pop()!;
      b.setTexture("buyer-walk");
      this.tweens.add({
        targets: b,
        x: b.x - 60,
        y: b.y + 120,
        alpha: 0,
        duration: 900,
        onComplete: () => b.destroy(),
      });
    }
    // New buyers walk in to the next free slot.
    while (view && this.buyers.length < target) {
      const slot = buyerSlot(this.buyers.length);
      const b = this.add
        .image(slot.x - 60, slot.y + 120, "buyer-walk")
        .setOrigin(0.5, 1)
        .setAlpha(0)
        .setDepth(slot.y);
      this.tweens.add({
        targets: b,
        x: slot.x,
        y: slot.y,
        alpha: 1,
        duration: 900,
        ease: "Sine.easeOut",
      });
      this.buyers.push(b);
    }
    for (const b of this.buyers) b.setTexture(texture);
  }

  private updateCash(view: FarmState | null) {
    if (!view) {
      this.cash.setVisible(false);
      this.cashLabel.setVisible(false);
      this.pnlTween?.stop();
      this.shownPnl = 0;
      return;
    }
    this.cash.setTexture(`cash-${view.cash.step}`).setVisible(true);
    this.cashLabel.setColor(view.cash.tone === "profit" ? "#7CFC6B" : view.cash.tone === "loss" ? "#FF5A4E" : "#ffffff").setVisible(true);

    // Ease the number toward the new value so nothing jumps.
    this.pnlTween?.stop();
    const counter = { v: this.shownPnl };
    this.pnlTween = this.tweens.add({
      targets: counter,
      v: view.cash.pnl,
      duration: 800,
      ease: "Sine.easeOut",
      onUpdate: () => {
        this.shownPnl = counter.v;
        this.cashLabel.setText(formatUsdc(counter.v));
      },
    });
  }

  private updatePriceTags(s: GameStore) {
    for (const good of GOODS) {
      const mark = s.prices[good]?.mark;
      this.farms[good].tag.setText(`${FARM_NAME[good]} · ${good}\n${mark ? "$" + mark.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "…"}`);
    }
  }

  private updateSelection(selected: Good | null) {
    for (const good of GOODS) this.farms[good].ring.setVisible(good === selected);
  }

  // --- building blocks ---

  private makeFarm(good: Good): FarmSprites {
    const { x, y } = FARMS[good];
    const kind = FARM_KIND[good];
    const ring = this.add
      .ellipse(x, y, PLOT.w + 24, PLOT.h + 12)
      .setStrokeStyle(4, 0xffe066)
      .setVisible(false)
      .setDepth(-500);
    const tex = SPRITES[`farm-${kind}-idle`];
    const plot = this.add
      .image(x, y, `farm-${kind}-idle`)
      .setOrigin(0.5, PLOT_CENTRE_Y / tex.h)
      .setDepth(-400);
    // Click inside the diamond, not the whole image box (neighbouring boxes overlap).
    const top = PLOT_CENTRE_Y - PLOT.h / 2;
    const hit = new Phaser.Geom.Polygon([0, PLOT_CENTRE_Y, tex.w / 2, top, tex.w, PLOT_CENTRE_Y, tex.w / 2, PLOT_CENTRE_Y + PLOT.h / 2]);
    plot.setInteractive({
      hitArea: hit,
      hitAreaCallback: Phaser.Geom.Polygon.Contains,
      useHandCursor: true,
    });
    plot.on("pointerdown", () => gameStore.getState().selectGood(good));

    const crops = cropSpots(kind).map((p) =>
      this.add
        .image(x + p.x, y + p.y, `crop-${kind}`)
        .setOrigin(0.5, 1)
        .setDepth(y + p.y),
    );

    const tag = this.add
      .text(x, y - PLOT.h / 2 - 12, "", {
        fontSize: "14px",
        fontStyle: "bold",
        color: "#1d1d1d",
        backgroundColor: "#fff8e1",
        padding: { x: 6, y: 3 },
        align: "center",
      })
      .setOrigin(0.5, 1)
      .setDepth(9_500);
    return { plot, crops, tag, ring };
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

    // Packed-earth yard in front of the desk, where buyers queue.
    g.fillStyle(0xd8cbb0);
    this.diamond(g, DESK.x - 120, DESK.y + 10, 560, 150);

    // Lane from home up toward the farms, and paths from each pile to the desk.
    g.lineStyle(30, 0xc9a66b, 1);
    for (let i = 1; i < ROAD.length; i++) g.lineBetween(ROAD[i - 1].x, ROAD[i - 1].y, ROAD[i].x, ROAD[i].y);
    for (const p of ROAD) g.fillStyle(0xc9a66b).fillCircle(p.x, p.y, 15);
    g.lineStyle(14, 0xc9a66b, 0.8);
    for (const good of GOODS) {
      const p = pileSpot(good);
      g.lineBetween(p.x - 22, p.y + 4, DESK_DROP.x, DESK_DROP.y);
    }

    // Low, muddy corner where the flood will come from.
    g.fillStyle(0x4f6b7a, 0.35);
    this.diamond(g, FLOOD_EDGE.x, FLOOD_EDGE.y + 30, 320, 160);
  }

  private diamond(g: Phaser.GameObjects.Graphics, cx: number, cy: number, w: number, h: number) {
    g.fillPoints(
      [
        new Phaser.Math.Vector2(cx, cy - h / 2),
        new Phaser.Math.Vector2(cx + w / 2, cy),
        new Phaser.Math.Vector2(cx, cy + h / 2),
        new Phaser.Math.Vector2(cx - w / 2, cy),
      ],
      true,
    );
  }
}

/** Where crops stand on a plot, relative to its centre: rows of maize, a few cattle, a stand of trees. */
function cropSpots(kind: "maize" | "cattle" | "trees"): Point[] {
  const grid = (us: number[], vs: number[]) => us.flatMap((u) => vs.map((v) => ({ x: u * 34 + v * 34, y: -u * 17 + v * 17 + 4 })));
  if (kind === "maize") return grid([-2, -1, 0, 1, 2], [-1, 0, 1]);
  if (kind === "cattle")
    return [
      { x: -60, y: -6 },
      { x: 10, y: -30 },
      { x: 70, y: 0 },
      { x: 0, y: 20 },
    ];
  return grid([-1.5, -0.5, 0.5, 1.5], [-0.7, 0.7]);
}

/** The dug channel is drawn a little shorter than the sprite so it does not reach across neighbouring farms. */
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
