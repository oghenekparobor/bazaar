// Watches the game's own state and sends an event after the thing it describes has happened. The game does not know it is watched.
import { FARM_IDS } from "@/engine/types";
import { crewForLeverage } from "@/game/mapping";
import { gameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { walletStore } from "@/store/walletStore";
import { worldStore } from "@/store/worldStore";
import { amountBucket, durationBucket, errorCode, identify, resultBucket, track } from "./product";

const LAST = "bazaar.lastWallet";
const stored = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const walletName = () => {
  if (gameStore.getState().oneTap) return "Privy";
  try {
    return String(JSON.parse(stored("walletName") ?? '""')); // kept by the wallet connector
  } catch {
    return "";
  }
};

export function watchGame(): () => void {
  track("game_opened", { mode: gameStore.getState().mode });
  /** Guards chosen on the trade sheet are placed just after the trade opens. */
  let planned = { stop: false, tp: false };

  const offGame = gameStore.subscribe((s, was) => {
    if (s.walletAddress !== was.walletAddress) {
      identify(s.walletAddress);
      // A wallet that reconnects by itself on page load is not a new connection.
      if (s.walletAddress && stored(LAST) !== s.walletAddress) track("wallet_connected", { wallet_kind: walletStore.getState().kind, wallet_name: walletName() });
      try {
        if (s.walletAddress) localStorage.setItem(LAST, s.walletAddress);
        else localStorage.removeItem(LAST);
      } catch {
        /* no storage */
      }
    }
    if (s.mode !== was.mode) track("mode_switched", { to: s.mode });
    if (s.selectedGood && s.selectedGood !== was.selectedGood) track("farm_selected", { good: s.selectedGood });
    if (s.farms === was.farms) return;
    for (const farm of FARM_IDS) {
      const now = s.farms[farm], then = was.farms[farm];
      if (now.engine === then.engine || !now.engine || !then.engine?.ready) continue;

      const { mode, position: p, error } = now.engine, old = then.engine.position;
      const wallet_kind = mode === "live" ? walletStore.getState().kind : null, size = (lev: number, g: string) => crewForLeverage(lev, s.maxLeverage[g]);
      if (p && !old && now.opening) {
        const { stop, tp, coins } = s.trip, copy = worldStore.getState().draft;
        planned = { stop: stop != null, tp: tp != null };
        track("trade_opened", {
          mode, farm, symbol: p.good, good: p.good, side: p.side, workers: size(now.opening.leverage, p.good), coins_bucket: amountBucket(coins),
          had_stop_loss: planned.stop, had_take_profit: planned.tp, is_copy: copy?.good === p.good && copy.side === p.side, wallet_kind,
        });
      }
      if (p && old) {
        if (p.stopPrice != null && old.stopPrice == null) {
          track("stop_loss_set", { mode, when: planned.stop ? "before" : "during" });
          planned.stop = false;
        }
        if (p.takeProfitPrice != null && old.takeProfitPrice == null) {
          track("take_profit_set", { mode, when: planned.tp ? "before" : "during" });
          planned.tp = false;
        }
        if (p.addedMarginUsdc > old.addedMarginUsdc) track("margin_added", { mode });
      }
      const e = now.ending;
      if (old && !p && e && e !== then.ending)
        track("trade_ended", {
          mode, farm, symbol: e.good, good: e.good, side: e.side, workers: size(old.leverage, e.good), ending: { manual: "packedUp", bell: "takeProfit", stopLoss: "stopLoss", liquidated: "liquidated" }[e.reason],
          result_bucket: resultBucket(e.coinsIn > 0 ? e.net / e.coinsIn : 0), duration_bucket: durationBucket(e.at - old.openedAt),
        });
      if (error && error !== then.engine.error) track("error_shown", { code: errorCode(error) });
    }
  });
  const offUi = uiStore.subscribe((s, was) => s.hall && !was.hall && track("town_hall_opened", { tab: "trades" }));
  return () => {
    offGame();
    offUi();
  };
}
