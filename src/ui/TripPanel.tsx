"use client";

// Trip panel (SPEC.md "Panels"): farm, produce or IOU pre-orders, coins slider, crew size,
// then a plain-numbers summary (position size, where the flood takes the farm, coins at risk). One button: Start harvest.

import { LOAD_SIZES, effectiveLeverage, liqPrice, positionSize, type LoadSize } from "@/engine/math";
import { FARM_NAME, PRODUCE } from "@/game/layout";
import { crewForLeverage, crewLabel } from "@/game/mapping";
import { gameStore, useGameStore } from "@/store/gameStore";
import { Panel, money, price } from "./common";


export function TripPanel() {
  const selectedGood = useGameStore((s) => s.selectedGood);
  const trip = useGameStore((s) => s.trip);
  const phase = useGameStore((s) => s.crew.phase);
  const tick = useGameStore((s) => (s.selectedGood ? s.prices[s.selectedGood] : undefined));
  const history = useGameStore((s) => (s.selectedGood ? s.history[s.selectedGood] : undefined));
  const maxLev = useGameStore((s) => (s.selectedGood ? s.maxLeverage[s.selectedGood] : undefined));
  const engine = useGameStore((s) => s.engine);
  const mode = useGameStore((s) => s.mode);
  const { setTrip, startHarvest, selectGood, setLoadDialog } = gameStore.getState(); // actions are stable

  const ending = useGameStore((s) => s.ending);
  if (phase !== "home" || ending) return null; // the Summary is up

  if (mode === "live" && !engine) {
    return (
      <Panel>
        <p className="text-sm text-stone-600">Live mode: connect a wallet (top right) to trade with your own USDC on Phoenix.</p>
      </Panel>
    );
  }

  if (!selectedGood) {
    return (
      <Panel>
        <p className="text-sm text-stone-600">Click a farm to start: the maize field (SOL), the cattle pen (BTC, sells meat) or the tree lot (ETH, sells logs).</p>
      </Panel>
    );
  }

  const mark = tick?.mark;
  const paper = engine?.mode === "paper";
  // Paper: coins at home and at market can both be loaded. Live: only coins at market.
  const available = Math.floor((engine ? engine.marketUsdc + (paper ? engine.walletUsdc : 0) : 0) * 100) / 100;
  const coins = Math.min(trip.coins, available);
  const leverage = effectiveLeverage(LOAD_SIZES[trip.load], maxLev ?? LOAD_SIZES[trip.load]);
  const capped = leverage < LOAD_SIZES[trip.load];
  const size = mark ? positionSize(coins, leverage, mark) : null;
  const floodAt = mark ? liqPrice(trip.side, mark, leverage) : null;
  const canSend = !!mark && coins > 0 && !engine?.position && !engine?.busy;
  const needCoins = !paper && available < 1;

  const choice = (active: boolean) =>
    `flex-1 rounded border px-2 py-1.5 text-sm ${active ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 hover:bg-stone-100"}`;

  return (
    <Panel>
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-bold capitalize">
          {FARM_NAME[selectedGood]} · {selectedGood}
        </h2>
        <button className="text-sm text-stone-500 hover:underline" onClick={() => selectGood(null)}>
          close
        </button>
      </div>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-2xl font-bold">{mark ? price(mark) : "…"}</p>
          <p className={`text-xs ${(tick?.change60s ?? 0) >= 0 ? "text-green-700" : "text-red-700"}`}>
            {tick ? `${tick.change60s >= 0 ? "+" : ""}${(tick.change60s * 100).toFixed(3)}% in the last 60 s` : ""}
          </p>
        </div>
        <Sparkline points={history ?? []} />
      </div>

      <Label>Sell</Label>
      <div className="mb-3 flex gap-2">
        <button className={choice(trip.side === "long")} onClick={() => setTrip({ side: "long" })}>
          <span className="capitalize">{PRODUCE[selectedGood]}</span>
          <br />
          <span className="text-xs opacity-75">wins if price rises</span>
        </button>
        <button className={choice(trip.side === "short")} onClick={() => setTrip({ side: "short" })}>
          IOU pre-orders
          <br />
          <span className="text-xs opacity-75">wins if price falls</span>
        </button>
      </div>

      <Label>
        Coins to load: <b className="text-stone-900">{money(coins)}</b> of {money(available)}
      </Label>
      <input
        type="range"
        className="mb-3 w-full accent-amber-600"
        min={1}
        max={Math.max(1, available)}
        step={1}
        value={coins}
        onChange={(e) => setTrip({ coins: Number(e.target.value) })}
        disabled={available < 1}
      />

      <Label>Crew size</Label>
      <div className="mb-1 flex gap-2">
        {(Object.keys(LOAD_SIZES) as LoadSize[]).map((k) => (
          <button key={k} className={choice(trip.load === k)} onClick={() => setTrip({ load: k })}>
            {crewLabel(crewForLeverage(LOAD_SIZES[k]))}
            <br />
            <span className="text-xs opacity-75">{LOAD_SIZES[k]}x</span>
          </button>
        ))}
      </div>
      {capped && <p className="mb-1 text-xs text-amber-700">This market allows at most {maxLev}x, so this crew works at {leverage}x.</p>}

      <dl className="my-3 grid grid-cols-2 gap-y-1 rounded bg-white/70 p-3 text-sm">
        <dt className="text-stone-500">Position size</dt>
        <dd className="text-right font-medium">
          {size != null ? `${size.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${selectedGood}` : "…"}
        </dd>
        <dt className="text-stone-500">Worth</dt>
        <dd className="text-right font-medium">{money(coins * leverage)}</dd>
        <dt className="text-stone-500">Flood takes the farm at</dt>
        <dd className="text-right font-medium">{floodAt != null && floodAt > 0 && !(trip.side === "long" && leverage <= 1) ? price(floodAt) : "never"}</dd>
        <dt className="text-stone-500">Coins at risk</dt>
        <dd className="text-right font-bold text-red-700">{money(coins)}</dd>
      </dl>

      {needCoins && (
        <button className="mb-2 w-full rounded border border-amber-600 py-2 font-bold text-amber-700 hover:bg-amber-100" onClick={() => setLoadDialog(true)}>
          Load coins to the market first
        </button>
      )}
      {!paper && !needCoins && <p className="mb-2 text-xs text-red-700">Live: your wallet will ask you to approve this order.</p>}
      <button
        className="sticky bottom-0 w-full rounded bg-amber-600 py-2 font-bold text-white shadow-[0_-8px_12px_-4px_rgba(255,251,235,0.95)] hover:bg-amber-500 disabled:bg-amber-300 sm:static sm:shadow-none"
        disabled={!canSend}
        onClick={() => {
          if (coins !== trip.coins) setTrip({ coins });
          void startHarvest();
        }}
      >
        Start harvest
      </button>
    </Panel>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-1 text-xs uppercase text-stone-500">{children}</p>;
}

/** Last 60 s of the mark, as a tiny line. */
function Sparkline({ points }: { points: { at: number; mark: number }[] }) {
  const W = 120;
  const H = 36;
  if (points.length < 2) return <svg width={W} height={H} />;
  const t0 = points[0].at;
  const t1 = points[points.length - 1].at || t0 + 1;
  const lo = Math.min(...points.map((p) => p.mark));
  const hi = Math.max(...points.map((p) => p.mark));
  const span = hi - lo || 1;
  const d = points
    .map((p, i) => `${i ? "L" : "M"}${(((p.at - t0) / (t1 - t0 || 1)) * W).toFixed(1)},${(H - 2 - ((p.mark - lo) / span) * (H - 4)).toFixed(1)}`)
    .join(" ");
  const up = points[points.length - 1].mark >= points[0].mark;
  return (
    <svg width={W} height={H} aria-label="Price over the last 60 seconds">
      <path d={d} fill="none" stroke={up ? "#15803d" : "#b91c1c"} strokeWidth={2} />
    </svg>
  );
}
