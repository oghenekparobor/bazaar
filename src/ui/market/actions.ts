// UI actions shared by the island, the ledger and the sheets.

import type { Good } from "@/engine/types";
import { FARMS } from "@/game/farms";
import { gameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { islandRef } from "./islandRef";

/** Coins the trade sheet can load: Paper also takes coins straight from home. */
export const availableCoins = () => {
  const e = gameStore.getState().engine;
  if (!e) return 0;
  return Math.floor((e.marketUsdc + (e.mode === "paper" ? e.walletUsdc : 0)) * 100) / 100;
};

/** Tap on a farm: the open farm shows its ledger; any other farm opens the trade sheet. */
export function pickFarm(good: Good) {
  const s = gameStore.getState();
  const f = FARMS[good];
  if (s.engine?.position?.good === good) {
    uiStore.setState({ sheet: null, expanded: true });
    islandRef.current?.focusFarm(f.x, f.y, false);
    return;
  }
  s.selectGood(good);
  const avail = availableCoins();
  // Default load: a quarter of what is available (at least 1, never more than there is).
  s.setTrip({ coins: Math.min(avail, Math.max(1, Math.floor(avail * 0.25 * 100) / 100)) });
  uiStore.setState({ sheet: "trade" });
  islandRef.current?.focusFarm(f.x, f.y, true);
}

export function openLoad(dir: "in" | "out") {
  uiStore.setState({ sheet: "load", loadDir: dir });
}

export function openGuard(kind: "stop" | "tp" | "fence") {
  if (!gameStore.getState().engine?.position) return;
  uiStore.setState({ sheet: "guard", guard: kind });
}

export async function startTrade() {
  const s = gameStore.getState();
  const good = s.selectedGood;
  uiStore.setState({ sheet: null, expanded: false });
  await s.startHarvest();
  const p = gameStore.getState().engine?.position;
  if (good && p?.good === good) islandRef.current?.focusFarm(FARMS[good].x, FARMS[good].y, false);
}
