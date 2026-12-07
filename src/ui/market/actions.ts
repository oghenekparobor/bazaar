// UI actions shared by the island, the ledger and the sheets.

import type { FarmId } from "@/engine/types";
import { crewLeverage } from "@/engine/math";
import { FARM_ORDER, PLACES, farmIdOf } from "@/game/farms";
import { canSwitch, gameStore } from "@/store/gameStore";
import { showToast, uiStore } from "@/store/uiStore";
import { worldStore } from "@/store/worldStore";
import { islandRef } from "./islandRef";

/** Coins the trade sheet can load: Paper also takes coins straight from home. */
export const availableCoins = () => {
  const e = gameStore.getState().engine;
  if (!e) return 0;
  return Math.floor((e.marketUsdc + (e.mode === "paper" ? e.walletUsdc : 0)) * 100) / 100;
};

/** Tap on a farm: a working farm shows its ledger; an idle one opens the trade sheet. */
export function pickFarm(id: FarmId) {
  worldStore.setState({ draft: null });
  const s = gameStore.getState();
  const f = PLACES[id], good = s.assigned[id];
  if (s.farms[id].engine?.position) {
    s.focusFarm(id);
    uiStore.setState({ sheet: null, expanded: true });
    islandRef.current?.focusFarm(f.x, f.y, false);
    return;
  }
  s.selectGood(good);
  const avail = availableCoins();
  // Default load: a quarter of what is available (at least 1, never more than there is).
  // Crew sizes follow the market: a leverage it does not offer goes back to one worker.
  const steps = crewLeverage(s.maxLeverage[good] ?? 20), lev = steps.includes(s.trip.lev) ? s.trip.lev : steps[0];
  s.setTrip({ lev, coins: Math.min(avail, Math.max(1, Math.floor(avail * 0.25 * 100) / 100)) });
  uiStore.setState({ sheet: "trade" });
  islandRef.current?.focusFarm(f.x, f.y, true);
}

/** The farm's sign: choose another market for it. */
export function openPicker(id: FarmId) {
  uiStore.setState({ sheet: "picker", pickFor: id });
  islandRef.current?.focusFarm(PLACES[id].x, PLACES[id].y, true);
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
  const good = s.selectedGood, id = farmIdOf(s.assigned, good);
  uiStore.setState({ sheet: null, expanded: false });
  await s.startHarvest();
  const p = id && gameStore.getState().farms[id].engine?.position;
  const d = worldStore.getState().draft;
  if (good && p?.good === good) worldStore.getState().setCopiedFrom(d && d.good === good && d.side === p.side ? { authority: d.authority, good, side: p.side } : null);
  worldStore.setState({ draft: null });
  if (id && p) islandRef.current?.focusFarm(PLACES[id].x, PLACES[id].y, false);
}

/** Open the trade sheet for a trade copied from the World: market and side only. The player sets the rest. */
export function landCopy() {
  const draft = worldStore.getState().draft;
  if (!draft) return;
  const s = gameStore.getState(), has = farmIdOf(s.assigned, draft.good);
  // The farm that has this market, or the first idle one takes it.
  const id = has ?? (draft.farm && canSwitch(s, draft.farm) ? draft.farm : FARM_ORDER.find((f) => canSwitch(s, f)));
  if (!id || s.farms[id].engine?.position || (!has && !s.assignFarm(id, draft.good))) {
    worldStore.setState({ draft: null });
    showToast(has ? `${draft.good} is already on a farm` : "Every farm is working", `Pack up ${has ? `the ${PLACES[has].name.toLowerCase()}` : "one"} first, then copy the trade.`, "#ff9a8a");
    return;
  }
  pickFarm(id);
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
