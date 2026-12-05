"use client";

// /debug: buttons and raw numbers for either engine (steps 6 and 12).
// Paper: prices are live from Phoenix and the nudge buttons shift them so endings can be tested on demand.
// Live: the same buttons send real transactions from the connected wallet. No nudges in Live.

import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import {
  BELL_PRESETS,
  crewLeverage,
  STOP_PRESETS,
  LOAD_SIZES,
  distanceToLiqPct,
  danger,
  stopDanger,
  stopPrice,
  takeProfitPrice,
  type LoadSize,
} from "@/engine/math";
import { BUILDER } from "@/engine/builder";
import { externalWallet } from "@/wallet/external";
import { PaperEngine } from "@/engine/paperEngine";
import { PhoenixEngine } from "@/engine/phoenixEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type EngineState, type Good, type MarketInfo, type Mode, type PriceTick, type Side, type TradingEngine } from "@/engine/types";
import { cashStep, cashTone, crowdMood, crowdSize, dangerStage, ATTACKERS, attackerOf } from "@/game/mapping";
import { NudgeFeed } from "@/engine/nudgeFeed";
import { RPC_URL, WalletProviders } from "@/ui/WalletProviders";
import { Weather } from "./Weather";

const API_URL = process.env.NEXT_PUBLIC_PHOENIX_API_URL;
const NUDGES = [-0.05, -0.01, -0.0025, 0.0025, 0.01, 0.05];

export default function DebugPage() {
  return (
    <WalletProviders>
      <Debug />
    </WalletProviders>
  );
}

/** Every market a farm can trade, with its three crew sizes. */
function Markets({ feed }: { feed: NudgeFeed }) {
  const [list, setList] = useState<MarketInfo[]>([]);
  useEffect(() => void feed.listMarkets().then(setList, () => {}), [feed]);
  return (
    <details>
      <summary className="cursor-pointer text-zinc-500">{list.length} markets and their crew sizes</summary>
      <pre className="mt-2 text-xs">{list.map((m) => `${m.symbol.padEnd(12)}${m.assetClass.padEnd(11)}max ${`${m.maxLeverage}x`.padEnd(5)} crew ${crewLeverage(m.maxLeverage).join(" / ")}${m.isOpen ? "" : "  closed"}`).join("\n")}</pre>
    </details>
  );
}

function Debug() {
  const wallet = useWallet();
  const address = wallet.publicKey?.toBase58() ?? null;
  // Latest signer, read at signing time, so a wallet-adapter re-render does not rebuild the engine.
  const signRef = useRef(wallet.signTransaction);
  useEffect(() => {
    signRef.current = wallet.signTransaction;
  }, [wallet.signTransaction]);

  const [mode, setMode] = useState<Mode>("paper");
  const [rig, setRig] = useState<{ feed: NudgeFeed; engine: TradingEngine } | null>(null);
  const [state, setState] = useState<EngineState | null>(null);
  const [ticks, setTicks] = useState<Partial<Record<Good, PriceTick>>>({});
  const [maxLev, setMaxLev] = useState<Partial<Record<Good, number>>>({});

  const [good, setGood] = useState<Good>("SOL");
  const [side, setSide] = useState<Side>("long");
  const [coins, setCoins] = useState("100");
  const [load, setLoad] = useState<LoadSize>("backpack");
  const [moveCoins, setMoveCoins] = useState("100");
  const [customStop, setCustomStop] = useState("");
  const [customBell, setCustomBell] = useState("");

  useEffect(() => {
    if (mode === "live" && !address) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRig(null);
      return;
    }
    const feed = new NudgeFeed(new PhoenixPriceFeed({ apiUrl: API_URL }));
    const engine: TradingEngine =
      mode === "paper"
        ? new PaperEngine(feed, { builder: BUILDER })
        : new PhoenixEngine(
            feed,
            externalWallet(address!, async (tx) => {
              const sign = signRef.current;
              if (!sign) throw new Error("This wallet cannot sign transactions");
              return sign(tx);
            }),
            { apiUrl: API_URL, rpcUrl: RPC_URL, builder: BUILDER },
          );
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
    setRig({ feed, engine });
    return () => {
      offs.forEach((off) => off());
      engine.dispose();
      feed.dispose();
      setState(null);
    };
  }, [mode, address]);

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-lg font-bold">/debug: {mode} engine</h1>
      {(["paper", "live"] as const).map((m) => (
        <button
          key={m}
          className={`rounded border px-3 py-1 ${mode === m ? (m === "live" ? "bg-red-700 text-white" : "bg-sky-700 text-white") : ""}`}
          disabled={!!state?.position}
          title={state?.position ? "Pack up before switching" : undefined}
          onClick={() => setMode(m)}
        >
          {m}
        </button>
      ))}
      {mode === "live" && <WalletMultiButton />}
      {mode === "live" && <span className="font-bold text-red-700">Real USDC. Every button here sends a real transaction.</span>}
    </div>
  );

  if (mode === "live" && !address)
    return (
      <main className="space-y-4 p-8 font-mono text-sm">
        {header}
        <p>Connect a wallet to use the live engine.</p>
      </main>
    );
  if (!rig || !state)
    return (
      <main className="space-y-4 p-8 font-mono text-sm">
        {header}
        <p>Loading…</p>
      </main>
    );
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

  const dangerValue = p ? danger(p.side, p.entryPrice, p.markPrice, p.liqPrice) : 0;
  const tick = p ? ticks[p.good] : undefined;

  return (
    <main className="space-y-8 p-8 font-mono text-sm">
      {header}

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
                  <td className={`space-x-1 ${mode === "live" ? "hidden" : ""}`}>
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

      <Weather feed={feed} />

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
          {engine instanceof PaperEngine && (
            <button className={btn} onClick={() => engine.reset()}>
              Reset paper coins
            </button>
          )}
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
            disabled={!!p || !!state.busy}
            onClick={act(() =>
              engine.open({ good, side, collateralUsdc: Number(coins), leverage: Math.min(LOAD_SIZES[load], maxLev[good] ?? LOAD_SIZES[load]) }),
            )}
          >
            Start harvest (open)
          </button>
          {(() => {
            const lev = Math.min(LOAD_SIZES[load], maxLev[good] ?? LOAD_SIZES[load]);
            const mark = ticks[good]?.mark;
            const notional = Number(coins) * lev;
            return (
              <span className={lev > 1 && mode === "live" ? "font-bold text-red-700" : "text-zinc-500"}>
                = {n(notional, 2)} USDC position at {lev}x{mark ? ` (${n(notional / mark, 4)} ${good})` : ""}
              </span>
            );
          })()}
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
                    ["exchange fees", `${n(p.feesPaid - (p.builderFeesPaid ?? 0), 6)} USDC`],
                    ["builder fees", `${n(p.builderFeesPaid, 6)} USDC at ${(state.builderRate * 100).toFixed(3)}%`],
                    ["stop loss", n(p.stopPrice)],
                    ["bell (take profit)", n(p.takeProfitPrice)],
                    ["danger", `${dangerValue.toFixed(4)} → ${dangerStage(dangerValue)}, ${ATTACKERS[dangerStage(dangerValue)]} ${attackerOf(p.side)}s`],
                    ["guards stand at", n(stopDanger(p.side, p.entryPrice, p.stopPrice, p.liqPrice), 4)],
                    ["distance to liquidation", `${n(distanceToLiqPct(p.side, p.markPrice, p.liqPrice), 3)}%`],
                    ["crowd", `${crowdSize(tick?.change60s ?? 0)} buyers, ${crowdMood(p.side, tick?.change60s ?? 0)}`],
                    ["cash", `step ${cashStep(p.collateralUsdc, p.unrealizedPnl)}/4, ${cashTone(p.unrealizedPnl)}`],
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
              <span className="w-24">Stop loss:</span>
              {STOP_PRESETS.map((f) => {
                const price = stopPrice(p.side, p.entryPrice, p.leverage, f);
                return (
                  <button key={f} className={btn} onClick={act(() => engine.setStopLoss(price))}>
                    lose {n(p.collateralUsdc * f, 2)} @ {n(price)}
                  </button>
                );
              })}
              <button className={btn} onClick={act(() => engine.setStopLoss(null))}>
                clear
              </button>
              <input className={`${field} w-24`} placeholder="price" value={customStop} onChange={(e) => setCustomStop(e.target.value)} />
              <button className={btn} disabled={!(Number(customStop) > 0)} onClick={act(() => engine.setStopLoss(Number(customStop)))}>
                set at price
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
              <input className={`${field} w-24`} placeholder="price" value={customBell} onChange={(e) => setCustomBell(e.target.value)} />
              <button className={btn} disabled={!(Number(customBell) > 0)} onClick={act(() => engine.setBell(Number(customBell)))}>
                set at price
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

      {mode === "live" && address && <LiveHistory address={address} />}
      {rig && <Markets feed={rig.feed} />}

      <details>
        <summary className="cursor-pointer text-zinc-500">Raw engine state</summary>
        <pre className="mt-2 text-xs">{JSON.stringify(state, null, 2)}</pre>
      </details>
    </main>
  );
}

/** Live only: the wallet address and Phoenix's own record of recent fills, to check realized numbers. */
function LiveHistory({ address }: { address: string }) {
  const [rows, setRows] = useState<string>("");
  const load = async () => {
    const base = API_URL ?? "https://perp-api.phoenix.trade";
    const [a, b] = await Promise.all([
      fetch(`${base}/v1/trader/${address}/trades-history?pdaIndex=0&limit=10`).then((r) => r.text()),
      fetch(`${base}/v1/traders/${address}/trades_v2?limit=10`).then((r) => r.text()),
    ]);
    setRows(`trades-history:\n${a}\n\ntrades_v2:\n${b}`);
  };
  return (
    <section>
      <h2 className="mb-2 font-bold">Phoenix history</h2>
      <p className="mb-2 break-all text-zinc-500">wallet {address}</p>
      <button className="rounded border px-2 py-1" onClick={() => void load()}>
        Load recent fills
      </button>
      {rows && <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all text-xs">{rows}</pre>}
    </section>
  );
}
