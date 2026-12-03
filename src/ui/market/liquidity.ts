// What an order of the player's own size would lose to bandits (slippage) right now: SPEC-CORRECTION-1.md "Rain".

import { useEffect, useState } from "react";
import type { Good, Side } from "@/engine/types";
import { FARMS } from "@/game/farms";
import { RAIN, banditCount } from "@/game/mapping";
import { gameStore, levelOf, useGameStore } from "@/store/gameStore";
import { fa } from "./format";

/** Slippage in USDC for a market order, re-read when the order changes and on every liquidity reading. null when unknown. */
function useSlipCost(good: Good | undefined, side: Side, size: number) {
  const at = useGameStore((s) => (good ? s.liquidity[good]?.at : undefined));
  const key = `${good} ${side} ${size}`;
  const [res, setRes] = useState<{ key: string; usdc: number | null } | null>(null);
  useEffect(() => {
    if (!good || !(size > 0) || !at) return; // wait for the first liquidity reading
    let alive = true;
    const id = setTimeout(async () => {
      const usdc = await gameStore.getState().slippageCost(good, side, size);
      if (alive) setRes({ key, usdc });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [good, side, size, at, key]);
  return res?.key === key ? res.usdc : null;
}

/** "Dry spell on gold: this crew would lose about 0.90 to bandits." (opening) or "Dry spell: packing up now would cost about 0.90 to bandits." */
export function useRainLine(good: Good | undefined, side: Side, size: number, closing = false) {
  const level = useGameStore((s) => (good ? levelOf(s, good) : "unknown"));
  const mark = useGameStore((s) => (good ? s.prices[good]?.mark : undefined));
  const cost = useSlipCost(good, side, size);
  if (!good || level === "unknown") return `${RAIN.unknown}.`;
  const head = closing ? RAIN[level] : `${RAIN[level]} on ${FARMS[good].produce.toLowerCase()}`;
  if (cost == null || !mark) return `${head}.`;
  if (banditCount((cost / (size * mark)) * 1e4) === 0) return closing ? `${head}: the road home is clear.` : `${head}: the road is clear for this crew.`;
  return closing ? `${head}: packing up now would cost about ${fa(cost)} to bandits.` : `${head}: this crew would lose about ${fa(cost)} to bandits.`;
}
