"use client";

// Care for one-tap trading (SPEC-TOWNHALL-PRIVY.md, "Safety rules"). Every button that adds risk or moves coins in goes through
// TapButton. With a Privy wallet in Live it may ask for press and hold; with any other wallet it is a plain button.
// Closing, stop-losses and take-profits never come here: they stay one tap at any size.

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { track } from "@/analytics/product";
import { gameStore, useGameStore, warnedLive } from "@/store/gameStore";
import { showToast } from "@/store/uiStore";

export interface Limits {
  /** Coins; more than this, or more than half of those at market, is a big action. */
  big: number;
  /** Minutes. */
  idle: number;
  /** Coins lost in a day; 0 is off. */
  loss: number;
}
interface GuardState {
  limits: Limits;
  lastTap: number;
  /** Idle too long: the next action needs press and hold. */
  paused: boolean;
  /** The day (local date) the loss limit was reached. */
  lostDay: string | null;
}

const KEY = "bazaar.oneTap.v1";
const FRESH: GuardState = { limits: { big: 100, idle: 30, loss: 0 }, lastTap: 0, paused: false, lostDay: null };
const save = (s: GuardState) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* not kept */
  }
};
const guardStore = createStore<GuardState>()(() => FRESH);
export const useLimits = () => useStore(guardStore, (s) => s.limits);
export const setLimits = (patch: Partial<Limits>) => guardStore.setState((s) => ({ limits: { ...s.limits, ...patch } }));

const dayOf = (t: number) => new Date(t).toDateString();

export interface Act {
  /** Coins put at risk by this action; null for actions without a size rule. */
  risk: number | null;
}

/** Why this action needs press and hold. null: one tap is enough. */
export function holdReason(act: Act, g: Pick<GuardState, "limits" | "paused" | "lostDay">, atMarket: number, today: string): string | null {
  if (g.limits.loss > 0 && g.lostDay === today) return "today's loss limit was reached";
  if (g.paused) return `no taps for ${g.limits.idle} minutes`;
  if (act.risk == null) return null;
  if (act.risk > g.limits.big) return `over your ${g.limits.big} USDC limit`;
  return act.risk > atMarket / 2 + 1e-9 ? "more than half your coins at market" : null;
}

const guardName = (why: string) => (why.startsWith("today") ? "daily_loss" : why.startsWith("no taps") ? "idle" : "big_action");

/** Mount once: watches for idle time and for the day's loss. */
export function OneTapWatch() {
  const on = useGameStore((s) => s.oneTap && s.mode === "live");
  const address = useGameStore((s) => s.walletAddress);
  const ended = useGameStore((s) => s.ending?.at);
  const loss = useStore(guardStore, (s) => s.limits.loss);
  useEffect(() => {
    try {
      const old = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<GuardState> | null;
      if (old) guardStore.setState({ ...FRESH, ...old, limits: { ...FRESH.limits, ...old.limits } });
    } catch {
      /* start fresh */
    }
    const off = guardStore.subscribe((s) => save(s));
    const check = () => {
      const { lastTap, limits, paused } = guardStore.getState();
      if (!paused && lastTap && Date.now() - lastTap > limits.idle * 60_000) guardStore.setState({ paused: true });
    };
    const tap = () => {
      check(); // before this tap counts
      if (Date.now() - guardStore.getState().lastTap > 5000) guardStore.setState({ lastTap: Date.now() });
    };
    check();
    const t = setInterval(check, 15_000);
    window.addEventListener("pointerdown", tap, true);
    return () => {
      off();
      clearInterval(t);
      window.removeEventListener("pointerdown", tap, true);
    };
  }, []);

  useEffect(() => {
    if (!on || !address || !(loss > 0)) return;
    const read = async () => {
      const { PhoenixRecords } = await import("@/records/phoenix");
      const { rows } = await new PhoenixRecords(address).trades(undefined, true), today = dayOf(Date.now());
      const net = rows.filter((t) => dayOf(t.closedAt) === today).reduce((s, t) => s + t.netResultUsdc, 0);
      if (net < -loss && guardStore.getState().lostDay !== today) guardStore.setState({ lostDay: today });
    };
    const go = () => void read().catch(() => {});
    go();
    const soon = setTimeout(go, 8000), t = setInterval(() => document.hidden || go(), 120_000); // Phoenix lists a closed trade a few seconds later
    return () => {
      clearTimeout(soon);
      clearInterval(t);
    };
  }, [on, address, loss, ended]);
  return null;
}

/** Press and hold: runs `go` once after a full second of pressing. While `on` is false it only passes clicks to `tap`. */
export function useHold(go: () => void, on = true, tap: () => void = () => {}) {
  const [k, setK] = useState(0), raf = useRef(0), held = useRef(false), latest = useRef({ go, on });
  useEffect(() => {
    latest.current = { go, on };
  });
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const stop = () => {
    cancelAnimationFrame(raf.current);
    setK(0);
  };
  const start = () => {
    held.current = false;
    cancelAnimationFrame(raf.current);
    if (!on) return;
    const t0 = performance.now();
    const step = () => {
      const x = Math.min(1, (performance.now() - t0) / 1000);
      setK(x);
      if (x < 1) raf.current = requestAnimationFrame(step);
      else {
        setK(0);
        held.current = true; // letting go afterwards also counts as a click: it must not act again
        latest.current.go();
      }
    };
    raf.current = requestAnimationFrame(step);
  };
  const key = (e: React.KeyboardEvent) => e.key === " " || e.key === "Enter";
  return {
    progress: k,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => e.button === 0 && start(),
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
      onBlur: stop,
      onContextMenu: (e: React.MouseEvent) => on && e.preventDefault(), // phones: a long press opens a menu
      onKeyDown: (e: React.KeyboardEvent) => {
        if (!key(e)) return;
        if (on || e.repeat) e.preventDefault();
        if (!e.repeat) start();
      },
      onKeyUp: (e: React.KeyboardEvent) => key(e) && stop(),
      onClick: () => !held.current && tap(),
    },
  };
}

export const HoldBar = ({ k }: { k: number }) => <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 bg-[#161c2e] opacity-30" style={{ width: `${k * 100}%` }} />;

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & Act & { onAct: () => unknown; children: ReactNode; style?: CSSProperties };

export function TapButton({ risk, onAct, children, className = "", disabled, ...rest }: Props) {
  const guarded = useGameStore((s) => s.oneTap && s.mode === "live");
  const atMarket = useGameStore((s) => (s.engine?.marketUsdc ?? 0) + (s.engine?.position ? s.engine.position.collateralUsdc + s.engine.position.addedMarginUsdc : 0));
  const limits = useStore(guardStore, (s) => s.limits), paused = useStore(guardStore, (s) => s.paused), lostDay = useStore(guardStore, (s) => s.lostDay);
  const [firing, setFiring] = useState(false), busy = useRef(false);
  const [today, setToday] = useState("");
  useEffect(() => {
    const set = () => setToday(dayOf(Date.now()));
    set();
    const t = setInterval(set, 60_000);
    return () => clearInterval(t);
  }, []);
  const why = guarded ? holdReason({ risk }, { limits, paused, lostDay }, atMarket, today) : null;
  const fire = () => {
    if (busy.current || disabled) return;
    if (guarded && !warnedLive()) return gameStore.setState({ liveWarning: true });
    if (paused) guardStore.setState({ paused: false });
    busy.current = true;
    setFiring(true);
    void Promise.resolve(onAct()).finally(() => {
      busy.current = false;
      setFiring(false);
    });
  };
  const hold = useHold(fire, !!why, () => (why ? (track("guard_triggered", { which: guardName(why) }), showToast("Press and hold", `For one second: ${why}.`, "#fff6e3")) : fire()));
  return (
    <button
      type="button"
      {...rest}
      {...hold.handlers}
      disabled={disabled || firing}
      className={`relative ${className}`}
    >
      {children}
      {why && !disabled && <span className="text-[12px] font-semibold">Press and hold · {why}</span>}
      <HoldBar k={hold.progress} />
    </button>
  );
}
