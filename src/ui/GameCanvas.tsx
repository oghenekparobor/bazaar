"use client";

// Mounts the Phaser game. Phaser touches `window` on import, so it is loaded in the browser only.

import { useEffect, useRef } from "react";
import { WORLD } from "@/game/layout";

export function GameCanvas() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let game: import("phaser").Game | null = null;
    let cancelled = false;
    (async () => {
      const Phaser = await import("phaser");
      const { MarketScene } = await import("@/game/MarketScene");
      if (cancelled || !host.current) return;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: host.current,
        width: WORLD.width,
        height: WORLD.height,
        backgroundColor: "#9cc46b",
        // The canvas fills the screen; MarketScene's camera frames the market for its shape (phone or desktop).
        scale: { mode: Phaser.Scale.RESIZE },
        scene: [MarketScene],
      });
    })();
    return () => {
      cancelled = true;
      game?.destroy(true);
    };
  }, []);

  return <div ref={host} className="absolute inset-0" />;
}
