"use client";

// One trader's plot: a small picture of their position. Risk is drawn as large as reward.

import type { Side } from "@/engine/types";
import type { Good } from "@/engine/types";
import { attackerOf, crewForLeverage, dangerStage, type DangerStage } from "@/game/mapping";

const GOODS_IMG: Record<Good, string> = { SOL: "G", BTC: "W", ETH: "M" };
const ATTACKERS: Record<DangerStage, number> = { quiet: 0, prowling: 1, attacking: 2, ablaze: 3, destroyed: 3 };
const FLAMES: Record<DangerStage, number> = { quiet: 0, prowling: 0, attacking: 1, ablaze: 3, destroyed: 4 };
const list = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Cash stack height, 1 to 5: one step per 4% of price result. */
export const cashHeight = (pnlPct: number) => Math.min(5, 1 + Math.round(Math.abs(pnlPct) / 0.04));

export function PlotScene({ good, side, danger, leverage, pnlPct, stop, tall }: { good: Good; side: Side; danger: number; leverage: number; pnlPct: number; stop?: boolean; tall?: boolean }) {
  const stage = dangerStage(danger), foe = attackerOf(side), guard = foe === "bear" ? "bull" : "bear";
  return (
    <div className={`wp ${tall ? "wp-tall" : ""}`} aria-hidden>
      <div className="wp-stage">
      <div className="wp-land" />
      <div className="wp-land wp-tint" style={{ background: stage === "ablaze" || stage === "destroyed" ? "rgba(255,90,40,.32)" : stage === "attacking" ? "rgba(255,140,60,.16)" : "transparent" }} />
      <div className="wp-good" style={{ backgroundImage: `url(/assets/ts/${GOODS_IMG[good]}.webp)` }} />
      {side === "short" && <div className="wp-crates"><i /><i /></div>}
      <div className="wp-crew">
        {list(crewForLeverage(leverage)).map((i) => (
          <i key={i} style={{ animationDelay: `${-i * 0.23}s` }} />
        ))}
      </div>
      <div className="wp-coins" style={{ color: pnlPct >= 0 ? "#7fd88f" : "#ff7b6b" }}>
        {list(cashHeight(pnlPct)).map((i) => (
          <i key={i} />
        ))}
      </div>
      <div className="wp-foes">
        {list(ATTACKERS[stage]).map((i) => (
          <i key={i} className={foe} style={{ animationDelay: `${-i * 0.3}s` }} />
        ))}
      </div>
      {stop && <div className="wp-guard"><i className={guard} /></div>}
      <div className="wp-fire">
        {list(FLAMES[stage]).map((i) => (
          <i key={i} style={{ animationDelay: `${-i * 0.2}s` }} />
        ))}
      </div>
      </div>
    </div>
  );
}
