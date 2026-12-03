"use client";

// /debug: wind (volatility), stampede (burst) and crowd (funding) for every market. Nudging a price feeds these too.

import { useEffect, useState } from "react";
import type { NudgeFeed } from "@/engine/nudgeFeed";
import { GOODS, type Good } from "@/engine/types";
import { VolatilityTracker, baselineOf, burstAt, crowdOf, type Baseline, type Volatility } from "@/engine/volatility";
import { RIVALS, WIND } from "@/game/mapping";

type Row = { base?: Baseline; now?: Volatility; crowd?: ReturnType<typeof crowdOf>; openInterest?: number };
const pct = (x: number | undefined, d = 3) => (x == null ? "…" : `${(x * 100).toFixed(d)}%`);

export function Weather({ feed }: { feed: NudgeFeed }) {
  const [rows, setRows] = useState<Partial<Record<Good, Row>>>({});

  useEffect(() => {
    let alive = true;
    const put = (g: Good, r: Row) => alive && setRows((prev) => ({ ...prev, [g]: { ...prev[g], ...r } }));
    const offs: (() => void)[] = [];
    for (const g of GOODS) {
      feed.getOhlc(g, "1m", 1440).then(
        (cs) => {
          const base = baselineOf(cs);
          if (!base || !alive) return;
          const tracker = new VolatilityTracker(base, cs.slice(-5));
          put(g, { base });
          offs.push(feed.subscribe(g, (t) => put(g, { now: tracker.push(t.at, t.mark) })));
        },
        () => {},
      );
      feed.getFunding(g).then(
        (f) => put(g, { crowd: crowdOf(f.rate, f.intervalSec), openInterest: f.openInterest }),
        () => {},
      );
    }
    return () => {
      alive = false;
      offs.forEach((off) => off());
    };
  }, [feed]);

  return (
    <section>
      <h2 className="mb-2 font-bold">Weather (nudge a price by 1% to start a stampede)</h2>
      <table>
        <tbody>
          {GOODS.map((g) => {
            const { base, now, crowd, openInterest } = rows[g] ?? {};
            return (
              <tr key={g}>
                <td className="pr-4 font-bold">{g}</td>
                <td className="pr-4">wind {now ? `${WIND[now.level]} (${now.ratio.toFixed(2)}x)` : "…"}</td>
                <td className="pr-4 text-zinc-500">
                  5 min range {pct(now?.range5m)}, normal {pct(base?.typical5m)}
                </td>
                <td className="pr-4">stampede {now?.burst ? `${now.burst.direction} ${pct(now.burst.movePct, 2)}` : "no"}</td>
                <td className="pr-4 text-zinc-500">needs {base ? pct(burstAt(base.typical60), 2) : "…"} in a minute</td>
                <td className="pr-4">
                  crowd {crowd ? `${crowd.level} ${crowd.side ?? ""} (${pct(crowd.annualized, 1)} a year, ${RIVALS[crowd.level]} crews)` : "…"}
                </td>
                <td className="text-zinc-500">open interest {openInterest?.toLocaleString("en-US") ?? "…"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
