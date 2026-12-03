// UI actions shared by the island, the ledger and the sheets.

import type { Good } from "@/engine/types";
import { FARMS } from "@/game/farms";
import { gameStore } from "@/store/gameStore";
import { showToast, uiStore } from "@/store/uiStore";
import { worldStore } from "@/store/worldStore";
import { islandRef } from "./islandRef";

/** Coins the trade sheet can load: Paper also takes coins straight from home. */
export const availableCoins = () => {
  const e = gameStore.getState().engine;
  if (!e) return 0;
  return Math.floor((e.marketUsdc + (e.mode === "paper" ? e.walletUsdc : 0)) * 100) / 100;
};

/** Tap on a farm: the open farm shows its ledger; any other farm opens the trade sheet. */
export function pickFarm(good: Good) {
  worldStore.setState({ draft: null });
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

export function openGuard(kind: "stop" | "tp" | "fence" | "crew") {
  if (!gameStore.getState().engine?.position) return;
  uiStore.setState({ sheet: "guard", guard: kind });
}

export async function startTrade() {
  const s = gameStore.getState();
  const good = s.selectedGood;
  uiStore.setState({ sheet: null, expanded: false });
  await s.startHarvest();
  const p = gameStore.getState().engine?.position;
  const d = worldStore.getState().draft;
  if (good && p?.good === good) worldStore.getState().setCopiedFrom(d && d.good === good && d.side === p.side ? { authority: d.authority, good, side: p.side } : null);
  worldStore.setState({ draft: null });
  if (good && p?.good === good) islandRef.current?.focusFarm(FARMS[good].x, FARMS[good].y, false);
}

/** Open the trade sheet for a trade copied from the World: market and side only. The player sets the rest. */
export function landCopy() {
  const draft = worldStore.getState().draft;
  if (!draft) return;
  const s = gameStore.getState(), open = s.engine?.position;
  if (open) {
    worldStore.setState({ draft: null });
    showToast("One farm at a time", `Pack up the ${FARMS[open.good].name.toLowerCase()} first, then copy the trade.`, "#ff9a8a");
    return;
  }
  pickFarm(draft.good);
  s.setTrip({ side: draft.side });
  worldStore.setState({ draft });
}

/** Coming from the World page: wait until the engine is up, because building it resets the trade sheet. */
export function landCopyWhenReady(): () => void {
  if (!worldStore.getState().draft) return () => {};
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    stop();
    landCopy();
  };
  const off = gameStore.subscribe((s) => s.engine?.ready && go());
  const now = setTimeout(() => gameStore.getState().engine?.ready && go(), 50);
  const late = setTimeout(go, 6000); // Live with no wallet connected: show the sheet anyway
  const stop = () => {
    off();
    clearTimeout(now);
    clearTimeout(late);
  };
  return () => {
    done = true;
    stop();
  };
}
