"use client";

// Summary panel (SPEC.md "Panels" and "Endings a trade can have"), in the Market Day style:
// shown on every ending once the crew is home. Reason, coins in, coins out, profit or loss.

import { FARMS } from "@/game/farms";
import { gameStore, useGameStore, type Ending } from "@/store/gameStore";
import { fu, sg } from "./market/format";

const TITLE: Record<Ending["reason"], string> = {
  manual: "Packed up",
  bell: "Ding! The bell rang",
  gutter: "The gutter caught it",
  liquidated: "Flooded!",
};

const LINE: Record<Ending["reason"], string> = {
  manual: "You packed up at the current price. The coins went back to the market chest.",
  bell: "The price reached your bell (take-profit). The farm packed up and kept the profit.",
  gutter: "The price reached your gutter (stop-loss). The farm packed up before the flood could reach it.",
  liquidated: "The price reached the flood line (liquidation). The farm washed out and the coins you loaded are gone.",
};

export function Summary() {
  const ending = useGameStore((s) => s.ending);
  const home = useGameStore((s) => s.crew.phase === "home");
  if (!ending || !home) return null;

  const f = FARMS[ending.good];
  const ink = ending.reason === "liquidated" ? "#1f5f7a" : ending.realizedPnl >= 0 ? "#1f6e3a" : "#a8322a";
  return (
    <div className="absolute inset-0 z-[8] flex items-center justify-center p-3.5" style={{ background: "rgba(22,28,46,.5)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="summary-title" className="md-panel w-full max-w-sm overflow-hidden">
        <div className="flex flex-col gap-1 bg-[#161c2e] px-4 pb-3 pt-4 text-[#fff6e3]">
          <span className="md-label text-[11px] text-[#b8c4d6]">
            {f.name} · {ending.good} · {ending.side === "long" ? "full crates (long)" : "empty crates (short)"}
          </span>
          <h2
            id="summary-title"
            className="text-[26px] font-bold leading-none"
            style={{ color: ending.reason === "liquidated" ? "#7fcde6" : ending.realizedPnl >= 0 ? "#6fe08a" : "#ff7b6b" }}
          >
            {TITLE[ending.reason]}
          </h2>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm leading-snug">{LINE[ending.reason]}</p>
          <div className="flex flex-col gap-1 border-[3px] border-dashed border-[#161c2e] px-3 py-2 text-sm">
            <div className="flex justify-between">
              <span>
                Coins in <span className="text-xs text-[#5f5140]">load · margin</span>
              </span>
              <span className="font-semibold">{fu(ending.coinsIn)} USDC</span>
            </div>
            <div className="flex justify-between">
              <span>
                Coins out <span className="text-xs text-[#5f5140]">back in the chest</span>
              </span>
              <span className="font-semibold">{fu(ending.coinsOut)} USDC</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between border-t-2 border-[#c9b48a] pt-1">
              <span className="font-bold">
                Takings <span className="text-xs font-normal text-[#5f5140]">profit / loss</span>
              </span>
              <span className="whitespace-nowrap text-2xl font-bold" style={{ color: ink }}>
                {sg(ending.realizedPnl)} USDC
              </span>
            </div>
          </div>
          <button className="md-btn-gold min-h-[52px] text-lg font-bold" onClick={gameStore.getState().dismissEnding}>
            Back to the farms
          </button>
        </div>
      </section>
    </div>
  );
}
