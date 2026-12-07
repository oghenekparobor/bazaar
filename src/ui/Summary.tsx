"use client";

// Summary panel (SPEC.md "Panels" and "Endings a trade can have"), in the Market Day style:
// shown on every ending once the crew is home. Reason, then the cost breakdown (SPEC-ADDONS.md "Summary"):
// price result, gate tolls, rent, bandits (already inside the price result) and the net result.

import { PLACES } from "@/game/farms";
import { defenderOf, herd } from "@/game/mapping";
import { gameStore, useGameStore, type Ending } from "@/store/gameStore";
import { dark, fa, fu, sg, sgs } from "./market/format";

/** guards: "Bulls" on a long, "Bears" on a short. */
type Copy = Record<Ending["reason"], (guards: string) => string>;

export const TITLE: Copy = {
  manual: () => "Packed up",
  bell: () => "The shield held",
  stopLoss: (g) => `${g} held the line`,
  liquidated: () => "Burned down",
};

const LINE: Copy = {
  manual: () => "You packed up at the current price. The coins went back to the market chest.",
  bell: () => "The price reached your shield (take-profit). The farm packed up and kept the profit.",
  stopLoss: (g) => `The price reached your line (stop-loss). The ${g.toLowerCase()} drove the attackers back and the farm packed up with what was left.`,
  liquidated: () => "The price reached the burn-down price (liquidation). This farm is ash, and the coins you loaded on it are gone. Your other farms and your coins at market are not touched.",
};

export function Summary() {
  const ending = useGameStore((s) => s.ending);
  const home = useGameStore((s) => !!s.ending && s.farms[s.ending.farm].crew.phase === "home");
  const more = useGameStore((s) => Object.values(s.farms).filter((f) => f.ending).length > 1);
  if (!ending || !home) return null;

  const f = PLACES[ending.farm];
  const guards = herd(defenderOf(ending.side));
  return (
    <div className="absolute inset-0 z-[8] flex items-center justify-center p-3.5" style={{ background: "rgba(22,28,46,.5)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="summary-title" className="md-panel w-full max-w-sm overflow-hidden">
        <div className="flex flex-col gap-1 bg-[#161c2e] px-4 pb-3 pt-4 text-[#fff6e3]">
          <span className="md-label text-[12px] text-[#b8c4d6]">
            {f.name} · {ending.good} · {ending.side === "long" ? "full crates (long)" : "empty crates (short)"}
          </span>
          <h2
            id="summary-title"
            className="text-[26px] font-bold leading-tight"
            style={{ color: ending.reason === "liquidated" ? "#ff9a8a" : ending.net >= 0 ? "#6fe08a" : "#ff7b6b" }}
          >
            {TITLE[ending.reason](guards)}
          </h2>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm leading-snug">{LINE[ending.reason](guards)}</p>
          <div className="flex flex-col gap-1.5 border-[3px] border-dashed border-[#161c2e] px-3 py-2 text-sm">
            {[
              ["Price profit or loss", "from entry and exit prices", sg(ending.realizedPnl), dark(ending.realizedPnl)],
              ["Exchange fee", `gate toll · Phoenix${ending.openLiquidity ? (ending.openLiquidity === "maker" ? " · entry (trap)" : " · entry (went now)") : ""}`, sgs(-(ending.fees - ending.builderFees)), dark(-ending.fees)],
              ["Bazaar fee", "gate toll · this game", sgs(-ending.builderFees), dark(-ending.builderFees)],
              [ending.funding >= 0 ? "Rent paid" : "Rebate earned", "funding", sgs(-ending.funding), dark(-ending.funding)],
              ["Lost to bandits", "slippage · already included in the price result", fa(ending.slippage), "#5f5140"],
              ...ending.parts.map((x, i) => [`Part ${i + 1} sent home · ${Math.round(x.share * 100)}%`, "profit or loss banked early · already included above", sg(x.backUsdc - x.stakeUsdc), dark(x.backUsdc - x.stakeUsdc)]),
            ].map(([a, b, v, c]) => (
              <div key={a} className="flex items-baseline justify-between gap-3">
                <span className="flex flex-col leading-tight">
                  <span>{a}</span>
                  <span className="text-[12px] text-[#5f5140]">{b}</span>
                </span>
                <span className="whitespace-nowrap font-semibold" style={{ color: c }}>
                  {v}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-end justify-between bg-[#161c2e] px-3 py-2 text-[#fff6e3]">
            <span className="flex flex-col">
              <span className="md-label text-[11px] text-[#b8c4d6]">Net result</span>
              <span className="text-[28px] font-bold leading-tight" style={{ color: ending.net >= 0 ? "#6fe08a" : "#ff7b6b" }}>
                {sg(ending.net)} USDC
              </span>
              <span className="text-[12px] text-[#a3afc4]">price result − tolls − rent</span>
            </span>
            <span className="pb-1 text-right text-[12px] text-[#b8c4d6]">
              {fu(ending.coinsOut)} USDC
              <br />
              back in the chest
            </span>
          </div>
          <button className="md-btn-gold min-h-[52px] text-lg font-bold" onClick={gameStore.getState().dismissEnding}>
            {more ? "Next farm" : "Back to the farms"}
          </button>
        </div>
      </section>
    </div>
  );
}
