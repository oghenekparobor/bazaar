"use client";

// Firebreak (stop loss) and Bell (take profit) buttons for the HUD bar (SPEC.md "Firebreak and bell presets").
// The player picks in coins; the store converts to a price with stopPrice / takeProfitPrice.

import { useState } from "react";
import { BELL_PRESETS, FIREBREAK_PRESETS, stopPrice, takeProfitPrice } from "@/engine/math";
import type { Position } from "@/engine/types";
import { gameStore } from "@/store/gameStore";
import { money, price } from "./common";

type Kind = "firebreak" | "bell";

/** The share f or g a set price corresponds to, so the active preset can be highlighted. */
const shareOf = (p: Position, kind: Kind) => {
  const target = kind === "firebreak" ? p.stopPrice : p.takeProfitPrice;
  return target == null ? null : Math.abs(target / p.entryPrice - 1) * p.leverage;
};

export function Guards({ position, disabled }: { position: Position; disabled: boolean }) {
  const [open, setOpen] = useState<Kind | null>(null);
  return (
    <div className="relative flex gap-2">
      <GuardButton kind="firebreak" position={position} open={open === "firebreak"} disabled={disabled} onToggle={setOpen} />
      <GuardButton kind="bell" position={position} open={open === "bell"} disabled={disabled} onToggle={setOpen} />
    </div>
  );
}

function GuardButton({
  kind,
  position: p,
  open,
  disabled,
  onToggle,
}: {
  kind: Kind;
  position: Position;
  open: boolean;
  disabled: boolean;
  onToggle: (k: Kind | null) => void;
}) {
  const set = kind === "firebreak" ? p.stopPrice : p.takeProfitPrice;
  const current = shareOf(p, kind);
  const presets = kind === "firebreak" ? FIREBREAK_PRESETS : BELL_PRESETS;
  const label = kind === "firebreak" ? "Firebreak" : "Bell";
  const { setFirebreak, setBell } = gameStore.getState();
  const apply = (share: number | null) => {
    onToggle(null);
    void (kind === "firebreak" ? setFirebreak(share) : setBell(share));
  };

  return (
    <div className="relative">
      <button
        className={`rounded px-3 py-2 font-bold ${set != null ? "bg-stone-100 text-stone-900" : "bg-stone-700 text-white hover:bg-stone-600"} disabled:opacity-40`}
        disabled={disabled}
        onClick={() => onToggle(open ? null : kind)}
        title={kind === "firebreak" ? "Stop loss" : "Take profit"}
      >
        {label}
        <span className="block text-xs font-normal opacity-75">{set != null ? price(set) : "not set"}</span>
      </button>
      {open && (
        <div className="absolute bottom-full left-1/2 mb-2 w-72 -translate-x-1/2 whitespace-normal rounded-lg bg-amber-50 p-3 text-stone-900 shadow-xl">
          <p className="mb-2 text-xs text-stone-600">
            {kind === "firebreak"
              ? "Dig a line the fire cannot cross. If the price reaches it, the trader packs up and leaves with what is left (stop loss)."
              : "Hang a bell. If the price reaches it, it rings and the trader goes home with the profit (take profit)."}
          </p>
          {presets.map((share) => {
            const at =
              kind === "firebreak"
                ? stopPrice(p.side, p.entryPrice, p.leverage, share)
                : takeProfitPrice(p.side, p.entryPrice, p.leverage, share);
            const active = current != null && Math.abs(current - share) < 1e-6;
            return (
              <button
                key={share}
                className={`mb-1 flex w-full justify-between gap-2 rounded border px-2 py-1.5 text-sm ${active ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 hover:bg-white"}`}
                onClick={() => apply(share)}
              >
                <span>
                  {kind === "firebreak" ? "Lose at most " : "Win "}
                  <b>{money(share * p.collateralUsdc)}</b>
                </span>
                <span className="opacity-75">at {price(at)}</span>
              </button>
            );
          })}
          {set != null && (
            <button className="mt-1 w-full text-sm text-stone-600 hover:underline" onClick={() => apply(null)}>
              Remove {label.toLowerCase()}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
