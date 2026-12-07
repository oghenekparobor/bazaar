"use client";

// Side sheet (bottom sheet on phones) from the Market Day design: trade, load coins, guards, farms, storefront, help, wallet.

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { Good, Position, Trap } from "@/engine/types";
import { BUILDER, MAX_BUILDER_BPS } from "@/engine/builder";
import { ADD_STEPS, PART_STEPS, grown, shrunk } from "@/engine/resize";
import { GUARD_STEPS, MARGIN_STEPS, PAPER_TAKER_FEE, feeFor, trapSaving, liquidationHit, STOP_PRESETS, bellAt, crewLeverage, crewOf, effectiveLeverage, gameMax, feeOf, stopLossFor, stopPastLiq, stopPrice, liqFromMargin, liqPrice, marginOf, rentPerHour } from "@/engine/math";
import { setSharing, sharing } from "@/analytics/product";
import { hoursOf } from "@/engine/markets";
import { FARM_ORDER, PLACES, farmIdOf } from "@/game/farms";
import { attackerOf, defenderOf, herd } from "@/game/mapping";
import { gameStore, marketOf, useGameStore, working } from "@/store/gameStore";
import { showToast, uiStore, useUi } from "@/store/uiStore";
import { useWorld } from "@/store/worldStore";
import { availableCoins, openLoad, openPicker, pickFarm, startTrade } from "./actions";
import { CLASS_NAME, PackUpAll, farmState, useFarmOf, useNow, useOnFarms } from "./farms";
import { NewsSettingsPanel } from "./News";
import { Picker, usePickerTitle } from "./Picker";
import { PriceChart, TimeframePicker } from "../Chart";
import { PRIVY_APP_ID, walletStore } from "@/store/walletStore";
import { TapButton } from "../oneTapGuard";
import { short, useDisconnect, useNarrow } from "./Chrome";
import { dark, dur, fa, fp, fu, pc, sg } from "./format";
import { islandRef } from "./islandRef";
import { useRainLine } from "./liquidity";
import { crowdLine, useWindLine } from "./weather";

const seg = (on: boolean) => ({ "aria-pressed": on });

export function SheetHost() {
  const sheet = useUi((s) => s.sheet);
  const narrow = useNarrow();
  const close = uiStore.getState().close;
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, close]);
  if (!sheet) return null;
  const style = narrow
    ? { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "80%", borderTop: "4px solid #161c2e", borderRadius: "16px 16px 0 0", boxShadow: "0 -4px 0 rgba(0,0,0,.2)", paddingBottom: "env(safe-area-inset-bottom)" }
    : { position: "absolute", top: 76, right: 12, width: 384, maxHeight: "calc(100% - 92px)", border: "4px solid #161c2e", borderRadius: 14, boxShadow: "0 8px 0 rgba(0,0,0,.25)" };
  return (
    <>
      {narrow && <div onClick={close} className="absolute inset-0 z-[4]" style={{ background: "rgba(22,28,46,.45)" }} />}
      <div className="z-[5] overflow-y-auto" style={{ ...(style as React.CSSProperties), background: "#e6d3a6" }}>
        {sheet === "trade" && <TradeSheet />}
        {sheet === "load" && <LoadSheet />}
        {sheet === "guard" && <GuardSheet />}
        {sheet === "stalls" && <StallsSheet />}
        {sheet === "shop" && <ShopSheet />}
        {sheet === "help" && <HelpSheet />}
        {sheet === "wallet" && <WalletSheet />}
        {sheet === "toll" && <TollSheet />}
        {sheet === "settings" && <SettingsSheet />}
        {sheet === "picker" && <PickerSheet />}
        {sheet === "news" && (
          <>
            <Head title="The Chief's news" sub="read only · it never touches a trade" />
            <NewsSettingsPanel />
          </>
        )}
      </div>
    </>
  );
}

function Head({ title, sub, swatch }: { title: ReactNode; sub: ReactNode; swatch?: string }) {
  return (
    <div className="sticky top-0 z-[1] flex items-center gap-3 border-b-[3px] border-[#161c2e] bg-[#fff6e3] py-3 pl-3.5 pr-3">
      {swatch && <div className="h-10 w-10 flex-none border-[3px] border-[#161c2e]" style={{ background: swatch }} />}
      <div className="min-w-0 flex-1">
        <div className="text-[22px] font-bold leading-tight">{title}</div>
        <div className="text-[13px] text-[#5b4a36]">{sub}</div>
      </div>
      <button className="md-btn h-11 w-11 text-xl font-bold" onClick={uiStore.getState().close} aria-label="Close">
        ×
      </button>
    </div>
  );
}

function Field({ name, term, children }: { name: string; term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <span className="md-label text-[12px]">{name}</span>
        <span className="text-xs text-[#5f5140]">{term}</span>
      </div>
      {children}
    </div>
  );
}

function PickerSheet() {
  return (
    <>
      <Head {...usePickerTitle()} />
      <Picker key={useUi((s) => s.pickFor)} />
    </>
  );
}

// ---------- trade ----------

function TradeSheet() {
  const good = useGameStore((s) => s.selectedGood);
  const trip = useGameStore((s) => s.trip);
  const tick = useGameStore((s) => (good ? s.prices[good] : undefined));
  const maxLev = useGameStore((s) => (good ? s.maxLeverage[good] : undefined));
  const rate = useGameStore((s) => (good ? s.rates[good] : undefined));
  const engine = useGameStore((s) => s.engine);
  const phase = useGameStore((s) => s.crew.phase);
  const oneTap = useGameStore((s) => s.oneTap);
  const draftLev = effectiveLeverage(trip.lev, maxLev ?? trip.lev);
  const rain = useRainLine(good ?? undefined, trip.side, tick ? +((Math.min(trip.coins, availableCoins()) * draftLev) / tick.mark).toPrecision(3) : 0);
  const draftLiq = tick && !(trip.side === "long" && draftLev <= 1) ? liqPrice(trip.side, tick.mark, draftLev) : null;
  const wind = useWindLine(good ?? undefined, tick?.mark, draftLiq);
  const id = useGameStore((s) => farmIdOf(s.assigned, good)), market = useGameStore((s) => (good ? marketOf(s, good) : undefined));
  const now = useNow(30_000), hours = hoursOf(now ? market : undefined, now);
  // The trap panel: the same farm, side and coins, waiting at a price instead of going now.
  const [trapOn, setTrapOn] = useState(false);
  const [away, setAway] = useState<number>(TRAP_STEPS[1]);
  if (!good || !id) return null;
  const f = PLACES[id], levels = crewLeverage(maxLev ?? 20), guardsAre = herd(defenderOf(trip.side)), foes = herd(attackerOf(trip.side)).toLowerCase();
  const { setTrip } = gameStore.getState();
  const mark = tick?.mark;
  const paper = engine?.mode === "paper";
  const avail = availableCoins();
  const coins = Math.min(trip.coins, avail);
  const lev = draftLev;
  const blocked = engine?.position ? "This farm is already working. Pack it up first." : engine?.trap ? "A trap is set on this farm. Pick it up to trade now." : phase !== "home" ? "The crew is still on its way. One moment." : null;
  const liq = draftLiq;
  const stopAt = mark && trip.stop != null ? stopPrice(trip.side, mark, lev, trip.stop) : null;
  const tpAt = mark && trip.tp != null ? bellAt(trip.side, mark, trip.tp) : null;
  const pastLiq = stopAt != null && liq != null && stopPastLiq(trip.side, stopAt, liq);
  const can = !!engine && !!mark && !blocked && coins > 0 && !engine.busy;
  const needCoins = !!engine && !paper && avail < 0.01;
  const guards = (trip.stop != null ? 1 : 0) + (trip.tp != null ? 1 : 0);
  const notional = coins * lev;
  const exchangeToll = rate ? feeOf(notional, rate.fee) : null, bazaarToll = notional * (engine?.builderRate ?? 0);
  const rph = rate ? rentPerHour(trip.side, notional, rate.funding, rate.intervalSec) : null;

  return (
    <>
      <Head swatch={f.colour} title={<>{good} <span className="text-sm font-medium text-[#5b4a36]">{f.name}</span></>} sub={<>{market?.name ?? good} · {mark ? fp(mark) : "…"} <span style={{ color: dark(tick?.change60s ?? 0) }}>{tick ? pc(tick.change60s) : ""}</span></>} />
      <div className="flex flex-col gap-3.5 px-3.5 pb-4 pt-3">
        <div className="border-[3px] border-[#161c2e] bg-[#fff6e3] p-1.5">
          <PriceChart good={good} compact />
          <div className="mt-1.5 flex flex-col gap-1.5">
            <TimeframePicker compact />
            <button className="md-btn min-h-10 text-sm font-semibold" onClick={() => gameStore.getState().setWatchtower(true, good)}>
              Enlarge chart
            </button>
          </div>
        </div>
        {mark && <CopyNotes good={good} mark={mark} lev={lev} liq={liq} />}
        {engine?.trap && <TrapCard trap={engine.trap} mark={mark} />}
        {blocked && <div className="bg-[#161c2e] px-3 py-2.5 text-sm text-[#fff6e3]">{blocked}</div>}
        {!hours.open && (
          <div className="border-[3px] border-[#161c2e] bg-[#f2c14e] px-2.5 py-2 text-[13px] leading-snug">
            This market is closed{hours.next ? ` and reopens in ${dur(hours.next - now)}` : ""}. You can still trade, but the price is held near its last outside price until then, and it can jump when the market reopens.
          </div>
        )}
        <button className="md-btn flex min-h-11 items-center justify-between px-3 text-left text-sm font-semibold" onClick={() => openPicker(id)}>
          <span>
            Trading {good} {market && <span className="font-medium text-[#5b4a36]">{market.name === good ? CLASS_NAME[market.assetClass] : market.name}</span>}
          </span>
          <span className="underline">Change</span>
        </button>
        <Field name="Crates" term="position side">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ["long", "Fill crates", "long · wins if price rises"],
                ["short", "Empty crates", "short · wins if price falls"],
              ] as const
            ).map(([side, a, b]) => (
              <button key={side} {...seg(trip.side === side)} onClick={() => setTrip({ side })} className="md-seg flex min-h-14 flex-col items-start justify-center px-2.5 py-1 text-left leading-tight">
                <span className="text-base font-bold">{a}</span>
                <span className="text-[12px] opacity-80">{b}</span>
              </button>
            ))}
          </div>
          {rate && rph != null && <span className="text-xs text-[#5f5140]">{crowdLine(trip.side, rate.funding, rate.intervalSec, rph)}</span>}
        </Field>
        <Field name="Load" term="margin">
          <div className="flex items-baseline justify-between">
            <span className="text-[26px] font-bold">
              {fu(coins)} <span className="text-[13px] font-medium">USDC</span>
            </span>
            <span className="text-xs text-[#5f5140]">of {fu(avail)} {paper ? "available" : "at market"}</span>
          </div>
          <input type="range" className="md-range" min={0} max={avail} step={0.01} value={coins} disabled={avail <= 0} onChange={(e) => setTrip({ coins: +e.target.value })} />
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                [0.25, "25%"],
                [0.5, "50%"],
                [1, "Max"],
              ] as const
            ).map(([k, l]) => (
              <button key={l} className="md-btn min-h-10 text-sm font-semibold" onClick={() => setTrip({ coins: Math.floor(avail * k * 100) / 100 })}>
                {l}
              </button>
            ))}
          </div>
          {needCoins && (
            <button className="md-btn min-h-11 text-sm font-semibold" onClick={() => openLoad("in")}>
              No coins at market · Load coins
            </button>
          )}
        </Field>
        <Field name="Crew" term={`leverage · up to ${levels[2]}x on ${good}`}>
          <div className="grid grid-cols-3 gap-1.5">
            {levels.map((v, i) => {
              const n = i + 1;
              return (
                <button key={v} {...seg(trip.lev === v)} disabled={i > 0 && v === levels[i - 1]} onClick={() => setTrip({ lev: v })} className="md-seg flex min-h-[52px] flex-col items-center justify-center leading-tight">
                  <span className="text-[15px] font-bold">
                    {n} worker{n > 1 ? "s" : ""}
                  </span>
                  <span className="text-[12px] opacity-80">({v}x)</span>
                </button>
              );
            })}
          </div>
          <span className="text-xs text-[#5f5140]">A bigger crew means more leverage: the farm burns down sooner. Crew sizes follow the market on this sign, so 3 workers is not the same risk on every farm.</span>
        </Field>
        <Field name={`Station ${guardsAre.toLowerCase()}`} term="stop-loss">
          <Steps steps={STOP_PRESETS} value={trip.stop} sign="" onPick={(stop) => setTrip({ stop })} />
          <span className="text-xs text-[#5f5140]">{trip.stop == null ? `No ${guardsAre.toLowerCase()} on guard.` : `Lose at most ${Math.round(trip.stop * 100)}% of the coins you load.`}</span>
        </Field>
        <Field name="Shield" term="take-profit">
          <Steps steps={GUARD_STEPS} value={trip.tp} sign="+" onPick={(tp) => setTrip({ tp })} />
        </Field>
        <div className="flex flex-col gap-1 border-[3px] border-dashed border-[#161c2e] px-2.5 py-2 text-sm">
          <Row a="Shop size" b="position size" c={`${fu(coins * lev)} USDC`} />
          <Row a="Farm burns down at" b="liquidation" c={liq != null ? fp(liq) : "never at ×1 long"} />
          <Row a={`Station ${guardsAre.toLowerCase()}`} b="stop" c={stopAt != null ? fp(stopAt) : `no ${guardsAre.toLowerCase()} on guard`} />
          <Row a="Shield at" b="target" c={tpAt != null ? fp(tpAt) : "off"} />
          <Row a="Toll to enter" b={exchangeToll != null ? `exchange ${fa(exchangeToll)}, Bazaar ${fa(bazaarToll)}` : "trading fees"} c={exchangeToll != null ? `about ${fa(exchangeToll + bazaarToll)}` : "…"} />
          {!trapOn && !engine?.trap && (
            <button className="self-end text-[13px] font-semibold text-[#9a3326] underline" onClick={() => setTrapOn(true)}>
              Pay less with a trap
            </button>
          )}
          <Row a={rph != null && rph < 0 ? "Rebate" : "Rent"} b="funding" c={rph != null ? `about ${fa(rph)} per hour` : "…"} />
          <span className="border-t-2 border-[#c9b48a] pt-1 text-[13px] leading-snug">{rain}</span>
          <span className="text-[13px] leading-snug">{wind}</span>
        </div>
        {pastLiq && <div className="border-[3px] border-[#161c2e] bg-[#f2c14e] px-2.5 py-2 text-[13px]">This line sits past the burn-down price, so the {foes} would win first. Pick a tighter line or a smaller crew.</div>}
        {!paper && engine && (
          <p className="text-xs text-[#a8322a]">
            {oneTap ? "Live, one-tap: this places a real order at once, with no wallet popup." : <>Live: your wallet asks you to approve the order{guards ? ", then once more for the " + (guards === 2 ? "stop-loss and shield" : trip.stop != null ? "stop-loss" : "shield") : ""}.</>}
          </p>
        )}
        {trapOn && mark && rate && (
          <TrapPanel
            side={trip.side}
            mark={mark}
            notional={notional}
            rates={{ takerFeeRate: rate.fee, makerFeeRate: rate.makerFee }}
            away={away}
            onAway={setAway}
            paper={paper}
            can={can}
            coins={coins}
            onClose={() => setTrapOn(false)}
            onSet={async (price) => {
              if (coins !== trip.coins) setTrip({ coins });
              if (await gameStore.getState().setTrap(price)) setTrapOn(false);
            }}
          />
        )}
        <TapButton
          risk={coins}
          onAct={() => {
            if (coins !== trip.coins) setTrip({ coins });
            return startTrade();
          }}
          disabled={!can}
          className="flex min-h-[58px] flex-col items-center justify-center leading-tight text-[#fff6e3] disabled:cursor-not-allowed"
          style={{ background: can ? "#e8730c" : "#b5a587", border: "3px solid #161c2e", boxShadow: "4px 4px 0 #161c2e" }}
        >
          <span className="text-xl font-bold">Start harvest · {fu(coins)}</span>
          <span className="text-[12px] opacity-90">
            open position · {crewOf(lev, maxLev)} worker{crewOf(lev, maxLev) > 1 ? "s" : ""} · ×{lev}
          </span>
        </TapButton>
      </div>
    </>
  );
}

/** How far from the price a trap waits, in the direction that is cheaper to buy (long) or dearer to sell (short). */
const TRAP_STEPS = [0.0025, 0.005, 0.01, 0.02] as const;
const trapPriceAt = (side: "long" | "short", mark: number, away: number) => +(side === "long" ? mark * (1 - away) : mark * (1 + away)).toPrecision(6);

/** Set a trap instead of going now (expansion spec "Traps", SPEC-UPDATE-4.md Part B). */
function TrapPanel({
  side, mark, notional, rates, away, onAway, paper, can, coins, onClose, onSet,
}: {
  side: "long" | "short"; mark: number; notional: number; rates: { takerFeeRate: number; makerFeeRate: number }; away: number; onAway: (a: number) => void;
  paper: boolean; can: boolean; coins: number; onClose: () => void; onSet: (price: number) => Promise<void>;
}) {
  const price = trapPriceAt(side, mark, away);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-2 border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-2.5 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="text-[16px] font-bold">Set a trap</span>
        <button className="text-[13px] underline" onClick={onClose}>
          Go now instead
        </button>
      </div>
      <span className="text-[13px] leading-snug">
        The crew waits at {fp(price)} and starts the harvest only if the price {side === "long" ? "falls" : "rises"} to it. Its coins are kept aside until then.
      </span>
      <div className="grid grid-cols-4 gap-1.5">
        {TRAP_STEPS.map((a) => (
          <button key={a} aria-pressed={away === a} className={`${away === a ? "md-btn-gold" : "md-btn"} min-h-10 text-[13px] font-bold`} onClick={() => onAway(a)}>
            {side === "long" ? "−" : "+"}
            {(a * 100).toFixed(a < 0.01 ? 2 : 0)}%
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1 border-t-2 border-[#c9b48a] pt-1.5">
        <Row a="Toll if this trap fills" b="maker" c={`about ${fa(feeFor(notional, "maker", rates))}`} />
        <Row a="Toll if you sent the crew now" b="taker" c={`about ${fa(feeFor(notional, "taker", rates))}`} />
        <Row a="A trap saves" b="if price reaches it" c={`about ${fa(trapSaving(notional, rates))}`} />
        <span className="text-[13px] font-semibold leading-snug">A trap may never fill. Saving the toll is not a reason to miss a trade.</span>
        <span className="text-xs text-[#5f5140]">The Bazaar fee is the same either way. A trap fills at its own price: no bandits.</span>
      </div>
      {paper ? (
        <button
          disabled={!can || busy}
          className="md-btn-gold min-h-12 text-base font-bold disabled:opacity-60"
          onClick={async () => {
            setBusy(true);
            await onSet(price).finally(() => setBusy(false));
          }}
        >
          Set the trap · {fu(coins)} at {fp(price)}
        </button>
      ) : (
        <span className="bg-[#161c2e] px-2.5 py-2 text-[13px] text-[#fff6e3]">Traps are in Paper for now. In Live, send the crew now.</span>
      )}
    </div>
  );
}

/** A trap waiting on this farm: where, how far, and Pick up. */
function TrapCard({ trap, mark }: { trap: Trap; mark?: number }) {
  const gap = mark ? Math.abs(mark - trap.price) / mark : null;
  return (
    <div className="flex flex-col gap-1.5 border-[3px] border-[#161c2e] bg-[#ffe08a] px-2.5 py-2 text-sm">
      <span className="text-[16px] font-bold">
        Trap set · {trap.good} {trap.side} at {fp(trap.price)}
      </span>
      <span className="text-[13px] leading-snug">
        {fu(trap.collateralUsdc)} coins reserved · ×{trap.leverage}
        {gap != null && ` · the price is ${(gap * 100).toFixed(2)}% away`}. It springs only if the price comes to it, and may never fill.
      </span>
      <button className="md-btn min-h-10 text-sm font-bold" onClick={() => void gameStore.getState().pickUpTrap()}>
        Pick up the trap
      </button>
    </div>
  );
}

/** Copied from the World: their lines next to yours. Only the market and the side are copied. */
function CopyNotes({ good, mark, lev, liq }: { good: Good; mark: number; lev: number; liq: number | null }) {
  const d = useWorld((s) => s.draft);
  const side = useGameStore((s) => s.trip.side);
  if (!d || d.good !== good || d.side !== side) return null;
  // Their guard lines, as this trade's share of coins and price move. Only when still on the right side of the price.
  const way = side === "long" ? 1 : -1, stopMove = d.stopPrice == null ? 0 : way * (1 - d.stopPrice / mark), tpMove = d.takeProfitPrice == null ? 0 : way * (d.takeProfitPrice / mark - 1);
  const stop = stopMove > 0 && stopMove * lev < 1 ? stopMove * lev : null, tp = tpMove > 0 ? tpMove : null;
  return (
    <div className="flex flex-col gap-1.5 border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-2 text-[13px] leading-snug">
      <span className="text-sm font-bold">Copying {short(d.authority)}</span>
      <span>They entered at {fp(d.entryPrice)}. You would enter near {fp(mark)}.</span>
      <span>
        Their burn-down price: {d.liqPrice ? fp(d.liqPrice) : "none"}. Yours with this crew: {liq ? fp(liq) : "none"}.
      </span>
      {(stop != null || tp != null) && (
        <button className="md-btn min-h-10 text-sm font-semibold" onClick={() => gameStore.getState().setTrip({ ...(stop != null && { stop }), ...(tp != null && { tp }) })}>
          Match their lines · {[stop != null && `stop ${fp(d.stopPrice!)}`, tp != null && `target ${fp(d.takeProfitPrice!)}`].filter(Boolean).join(", ")}
        </button>
      )}
      <span className="bg-[#161c2e] px-2 py-1.5 text-[#fff6e3]">Copying a trade does not copy its result. Your entry, crew, and timing are different.</span>
    </div>
  );
}

function Steps({ steps, value, sign, onPick }: { steps: readonly number[]; value: number | null; sign: string; onPick: (v: number | null) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {[null, ...steps].map((v) => (
        <button key={String(v)} {...seg(value === v)} onClick={() => onPick(v)} className="md-seg min-h-10 text-sm font-semibold">
          {v == null ? "Off" : `${sign}${Math.round(v * 100)}%`}
        </button>
      ))}
    </div>
  );
}

function Row({ a, b, c }: { a: string; b: string; c: string }) {
  return (
    <div className="flex justify-between">
      <span>
        {a} <span className="text-xs text-[#5f5140]">{b}</span>
      </span>
      <span className="font-semibold">{c}</span>
    </div>
  );
}

// ---------- load coins ----------

function LoadSheet() {
  const dir = useUi((s) => s.loadDir);
  const engine = useGameStore((s) => s.engine);
  const needsSetup = useGameStore((s) => s.needsSetup);
  const connected = useGameStore((s) => !!s.walletAddress);
  const oneTap = useGameStore((s) => s.oneTap);
  const anyWorking = useGameStore((s) => working(s).length > 0);
  const [amt, setAmt] = useState<number | null>(null);
  if (!engine) {
    return (
      <>
        <Head title="Load coins" sub="deposit or withdraw USDC" />
        <p className="p-4 text-sm">{connected ? "Opening Live trading…" : "Connect a wallet first: Live moves real USDC between your wallet and Phoenix."}</p>
      </>
    );
  }
  const live = engine.mode === "live";
  const avail = Math.floor((dir === "in" ? engine.walletUsdc : engine.marketUsdc) * 100) / 100;
  const a = Math.min(amt ?? Math.floor(avail * 50) / 100, avail);
  const busy = !!engine.busy;
  const run = async () => {
    const s = gameStore.getState();
    const ok = await (dir === "in" ? s.loadCoins(a) : s.takeCoinsHome(a));
    if (ok) {
      uiStore.getState().close();
      showToast(dir === "in" ? "Coins loaded" : "Coins sent home", `${fu(a)} USDC ${dir === "in" ? "deposited to the market" : "withdrawn to your wallet"}`, "#f2c14e");
    }
  };
  const move = "md-btn-gold flex min-h-[58px] flex-col items-center justify-center leading-tight";
  const tile = (name: string, v: number, sub: string) => (
    <div className="md-panel p-2">
      <div className="md-label text-[11px] text-[#5b4a36]">{name}</div>
      <div className="text-lg font-bold">{fu(v)}</div>
      <div className="text-[12px] text-[#5f5140]">{sub}</div>
    </div>
  );
  return (
    <>
      <Head title="Load coins" sub="deposit or withdraw USDC" />
      <div className="flex flex-col gap-3.5 px-3.5 pb-4 pt-3">
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ["in", "Home → Market", "deposit"],
              ["out", "Market → Home", "withdraw"],
            ] as const
          ).map(([d, l, s]) => (
            <button key={d} {...seg(dir === d)} disabled={busy} onClick={() => (setAmt(null), uiStore.setState({ loadDir: d }))} className="md-seg flex min-h-14 flex-col items-start justify-center px-2.5 py-1 text-left leading-tight">
              <span className="text-base font-bold">{l}</span>
              <span className="text-[12px] opacity-80">{s}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {tile("Home", engine.walletUsdc, live ? "your wallet" : "pretend wallet")}
          {tile("Market", engine.marketUsdc, live ? "Phoenix · trading balance" : "trading balance")}
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[28px] font-bold">
            {fu(a)} <span className="text-[13px] font-medium">USDC</span>
          </span>
          <span className="text-xs text-[#5f5140]">
            {fu(avail)} available at {dir === "in" ? "home" : "market"}
          </span>
        </div>
        <input type="range" className="md-range" min={0} max={avail} step={0.01} value={a} disabled={busy || avail <= 0} onChange={(e) => setAmt(+e.target.value)} />
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              [0.25, "25%"],
              [0.5, "50%"],
              [1, "All"],
            ] as const
          ).map(([k, l]) => (
            <button key={l} disabled={busy} className="md-btn min-h-10 text-sm font-semibold" onClick={() => setAmt(Math.floor(avail * k * 100) / 100)}>
              {l}
            </button>
          ))}
        </div>
        {live && needsSetup && dir === "in" && (
          <p className="text-[13px]">First time only: your wallet also opens your own Phoenix trading account, {oneTap ? "which costs" : "so this load asks for two approvals and"} a small SOL fee.</p>
        )}
        {live && !(needsSetup && dir === "in") && <p className="text-[13px]">Each move {oneTap ? "costs" : "is one approval in your wallet and"} a tiny SOL network fee.</p>}
        {busy && <p className="text-sm font-semibold text-[#a8322a]">{engine.busy}…</p>}
        {dir === "in" ? (
          <TapButton risk={null} className={move} disabled={busy || !(a > 0)} onAct={run}>
            <span className="text-xl font-bold">Move {fu(a)} USDC</span>
            <span className="text-[12px]">home → market · deposit</span>
          </TapButton>
        ) : (
          <button className={move} disabled={busy || !(a > 0)} onClick={() => void run()}>
            <span className="text-xl font-bold">Move {fu(a)} USDC</span>
            <span className="text-[12px]">market → home · withdraw</span>
          </button>
        )}
        {!live && !anyWorking && (
          <button className="text-sm underline" onClick={() => gameStore.getState().resetPaper()}>
            Reset paper coins to 1,000
          </button>
        )}
      </div>
    </>
  );
}

// ---------- guards ----------

function GuardSheet() {
  const kind = useUi((s) => s.guard);
  const p = useGameStore((s) => s.engine?.position);
  const busy = useGameStore((s) => !!s.engine?.busy);
  const engine = useGameStore((s) => s.engine);
  const oneTap = useGameStore((s) => s.oneTap);
  const f = useFarmOf(p?.good ?? "");
  if (!p || !engine) return null;
  const stop = kind === "stop", who = herd(defenderOf(p.side)), foes = herd(attackerOf(p.side)).toLowerCase();
  const tabs = (
    <div className="grid grid-cols-4 gap-1.5">
      {(
        [
          ["stop", who, "stop-loss"],
          ["tp", "Shield", "take-profit"],
          ["fence", "Fence", "add margin"],
          ["crew", "Crew", "size"],
        ] as const
      ).map(([k, l, s]) => (
        <button key={k} {...seg(kind === k)} onClick={() => uiStore.setState({ guard: k })} className="md-seg flex min-h-[52px] flex-col items-center justify-center leading-tight">
          <span className="text-[16px] font-bold">{l}</span>
          <span className="text-[12px] opacity-80">{s}</span>
        </button>
      ))}
    </div>
  );
  if (kind === "crew") return <CrewTab p={p} tabs={tabs} />;
  if (kind === "fence") {
    const live = engine.mode === "live";
    const avail = engine.marketUsdc + engine.walletUsdc;
    const margin = marginOf(p.collateralUsdc, p.addedMarginUsdc, p.feesPaid, p.fundingPaid);
    const l0 = liqFromMargin(p.side, p.entryPrice, p.size, margin);
    return (
      <>
        <Head title="Guards" sub={`${f.produce} · ${p.good} · burn-down at ${l0 ? fp(l0) : "none"}`} />
        <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
          {tabs}
          <div className="text-sm leading-snug">
            Workers carry timber from home and raise a fence around the farm. The burn-down price moves away and the {foes} fall back. Entry, size, {who.toLowerCase()} and shield stay the same. Presets are 25, 50 or 100% of the {fu(p.collateralUsdc)} USDC first loaded.
          </div>
          {MARGIN_STEPS.map((k) => {
            const a = Math.round(p.collateralUsdc * k * 100) / 100, ok = a > 0 && a <= avail + 1e-9 && !busy;
            const l1 = liqFromMargin(p.side, p.entryPrice, p.size, margin + a);
            return (
              <TapButton key={k} {...seg(false)} risk={null} disabled={!ok} onAct={() => gameStore.getState().addMargin(k)} className="md-seg flex min-h-[52px] flex-wrap items-center justify-between gap-x-2.5 px-3 py-1.5 text-left">
                <span className="flex flex-col leading-tight">
                  <span className="text-[17px] font-bold">Add {Math.round(k * 100)}%</span>
                  <span className="text-xs opacity-85">{a > avail + 1e-9 ? "not enough coins" : l1 ? `burn-down moves to ${fp(l1)}` : "no burn-down price"}</span>
                </span>
                <span className="text-sm font-semibold">−{fu(a)} coins</span>
              </TapButton>
            );
          })}
          {live && <p className="text-xs text-[#a8322a]">Fences are paid from coins at market first, then from home{oneTap ? "" : " (1 approval)"}. They protect this farm only.</p>}
          {busy && <p className="text-sm font-semibold text-[#a8322a]">{engine.busy}…</p>}
          <button className="md-btn min-h-[52px] text-lg font-bold" onClick={uiStore.getState().close}>
            Done
          </button>
        </div>
      </>
    );
  }
  const cur = stop ? p.stopPrice : p.takeProfitPrice;
  const opts = [null, ...(stop ? STOP_PRESETS : GUARD_STEPS)].map((x) => {
    const price = x == null ? null : stop ? stopLossFor(p, x) : bellAt(p.side, p.entryPrice, x);
    const est = price == null ? null : p.size * (price - p.entryPrice) * (p.side === "long" ? 1 : -1);
    const on = (cur == null && price == null) || (cur != null && price != null && Math.abs(cur - price) / price < 1e-6);
    const wrongSide = price != null && (stop === (p.side === "long") ? price >= p.markPrice : price <= p.markPrice);
    return { x, price, est, on, wrongSide };
  });
  const warn = stop && p.stopPrice != null && stopPastLiq(p.side, p.stopPrice, p.liqPrice);
  const apply = (x: number | null) => void (stop ? gameStore.getState().setStopLoss(x) : gameStore.getState().setBell(x));
  return (
    <>
      <Head title="Guards" sub={`${f.produce} · ${p.good} · entry ${fp(p.entryPrice)}`} />
      <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
        {tabs}
        <div className="text-sm leading-snug">
          {stop
            ? `Three ${who.toLowerCase()} leave the station and stand on the path of the ${foes}. If the price moves against you to this level, they drive the ${foes} back, the fires go out and the farm packs up (stop-loss).`
            : "A shield hovers over the storefront and fills as the price nears your target. When it is full the farm packs up automatically and keeps the profit (take-profit)."}
        </div>
        {opts.map((o) => (
          <button
            key={String(o.x)}
            {...seg(o.on)}
            disabled={busy || o.wrongSide}
            onClick={() => apply(o.x)}
            className="md-seg flex min-h-[52px] items-center justify-between gap-2.5 px-3 py-1.5 text-left"
          >
            <span className="flex flex-col leading-tight">
              <span className="text-[17px] font-bold">{o.x == null ? "Off" : stop ? `Lose at most ${Math.round(o.x * 100)}%` : `+${Math.round(o.x * 100)}% from entry`}</span>
              <span className="text-xs opacity-85">{o.price == null ? "never packs up on its own" : o.wrongSide ? `at ${fp(o.price)} · price already past it` : `at ${fp(o.price)}`}</span>
            </span>
            <span className="text-sm font-semibold">{o.est == null ? "" : `${sg(o.est)} USDC`}</span>
          </button>
        ))}
        {warn && <div className="border-[3px] border-[#161c2e] bg-[#f2c14e] px-2.5 py-2 text-[13px]">This line sits past the burn-down price, so the {foes} would win first. Pick a tighter line.</div>}
        {busy && <p className="text-sm font-semibold text-[#a8322a]">{engine.busy}…</p>}
        <button className="md-btn min-h-[52px] text-lg font-bold" onClick={uiStore.getState().close}>
          Done
        </button>
      </div>
    </>
  );
}

// ---------- farms list ----------

/** Extra crew (increase the position) and part home (close a share). */
function CrewTab({ p, tabs }: { p: Position; tabs: ReactNode }) {
  const engine = useGameStore((s) => s.engine)!;
  const oneTap = useGameStore((s) => s.oneTap);
  const locked = useGameStore((s) => s.crew.phase !== "at-farm" || !!s.engine?.busy);
  const max = useGameStore((s) => s.maxLeverage[p.good] ?? 0);
  const fee = useGameStore((s) => s.rates[p.good]?.fee ?? PAPER_TAKER_FEE);
  const f = useFarmOf(p.good), who = herd(defenderOf(p.side)).toLowerCase();
  const row = "md-seg flex min-h-[56px] items-center justify-between gap-2.5 px-3 py-1.5 text-left";
  const toll = (size: number) => feeOf(size * p.markPrice, fee + engine.builderRate);
  return (
    <>
      <Head title="Crew" sub={`${f.produce} · ${p.good} · ${+p.size.toPrecision(5)} ${p.good} at ×${p.leverage}`} />
      <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
        {tabs}
        <Field name="Send extra crew" term="increase position">
          <p className="text-[13px] leading-snug">More size, no extra coins: leverage rises and burn-down ({p.liqPrice > 0 ? fp(p.liqPrice) : "none now"}) comes closer.</p>
          {ADD_STEPS.map((k) => {
            const n = grown(p, p.size * k, p.markPrice, toll(p.size * k)), over = max > 0 && n.leverage > gameMax(max);
            const past = p.stopPrice != null && stopPastLiq(p.side, p.stopPrice, n.liqPrice), dead = liquidationHit(p.side, p.markPrice, n.liqPrice);
            return (
              <TapButton key={k} {...seg(false)} risk={p.collateralUsdc * k} disabled={locked || over || dead} onAct={() => gameStore.getState().addCrew(k)} className={`${row} flex-wrap`}>
                <span className="flex flex-col leading-tight">
                  <span className="text-[17px] font-bold">Add {Math.round(k * 100)}%</span>
                  <span className="text-xs opacity-85">
                    {over ? `over this market's ×${gameMax(max)} limit` : dead ? "would burn down at once" : `burn-down ${n.liqPrice ? fp(n.liqPrice) : "none"} · entry ${fp(n.entryPrice)}`}
                  </span>
                  {past && !over && !dead && <span className="text-xs font-semibold text-[#a8322a]">burns down before your {who} act</span>}
                </span>
                <span className="text-sm font-semibold">×{n.leverage}</span>
              </TapButton>
            );
          })}
        </Field>
        <Field name="Send part home" term="close a share">
          <p className="text-[13px] leading-snug">That share is closed at market and banked, minus the toll. The rest keeps working.</p>
          {PART_STEPS.map((k) => {
            const { part } = shrunk(p, k, p.markPrice, toll(p.size * k), 0), net = part.backUsdc - part.stakeUsdc;
            return (
              <button key={k} {...seg(false)} disabled={locked} onClick={() => void gameStore.getState().sendPartHome(k)} className={row}>
                <span className="flex flex-col leading-tight">
                  <span className="text-[17px] font-bold">Send {Math.round(k * 100)}% home</span>
                  <span className="text-xs opacity-85">about {fu(part.backUsdc)} coins back</span>
                </span>
                <span className="text-sm font-semibold">{sg(net)}</span>
              </button>
            );
          })}
        </Field>
        {engine.mode === "live" && <p className="text-xs text-[#a8322a]">Real orders{oneTap ? "" : ", 1 wallet approval each"}. Burn-down prices here are estimates.</p>}
        {engine.busy && <p className="text-sm font-semibold text-[#a8322a]">{engine.busy}…</p>}
        {engine.error && <p className="text-sm font-semibold text-[#a8322a]">{engine.error}</p>}
        <button className="md-btn min-h-[52px] text-lg font-bold" onClick={uiStore.getState().close}>
          Done
        </button>
      </div>
    </>
  );
}

function StallsSheet() {
  const s = useGameStore((x) => x), now = useNow(5000);
  return (
    <>
      <Head title="Farms" sub="each farm trades one market, with its own coins" />
      <div className="flex flex-col gap-2 px-3.5 pb-4 pt-3">
        {FARM_ORDER.map((id) => {
          const f = PLACES[id], v = farmState(s, id, now), t = s.prices[v.good];
          return (
            <div key={id} className="flex gap-2">
              <button className="md-btn flex min-h-[60px] flex-1 items-center gap-3 px-3 py-1.5 text-left" onClick={() => pickFarm(id)}>
                <span className="h-7 w-7 flex-none border-[3px] border-[#161c2e]" style={{ background: f.colour }} />
                <span className="flex flex-1 flex-col leading-tight">
                  <span className="text-lg font-bold">
                    {v.good} <span className="text-[13px] font-medium">{f.name}</span>
                  </span>
                  <span className="text-xs text-[#5b4a36]">{v.text}</span>
                </span>
                <span className="text-[17px] font-semibold">{t ? fp(t.mark) : "…"}</span>
              </button>
              <button className="md-btn px-2.5 text-sm font-semibold" aria-label={`Change the ${f.name.toLowerCase()}'s market`} onClick={() => openPicker(id)}>
                Change
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------- storefront ----------

function ShopSheet() {
  const s = useGameStore((x) => x), { coins, net, n } = useOnFarms();
  return (
    <>
      <Head swatch="#e8730c" title="Storefront" sub="every farm sells here" />
      <div className="flex flex-col gap-2.5 px-3.5 pb-4 pt-3">
        <div className="flex flex-wrap items-end justify-between gap-2.5 bg-[#161c2e] p-3 text-[#fff6e3]">
          <div className="flex flex-col">
            <span className="md-label text-[11px] text-[#b8c4d6]">Total takings</span>
            <span className="text-[28px] font-bold leading-tight" style={{ color: net >= 0 ? "#6fe08a" : "#ff7b6b" }}>
              {sg(net)} USDC
            </span>
            <span className="text-[12px] text-[#a3afc4]">net after costs · {coins ? pc(net / coins) : "—"}</span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-base font-bold">{fu(coins)} USDC</span>
            <span className="text-[12px] text-[#a3afc4]">coins at risk · margin</span>
          </div>
        </div>
        {!n && <div className="text-sm leading-snug">No farm is supplying the store yet. Start a harvest at any farm and its goods are carried here and sold.</div>}
        {working(s).map((id) => {
          const p = s.farms[id].engine!.position!, f = PLACES[id];
          return (
            <div key={id} className="md-panel flex items-center gap-2.5 py-2 pl-2.5 pr-2">
              <span className="h-6 w-6 flex-none border-[3px] border-[#161c2e]" style={{ background: f.colour }} />
              <div className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="text-base font-bold">
                  {f.name} · {p.good}
                </span>
                <span className="text-xs text-[#5b4a36]">
                  {p.side === "long" ? "Full crates" : "Empty crates"} ({p.side}) ×{p.leverage}
                </span>
                <span className="text-[15px] font-bold" style={{ color: dark(p.netPnl) }}>
                  {sg(p.netPnl)} USDC <span className="text-[12px] font-medium">{pc(p.netPnl / (p.collateralUsdc + p.addedMarginUsdc))}</span>
                </span>
              </div>
              <button className="md-btn min-h-11 px-2.5 text-sm font-semibold" onClick={() => pickFarm(id)}>
                View
              </button>
              <button className="md-btn-red min-h-11 px-2.5 text-sm font-bold" disabled={s.farms[id].crew.phase !== "at-farm" || !!s.farms[id].engine?.busy} onClick={() => void s.packUp(id)}>
                Pack up
              </button>
            </div>
          );
        })}
        {n > 0 && <p className="text-[13px] leading-snug">Each farm has its own coins. If one burns down, the others and your coins at market are not touched.</p>}
        <PackUpAll className="flex min-h-[52px] flex-col items-center justify-center leading-tight" />
        {n < 3 && (
          <button className="md-btn flex min-h-[52px] flex-col items-center justify-center leading-tight" onClick={() => uiStore.getState().open("stalls")}>
            <span className="text-base font-bold">Open a farm</span>
            <span className="text-[12px]">new trade</span>
          </button>
        )}
      </div>
    </>
  );
}

// ---------- help ----------

const GLOSS: [string, string, string][] = [
  ["Coins at home", "Wallet balance", "USDC in your connected wallet (pretend coins in Paper). Not trading."],
  ["Coins at market", "Trading balance", "USDC deposited to Phoenix, ready for trades."],
  ["Load coins", "Deposit / withdraw", "Move USDC between home and the market chest."],
  ["Farm", "Market", "Three farms, each trading one market with its own coins. All three can work at once. If one burns down, only its coins are lost."],
  ["Change the sign", "Choose the market", "Any idle farm can trade any Phoenix market: crypto, stocks, ETFs, commodities or FX. Tap Change on its sign. It is free."],
  ["The Chief's news", "News", "A messenger brings short reports: results you missed, market hours, company reports and kingdom dates. Read only. It never opens or closes a trade."],
  ["Closed", "Market hours", "Stocks, ETFs, commodities and FX keep hours. When a market is shut the farm shows a lantern, and its price is held within a set range until it reopens. Crypto never closes."],
  ["Fill crates", "Long", "You profit when the price goes up."],
  ["Empty crates", "Short", "You profit when the price goes down."],
  ["Set a trap", "Limit order", "Instead of sending the crew now, the crew waits at a price a little better than now and starts only if the price reaches it. Its coins are kept aside until it fills or you pick it up. A trap may never fill. Paper only for now."],
  ["Load", "Margin", "Coins you put into one trade."],
  ["Crew size", "Leverage", "Multiplies your load. ×5 means five times the gains and the losses. Each market has its own limit, never above ×20 here."],
  ["Takings", "Profit / loss", "What you would get back over your load if you packed up now, after tolls and rent."],
  ["Station bulls", "Stop-loss", "Bulls leave the station beside the farm and stand on the path of the bears. If the price reaches your stop, they drive the bears back and the farm packs up. With no stop set, the sign reads No bulls on guard."],
  ["Shield", "Take-profit", "Hovers over the storefront and fills as the price nears your target. When it is full the farm packs up and keeps the profit."],
  ["Toll troll", "Trading fee", "Charged on every order: opening, closing, or changing your crew. Part goes to Phoenix and part to Bazaar. The troll at the gate takes the coins and lifts the gate. Tap him to see the rates."],
  ["Trap toll", "Maker fee", "When a trap fills, your order waited on the book, so the troll takes a smaller toll than when you send the crew now. The gate shows a gold trap toll."],
  ["Bandits", "Slippage", "The gap between the price you were shown and the price you got. Bandits jump out just past the gate and grab coins. Bigger crews carry bigger orders and meet more bandits. Already counted in your price result."],
  ["Rent collector", "Funding", "Visits the storefront every few minutes while a farm is open. Takes rent when your side pays funding, or drops off a rebate when it is paid to you."],
  ["Rival crews", "Crowded side", "Workers beside a farm show which side is crowded: produce (long) or IOU (short). The crowded side pays rent to the other. More workers mean higher rent."],
  ["Build fence", "Add margin", "Put more coins into an open trade. Workers raise a fence around the farm, the burn-down price moves away and the attackers fall back."],
  ["Crew", "Change position size", "Send extra crew to make an open trade bigger without adding coins: leverage rises and burn-down comes closer. Send part home to close a share and keep the rest working."],
  ["Rain", "Liquidity", "Steady rain means a deep market where big orders fill well. A dry spell means a thin market where bigger crews lose more to bandits."],
  ["Wind", "Volatility", "How much the price is moving compared with a normal day. Each farm's flag shows it: limp when calm, straight out in strong wind, torn in a gale. Strong wind can carry the price to your burn-down sooner. It does not tell you which way the price will go."],
  ["Stampede", "Sudden price move", "The price moved unusually far within a minute. Buyers run to the storefront when it jumps and away when it drops. The banner is green when the move helps your trade and red when it hurts."],
  ["Bears", "Liquidation risk", "As the price moves against you, bears leave the forest. A quarter of the way, one prowls. Halfway, they reach the fence and light fires. Three quarters, the farm is ablaze. At the burn-down price the farm burns down and the load is lost. On an empty-crates (short) trade, bulls attack and bears guard."],
  ["Storefront", "Your positions", "Each farm has its own counter here. Workers carry its goods to it. Customers buy faster while you are in profit."],
  ["Pack up", "Close position", "Sell at the current price. Coins return to the market chest. With two or more farms working, Pack up all closes them in turn."],
  ["Lookout", "Price charts", "Tap the tower for a large chart of any market, from 1-minute to 1-day candles."],
  ["Your ship", "The open sea", "Moored at the jetty. Tap it, or the Set sail sign, to visit the open sea: real open positions on Phoenix, one boat each. Your own ship waits by the shore."],
  ["Boats", "Other traders' positions", "Boat size is trade size, sail colour is the result, cargo is the side, crew is leverage. Tap a boat for its trade, and copy its market and side with your own coins and leverage."],
  ["Lanes and kraken", "Liquidation risk", "The further a boat is from its burn-down price, the nearer the shore it sails. As the risk grows it moves out to open water, deep water and the trench, and the kraken rises around it, as bears do on your farm."],
  ["Wind and squalls", "Volatility at sea", "Each boat's flag shows its market's wind. Rain is a squall: one violent move in the last minute. Weather never moves a boat between lanes."],
  ["Whales", "Very large trades", "One very large trade in a market surfaces beside a boat flying that ticker for about 20 seconds. A buy spouts, a sell slaps its tail, and the biggest breach and rock the boats nearby."],
  ["Leaderboards", "Top traders", "The richest traders, the best returns and the longest safe streaks, from recent closed trades. Find any of them at sea. Mark boats with a lantern to keep them in Favourites."],
  ["Town hall", "Trading records", "Every trade, order, cost and coin movement, for Paper and Live. Tap the building or the Rec button. Any list can be exported for a spreadsheet."],
  ...(PRIVY_APP_ID ? ([["⚡ One-tap", "Privy wallet", "A wallet made for you when you sign in with email. Trades go through on one tap, with no wallet popup. Bigger actions ask for press and hold."]] satisfies [string, string, string][]) : []),
  ["Paper / Live", "Demo / real", "Paper uses pretend coins on live prices. Live places real orders on Phoenix with USDC from your wallet."],
];

function HelpSheet() {
  return (
    <>
      <Head title="How the market works" sub="game words · trading words" />
      <div className="flex flex-col px-3.5 pb-4 pt-2">
        {GLOSS.map(([a, b, c]) => (
          <div key={a} className="grid grid-cols-[112px_minmax(0,1fr)] gap-2.5 border-b-2 border-[#c9b48a] py-2">
            <div className="flex flex-col leading-tight">
              <span className="text-[15px] font-bold">{a}</span>
              <span className="text-xs text-[#c0432f]">{b}</span>
            </div>
            <div className="text-[13px] leading-snug">{c}</div>
          </div>
        ))}
        <div className="mt-3 bg-[#161c2e] px-3 py-2.5 text-[13px] leading-relaxed text-[#fff6e3]">
          Drag to move around. Pinch, scroll or use + / − to zoom. Twist two fingers to rotate, or press Q and E. Double-tap to zoom in. Tap the lookout to see everything.
        </div>
        <button className="md-btn mt-2.5 min-h-12 text-[15px] font-semibold" onClick={() => uiStore.setState({ onboard: true, sheet: null })}>
          Replay intro
        </button>
        <button className="md-btn mt-2 min-h-12 text-[15px] font-semibold" onClick={() => uiStore.getState().open("toll")}>
          What the troll collects
        </button>
        <button className="md-btn mt-2 min-h-12 text-[15px] font-semibold" onClick={() => uiStore.getState().open("settings")}>
          Settings and privacy
        </button>
        <button className="md-btn mt-2 min-h-12 text-[15px] font-semibold" onClick={() => (uiStore.getState().close(), islandRef.current?.fitView(true))}>
          Show the whole market
        </button>
      </div>
    </>
  );
}

// ---------- settings ----------

/** What Bazaar records, and the switch for usage data (SPEC-ANALYTICS.md). */
function SettingsSheet() {
  const [on, setOn] = useState(sharing);
  const flip = () => {
    setSharing(!on);
    setOn(!on);
  };
  const lines = [
    "Live trades made in the game are recorded: the wallet, the trade and the fees. These are already public on Solana.",
    "Usage data shows which parts of the game work, with your country, your device, browser and language, and the site you came from. It holds no wallet address and no exact amounts, and you can switch it off above.",
    "Bazaar never has access to your funds or your keys.",
    ...(PRIVY_APP_ID ? ["If you sign in with email, that sign-in is handled by Privy. Bazaar's records do not hold your email."] : []),
    "Bazaar does not sell data. The World shows open positions that are public on Phoenix, yours included, wherever they were made.",
  ];
  return (
    <>
      <Head title="Settings and privacy" sub="what Bazaar records" />
      <div className="flex flex-col px-3.5 pb-4 pt-3">
        <button role="switch" aria-checked={on} onClick={flip} className="md-btn flex min-h-[52px] items-center justify-between gap-3 px-3 text-left text-[15px] font-semibold">
          Share usage data
          <span className="md-label border-[3px] border-[#161c2e] px-2 py-0.5 text-xs" style={{ background: on ? "#7fd88f" : "#fff6e3" }}>
            {on ? "On" : "Off"}
          </span>
        </button>
        <ul className="mt-3 flex flex-col gap-3 text-[15px] leading-snug">
          {lines.map((l) => (
            <li key={l} className="border-b-2 border-[#c9b48a] pb-3 last:border-0">
              {l}
            </li>
          ))}
        </ul>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {(
            [
              ["/terms", "Terms"],
              ["/privacy", "Privacy"],
              ["/support", "Support"],
            ] as const
          ).map(([href, label]) => (
            <Link key={href} href={href} className="md-btn flex min-h-12 items-center justify-center text-[15px] font-semibold">
              {label}
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}

// ---------- toll ----------

/** What every trade costs, and who gets it (SPEC-REVENUE.md). */
function TollSheet() {
  const engine = useGameStore((s) => s.engine);
  const pct = (x: number) => `${+(x * 100).toFixed(3)}%`;
  const rate = engine?.builderRate ?? BUILDER.feeRate;
  const lines = [
    "The troll collects two fees on every trade: one for Phoenix, the exchange, and one for Bazaar, the game.",
    "Phoenix charges 0.035% of your position size when your order takes a price, and 0.005% when your order waits and is filled.",
    rate > 0 ? `Bazaar charges ${pct(rate)} of your position size on every fill. This is how the game pays for itself.` : "Bazaar charges nothing on your trades right now.",
    "A trap that fills pays the smaller fee: its order waited to be filled. Sending the crew now pays the larger one.",
    "Fees are charged on position size. A bigger crew means a bigger position, so a bigger toll for the same coins.",
    `Bazaar will never charge more than ${pct(MAX_BUILDER_BPS / 10_000)}, and will tell you here a week before any increase.`,
    "Paper mode takes its tolls in paper coins, so practice costs what the real thing costs.",
  ];
  return (
    <>
      <Head title="What the troll collects" sub="trading fees" />
      <ul className="flex flex-col gap-3 px-3.5 pb-4 pt-3 text-[15px] leading-snug">
        {lines.map((l) => (
          <li key={l} className="border-b-2 border-[#c9b48a] pb-3 last:border-0">
            {l}
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------- wallet ----------

function WalletSheet() {
  const address = useGameStore((s) => s.walletAddress);
  const engine = useGameStore((s) => s.engine);
  const mode = useGameStore((s) => s.mode);
  const disconnect = useDisconnect();
  if (!address) return null;
  const live = mode === "live" && engine;
  return (
    <>
      <Head title="Your wallet" sub={mode === "live" ? "connected · Live mode" : "connected · switch to Live to trade real USDC"} />
      <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
        <div className="flex items-center gap-2.5 bg-[#161c2e] p-3 text-[#fff6e3]">
          <span className="h-9 w-9 border-[3px] border-[#fff6e3] bg-[#4f8fd6]" />
          <span className="flex flex-col">
            <span className="text-xl font-bold">{short(address)}</span>
            <span className="text-xs text-[#b8c4d6]">Solana · USDC</span>
          </span>
        </div>
        {live && (
          <div className="grid grid-cols-2 gap-1.5">
            <div className="md-panel p-2">
              <div className="md-label text-[11px] text-[#5b4a36]">Home</div>
              <div className="text-lg font-bold">{fu(engine.walletUsdc)}</div>
              <div className="text-[12px] text-[#5f5140]">wallet</div>
            </div>
            <div className="md-panel p-2">
              <div className="md-label text-[11px] text-[#5b4a36]">Market</div>
              <div className="text-lg font-bold">{fu(engine.marketUsdc)}</div>
              <div className="text-[12px] text-[#5f5140]">trading balance</div>
            </div>
          </div>
        )}
        {mode !== "live" && (
          <button className="md-btn-gold min-h-[50px] text-base font-bold" onClick={() => (uiStore.getState().close(), gameStore.getState().setMode("live"))}>
            Switch to Live
          </button>
        )}
        {PRIVY_APP_ID && (
          <button className="md-btn min-h-[50px] text-base font-semibold" onClick={() => (uiStore.getState().close(), walletStore.setState({ step: "choose" }))}>
            Switch wallet
          </button>
        )}
        <button className="md-btn min-h-[50px] text-base font-semibold" onClick={disconnect}>
          Disconnect · back to Paper
        </button>
      </div>
    </>
  );
}
