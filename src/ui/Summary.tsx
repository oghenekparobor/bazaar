"use client";

// Summary panel (SPEC.md "Panels" and "Endings a trade can have"):
// shown on every ending once the crew is home. Reason, coins in, coins out, profit or loss.

import { FARM_NAME, PRODUCE } from "@/game/layout";
import { gameStore, useGameStore, type Ending } from "@/store/gameStore";
import { money, signedMoney } from "./common";

const TITLE: Record<Ending["reason"], string> = {
  manual: "Packed up",
  bell: "The bell rang",
  gutter: "The gutter held",
  liquidated: "Washed away",
};

const LINE: Record<Ending["reason"], string> = {
  manual: "You packed up. The workers walked home and the cash stack went into the vault.",
  bell: "The price reached your bell (take profit). The workers walked home with a full cash stack.",
  gutter: "The price reached your gutter (stop loss). The water drained away at the gutter and the workers left with what was left.",
  liquidated:
    "The price moved far enough against you to reach the flood (liquidation). The farm and the sales desk were washed away, and the coins you loaded are gone.",
};

export function Summary() {
  const ending = useGameStore((s) => s.ending);
  const home = useGameStore((s) => s.crew.phase === "home");
  if (!ending || !home) return null;

  const washed = ending.reason === "liquidated";
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30">
      <section className="w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-stone-300 bg-amber-50 p-6 text-stone-900 shadow-2xl">
        <h2 className={`text-2xl font-bold ${washed ? "text-red-700" : ""}`}>{TITLE[ending.reason]}</h2>
        <p className="mb-4 mt-1 text-sm text-stone-600">
          {FARM_NAME[ending.good]} · {ending.good}, {ending.side === "long" ? `selling ${PRODUCE[ending.good]} (long)` : "selling IOU pre-orders (short)"}.{" "}
          {LINE[ending.reason]}
        </p>
        <dl className="grid grid-cols-2 gap-y-1 rounded bg-white/80 p-3 text-sm">
          <dt className="text-stone-500">Coins in</dt>
          <dd className="text-right">{money(ending.coinsIn)}</dd>
          <dt className="text-stone-500">Coins out</dt>
          <dd className="text-right">{money(ending.coinsOut)}</dd>
          <dt className="self-center font-bold">Profit or loss</dt>
          <dd
            className={`whitespace-nowrap text-right text-2xl font-bold ${ending.realizedPnl > 0 ? "text-green-700" : ending.realizedPnl < 0 ? "text-red-700" : ""}`}
          >
            {signedMoney(ending.realizedPnl)}
          </dd>
        </dl>
        <button
          className="mt-4 w-full rounded bg-stone-800 py-2 font-bold text-white hover:bg-stone-700"
          onClick={gameStore.getState().dismissEnding}
        >
          Back to the farms
        </button>
      </section>
    </div>
  );
}
