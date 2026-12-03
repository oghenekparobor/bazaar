// Watches the game's own state and sends an event after the thing it describes has happened. The game does not know it is watched.
import { effectiveLeverage } from "@/engine/math";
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
    if (s.engine === was.engine || !s.engine || !was.engine?.ready) return;

    const { mode, position: p, error } = s.engine, old = was.engine.position;
    const wallet_kind = mode === "live" ? walletStore.getState().kind : null;
    if (p && !old && s.opening) {
      const { stop, tp, coins } = s.trip, copy = worldStore.getState().draft;
      planned = { stop: stop != null, tp: tp != null };
      track("trade_opened", {
        mode, good: p.good, side: p.side, workers: crewForLeverage(effectiveLeverage(s.trip.lev, s.maxLeverage[p.good] ?? s.trip.lev)), coins_bucket: amountBucket(coins),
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
    const e = s.ending;
    if (old && !p && e && e !== was.ending)
      track("trade_ended", {
        mode, good: e.good, side: e.side, workers: crewForLeverage(old.leverage), ending: { manual: "packedUp", bell: "takeProfit", stopLoss: "stopLoss", liquidated: "liquidated" }[e.reason],
        result_bucket: resultBucket(e.coinsIn > 0 ? e.net / e.coinsIn : 0), duration_bucket: durationBucket(e.at - old.openedAt),
      });
    if (error && error !== was.engine.error) track("error_shown", { code: errorCode(error) });
  });
  const offUi = uiStore.subscribe((s, was) => s.hall && !was.hall && track("town_hall_opened", { tab: "trades" }));
  return () => {
    offGame();
    offUi();
  };
}
