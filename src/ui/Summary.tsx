"use client";

// Summary panel (SPEC.md "Panels" and "Endings a trade can have"), in the Market Day style:
// shown on every ending once the crew is home. Reason, then the cost breakdown (SPEC-ADDONS.md "Summary"):
// price result, gate tolls, rent, bees (already inside the price result) and the net result.

import { FARMS } from "@/game/farms";
import { gameStore, useGameStore, type Ending } from "@/store/gameStore";
import { dark, fa, fu, sg, sgs } from "./market/format";

const TITLE: Record<Ending["reason"], string> = {
  manual: "Packed up",
  bell: "The shield held",
  gutter: "The gutter caught it",
  liquidated: "Flooded!",
};

const LINE: Record<Ending["reason"], string> = {
  manual: "You packed up at the current price. The coins went back to the market chest.",
  bell: "The price reached your shield (take-profit). The farm packed up and kept the profit.",
  gutter: "The price reached your gutter (stop-loss). The farm packed up before the flood could reach it.",
  liquidated: "The price reached the flood line (liquidation). The farm washed out and the coins you loaded are gone.",
};

export function Summary() {
  const ending = useGameStore((s) => s.ending);
  const home = useGameStore((s) => s.crew.phase === "home");
  if (!ending || !home) return null;

  const f = FARMS[ending.good];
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
            style={{ color: ending.reason === "liquidated" ? "#7fcde6" : ending.net >= 0 ? "#6fe08a" : "#ff7b6b" }}
          >
            {TITLE[ending.reason]}
          </h2>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm leading-snug">{LINE[ending.reason]}</p>
          <div className="flex flex-col gap-1.5 border-[3px] border-dashed border-[#161c2e] px-3 py-2 text-sm">
            {[
              ["Price profit or loss", "from entry and exit prices", sg(ending.realizedPnl), dark(ending.realizedPnl)],
              ["Gate tolls", "trading fees · open + close", sgs(-ending.fees), dark(-ending.fees)],
              [ending.funding >= 0 ? "Rent paid" : "Rebate earned", "funding", sgs(-ending.funding), dark(-ending.funding)],
              ["Stolen by bees", "slippage · already included in the price result", fa(ending.slippage), "#5f5140"],
            ].map(([a, b, v, c]) => (
              <div key={a} className="flex items-baseline justify-between gap-3">
                <span className="flex flex-col leading-tight">
                  <span>{a}</span>
                  <span className="text-[11px] text-[#5f5140]">{b}</span>
                </span>
                <span className="whitespace-nowrap font-semibold" style={{ color: c }}>
                  {v}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-end justify-between bg-[#161c2e] px-3 py-2 text-[#fff6e3]">
            <span className="flex flex-col">
              <span className="md-label text-[10px] text-[#b8c4d6]">Net result</span>
              <span className="text-[28px] font-bold leading-tight" style={{ color: ending.net >= 0 ? "#6fe08a" : "#ff7b6b" }}>
                {sg(ending.net)} USDC
              </span>
              <span className="text-[11px] text-[#a3afc4]">price result − tolls − rent</span>
            </span>
            <span className="pb-1 text-right text-[11px] text-[#b8c4d6]">
              {fu(ending.coinsOut)} USDC
              <br />
              back in the chest
            </span>
          </div>
          <button className="md-btn-gold min-h-[52px] text-lg font-bold" onClick={gameStore.getState().dismissEnding}>
            Back to the farms
          </button>
        </div>
      </section>
    </div>
  );
}
