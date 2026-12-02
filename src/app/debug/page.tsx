"use client";

// /debug: buttons and raw numbers for the paper engine (step 6).
// Prices are live from Phoenix; the nudge buttons shift them so endings can be tested on demand.

import { useEffect, useState } from "react";
import {
  BELL_PRESETS,
  FIREBREAK_PRESETS,
  LOAD_SIZES,
  distanceToFirePct,
  fire,
  stopPrice,
  takeProfitPrice,
  type LoadSize,
} from "@/engine/math";
import { PaperEngine } from "@/engine/paperEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type EngineState, type Good, type PriceTick, type Side } from "@/engine/types";
import { chestStep, chestTone, crowdMood, crowdSize, fireStage } from "@/game/mapping";
import { NudgeFeed } from "@/engine/nudgeFeed";

const API_URL = process.env.NEXT_PUBLIC_PHOENIX_API_URL;
const NUDGES = [-0.05, -0.01, -0.0025, 0.0025, 0.01, 0.05];

export default function DebugPage() {
  const [rig, setRig] = useState<{ feed: NudgeFeed; engine: PaperEngine } | null>(null);
  const [state, setState] = useState<EngineState | null>(null);
  const [ticks, setTicks] = useState<Partial<Record<Good, PriceTick>>>({});
  const [maxLev, setMaxLev] = useState<Partial<Record<Good, number>>>({});

  const [good, setGood] = useState<Good>("SOL");
  const [side, setSide] = useState<Side>("long");
  const [coins, setCoins] = useState("100");
  const [load, setLoad] = useState<LoadSize>("caravan");
  const [moveCoins, setMoveCoins] = useState("100");

  useEffect(() => {
    const feed = new NudgeFeed(new PhoenixPriceFeed({ apiUrl: API_URL }));
    const engine = new PaperEngine(feed);
    const offs = [
      engine.subscribe(setState),
      ...GOODS.map((g) => feed.subscribe(g, (t) => setTicks((prev) => ({ ...prev, [g]: t })))),
    ];
    GOODS.forEach((g) =>
      feed.getMaxLeverage(g).then(
        (m) => setMaxLev((prev) => ({ ...prev, [g]: m })),
        () => {},
      ),
    );
    // The engine needs localStorage and a socket, so it is built here (client only), not during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRig({ feed, engine });
    return () => {
      offs.forEach((off) => off());
      engine.dispose();
      feed.dispose();
    };
  }, []);

  if (!rig || !state) return <main className="p-8 font-mono text-sm">Loading…</main>;
  const { feed, engine } = rig;
  const p = state.position;

  // Actions reject with a plain message that the engine also puts in state.error, so just swallow here.
  const act = (fn: () => Promise<void> | void) => () => {
    Promise.resolve()
      .then(fn)
      .catch(() => {});
  };

  const btn = "rounded border px-2 py-1 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800";
  const field = "rounded border bg-transparent px-2 py-1";
  const n = (x: number | null | undefined, d = 4) =>
    x == null || !Number.isFinite(x) ? "-" : x.toLocaleString("en-US", { maximumFractionDigits: d });

  const fireValue = p ? fire(p.side, p.entryPrice, p.markPrice, p.liqPrice) : 0;
  const tick = p ? ticks[p.good] : undefined;

  return (
    <main className="space-y-8 p-8 font-mono text-sm">
      <h1 className="text-lg font-bold">/debug: paper engine</h1>

      <section>
        <h2 className="mb-2 font-bold">Prices (live Phoenix mark × nudge)</h2>
        <table>
          <tbody>
            {GOODS.map((g) => {
              const off = feed.offset(g);
              return (
                <tr key={g}>
                  <td className="pr-4 font-bold">{g}</td>
                  <td className="pr-4 text-right">{n(ticks[g]?.mark)}</td>
                  <td className="pr-4 text-zinc-500">real {n(feed.realMark(g))}</td>
                  <td className={`pr-4 ${off ? "text-amber-600" : "text-zinc-500"}`}>nudge {(off * 100).toFixed(2)}%</td>
                  <td className="pr-4 text-zinc-500">60 s {((ticks[g]?.change60s ?? 0) * 100).toFixed(3)}%</td>
                  <td className="pr-4 text-zinc-500">max {maxLev[g] ?? "…"}x</td>
                  <td className="space-x-1">
                    {NUDGES.map((d) => (
                      <button key={d} className={btn} onClick={() => feed.setOffset(g, off + d)}>
                        {d > 0 ? "+" : ""}
                        {(d * 100).toFixed(2)}%
                      </button>
                    ))}
                    <button className={btn} onClick={() => feed.setOffset(g, 0)}>
                      live
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 font-bold">Coins</h2>
        <p className="mb-2">
          home <b>{n(state.walletUsdc, 6)}</b> · market <b>{n(state.marketUsdc, 6)}</b> · ready {String(state.ready)} · busy{" "}
          {state.busy ?? "-"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${field} w-24`} value={moveCoins} onChange={(e) => setMoveCoins(e.target.value)} />
          <button className={btn} onClick={act(() => engine.loadCoins(Number(moveCoins)))}>
            Load coins
          </button>
          <button className={btn} onClick={act(() => engine.takeCoinsHome(Number(moveCoins)))}>
            Take coins home
          </button>
          <button className={btn} onClick={() => engine.reset()}>
            Reset paper coins
          </button>
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-bold">Trip</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select className={field} value={good} onChange={(e) => setGood(e.target.value as Good)}>
            {GOODS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select className={field} value={side} onChange={(e) => setSide(e.target.value as Side)}>
            <option value="long">long (full crates)</option>
            <option value="short">short (IOU crates)</option>
          </select>
          <input className={`${field} w-24`} value={coins} onChange={(e) => setCoins(e.target.value)} /> coins
          <select className={field} value={load} onChange={(e) => setLoad(e.target.value as LoadSize)}>
            {(Object.keys(LOAD_SIZES) as LoadSize[]).map((k) => (
              <option key={k} value={k}>
                {k} {LOAD_SIZES[k]}x
              </option>
            ))}
          </select>
          <button
            className={btn}
            disabled={!!p}
            onClick={act(() =>
              engine.open({ good, side, collateralUsdc: Number(coins), leverage: Math.min(LOAD_SIZES[load], maxLev[good] ?? LOAD_SIZES[load]) }),
            )}
          >
            Send trader (open)
          </button>
        </div>
      </section>

      {state.error && <p className="font-bold text-red-600">error: {state.error}</p>}

      <section>
        <h2 className="mb-2 font-bold">Position</h2>
        {!p ? (
          <p className="text-zinc-500">none</p>
        ) : (
          <div className="space-y-3">
            <table>
              <tbody>
                {(
                  [
                    ["good / side", `${p.good} ${p.side}`],
                    ["coins loaded", n(p.collateralUsdc)],
                    ["leverage", `${p.leverage}x`],
                    ["size", `${n(p.size, 6)} ${p.good}`],
                    ["entry", n(p.entryPrice)],
                    ["mark", n(p.markPrice)],
                    ["liq price", n(p.liqPrice)],
                    ["unrealized pnl", `${n(p.unrealizedPnl, 6)} USDC`],
                    ["firebreak (stop)", n(p.stopPrice)],
                    ["bell (take profit)", n(p.takeProfitPrice)],
                    ["fire", `${fireValue.toFixed(4)} → ${fireStage(fireValue)}`],
                    ["distance to fire", `${n(distanceToFirePct(p.side, p.markPrice, p.liqPrice), 3)}%`],
                    ["crowd", `${crowdSize(tick?.change60s ?? 0)} buyers, ${crowdMood(p.side, tick?.change60s ?? 0)}`],
                    ["chest", `step ${chestStep(p.collateralUsdc, p.unrealizedPnl)}/4, ${chestTone(p.unrealizedPnl)}`],
                  ] as const
                ).map(([k, v]) => (
                  <tr key={k}>
                    <td className="pr-6 text-zinc-500">{k}</td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24">Firebreak:</span>
              {FIREBREAK_PRESETS.map((f) => {
                const price = stopPrice(p.side, p.entryPrice, p.leverage, f);
                return (
                  <button key={f} className={btn} onClick={act(() => engine.setFirebreak(price))}>
                    lose {n(p.collateralUsdc * f, 2)} @ {n(price)}
                  </button>
                );
              })}
              <button className={btn} onClick={act(() => engine.setFirebreak(null))}>
                clear
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24">Bell:</span>
              {BELL_PRESETS.map((g) => {
                const price = takeProfitPrice(p.side, p.entryPrice, p.leverage, g);
                return (
                  <button key={g} className={btn} onClick={act(() => engine.setBell(price))}>
                    gain {n(p.collateralUsdc * g, 2)} @ {n(price)}
                  </button>
                );
              })}
              <button className={btn} onClick={act(() => engine.setBell(null))}>
                clear
              </button>
            </div>
            <button className={btn} onClick={act(() => engine.close())}>
              Pack up (close)
            </button>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-bold">Last ending</h2>
        {state.lastClose ? (
          <p>
            {state.lastClose.reason} · realized {n(state.lastClose.realizedPnl, 6)} USDC
          </p>
        ) : (
          <p className="text-zinc-500">none</p>
        )}
      </section>

      <details>
        <summary className="cursor-pointer text-zinc-500">Raw engine state</summary>
        <pre className="mt-2 text-xs">{JSON.stringify(state, null, 2)}</pre>
      </details>
    </main>
  );
}
