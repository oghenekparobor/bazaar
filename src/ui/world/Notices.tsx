"use client";

// Favourites and the copied trader, checked every 30 seconds while the game is open. Nothing is ever copied automatically.

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { farmIdOf, homeFarm } from "@/game/farms";
import { herd, attackerOf } from "@/game/mapping";
import { gameStore, useGameStore } from "@/store/gameStore";
import { loadWorldStore, useWorld, worldStore, type CopyDraft } from "@/store/worldStore";
import { getClosedTrades, getTraderPlots } from "@/world/client";
import type { WorldPlot } from "@/world/types";
import { pc, short } from "../market/format";
import { landCopy } from "../market/actions";

const CHECK_MS = 30_000;
const sideWord = (s: WorldPlot["side"]) => (s === "long" ? "produce" : "IOU");
export const draftOf = (p: Pick<WorldPlot, "authority" | "good" | "side" | "entryPrice" | "liqPrice">, stopPrice: number | null = null, takeProfitPrice: number | null = null): CopyDraft => ({
  authority: p.authority, good: p.good, side: p.side, entryPrice: p.entryPrice, liqPrice: p.liqPrice, stopPrice, takeProfitPrice,
});

function useWatch() {
  useEffect(() => {
    loadWorldStore();
    let seen: Map<string, WorldPlot> | null = null, known = new Set<string>(), stopped = false, last = Date.now();
    const check = async () => {
      const { favourites, copiedFrom, notify } = worldStore.getState();
      const who = [...new Set([...favourites, ...(copiedFrom ? [copiedFrom.authority] : [])])];
      if (!who.length || document.hidden) return;
      let plots: WorldPlot[];
      try {
        plots = await getTraderPlots(who);
      } catch {
        return; // try again at the next check
      }
      if (stopped) return;
      const now = new Map(plots.map((p) => [p.id, p]));
      for (const p of plots) {
        if (seen && known.has(p.authority) && !seen.has(p.id) && favourites.includes(p.authority)) {
          notify({ text: `${short(p.authority)} opened a ${homeFarm(p.good).name.toLowerCase()} · ${sideWord(p.side)}`, copy: draftOf(p) });
        }
      }
      const since = last - 10 * 60_000;
      last = Date.now();
      for (const p of seen?.values() ?? []) {
        if (now.has(p.id) || !who.includes(p.authority)) continue;
        // Gone from the map: ask Phoenix how it ended before saying anything.
        const end = (await getClosedTrades(p.authority).catch(() => [])).find((c) => c.symbol === p.good && c.side === p.side && c.closedAt > since);
        if (!end || stopped) continue;
        const farm = homeFarm(p.good).name.toLowerCase(), g = gameStore.getState(), mine = farmIdOf(g.assigned, p.good);
        const copied = copiedFrom?.authority === p.authority && copiedFrom.good === p.good && copiedFrom.side === p.side && mine && g.farms[mine].engine?.position;
        notify({
          text: end.liquidated ? `${short(p.authority)}'s ${farm} burned down: the ${herd(attackerOf(p.side)).toLowerCase()} won` : `${short(p.authority)} packed up a ${farm}${end.pnlPct == null ? "" : ` · ${pc(end.pnlPct)}`}`,
          packUp: (copied && mine) || undefined,
        });
      }
      seen = now;
      known = new Set(who);
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    // The tag belongs to one position: drop it when that position ends.
    const off = gameStore.subscribe((s, prev) => {
      const good = worldStore.getState().copiedFrom?.good, id = farmIdOf(s.assigned, good);
      if (id && prev.farms[id].engine?.position && s.farms[id].engine && !s.farms[id].engine.position) worldStore.getState().setCopiedFrom(null);
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      off();
    };
  }, []);
}

/** home: the island is on this page, so Copy and Pack up act here. Elsewhere they go to the island first. */
export function Notices({ home }: { home?: boolean }) {
  useWatch();
  const notices = useWorld((s) => s.notices);
  const farms = useGameStore((s) => s.farms);
  const router = useRouter();
  if (!notices.length) return null;
  const copy = (d: CopyDraft) => {
    worldStore.setState({ draft: d });
    if (home) landCopy();
    else router.push("/");
  };
  return (
    <div className={`fixed left-3 z-20 flex w-[min(360px,calc(100%-24px))] flex-col gap-2 ${home ? "top-[130px]" : "bottom-3"}`} role="status">
      {notices.map((n) => (
        <div key={n.id} className="flex items-center gap-2.5 border-[3px] border-[#f2c14e] bg-[#161c2e] px-2.5 py-2 text-[13px] leading-snug text-[#fff6e3]">
          <span className="flex-1">{n.text}</span>
          {n.copy && (
            <button className="md-btn-gold min-h-9 px-2.5 font-bold" onClick={() => copy(n.copy!)}>
              Copy
            </button>
          )}
          {n.packUp && home && farms[n.packUp].crew.phase === "at-farm" && (
            <button className="md-btn-gold min-h-9 px-2.5 font-bold" onClick={() => (worldStore.getState().dismiss(n.id), void gameStore.getState().packUp(n.packUp))}>
              Pack up
            </button>
          )}
          <button className="px-1 text-lg" aria-label="Dismiss" onClick={() => worldStore.getState().dismiss(n.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
