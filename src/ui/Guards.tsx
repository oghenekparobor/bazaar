"use client";

// Gutter (stop loss) and Bell (take profit) buttons for the HUD bar (SPEC.md "Gutter and bell presets").
// The player picks in coins; the store converts to a price with stopPrice / takeProfitPrice.

import { useState } from "react";
import { BELL_PRESETS, GUTTER_PRESETS, stopPrice, takeProfitPrice } from "@/engine/math";
import type { Position } from "@/engine/types";
import { gameStore } from "@/store/gameStore";
import { money, price } from "./common";

type Kind = "gutter" | "bell";

/** The share f or g a set price corresponds to, so the active preset can be highlighted. */
const shareOf = (p: Position, kind: Kind) => {
  const target = kind === "gutter" ? p.stopPrice : p.takeProfitPrice;
  return target == null ? null : Math.abs(target / p.entryPrice - 1) * p.leverage;
};

export function Guards({ position, disabled }: { position: Position; disabled: boolean }) {
  const [open, setOpen] = useState<Kind | null>(null);
  return (
    <div className="relative flex gap-2">
      <GuardButton kind="gutter" position={position} open={open === "gutter"} disabled={disabled} onToggle={setOpen} />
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
  const set = kind === "gutter" ? p.stopPrice : p.takeProfitPrice;
  const current = shareOf(p, kind);
  const presets = kind === "gutter" ? GUTTER_PRESETS : BELL_PRESETS;
  const label = kind === "gutter" ? "Gutter" : "Bell";
  const { setGutter, setBell } = gameStore.getState();
  const apply = (share: number | null) => {
    onToggle(null);
    void (kind === "gutter" ? setGutter(share) : setBell(share));
  };

  return (
    <div className="relative">
      <button
        className={`rounded px-3 py-2 font-bold ${set != null ? "bg-stone-100 text-stone-900" : "bg-stone-700 text-white hover:bg-stone-600"} disabled:opacity-40`}
        disabled={disabled}
        onClick={() => onToggle(open ? null : kind)}
        title={kind === "gutter" ? "Stop loss" : "Take profit"}
      >
        {label}
        <span className="block text-xs font-normal opacity-75">{set != null ? price(set) : "not set"}</span>
      </button>
      {open && (
        <div className="fixed inset-x-3 bottom-36 z-20 whitespace-normal rounded-lg bg-amber-50 p-3 text-stone-900 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-full sm:left-1/2 sm:mb-2 sm:w-72 sm:-translate-x-1/2">
          <p className="mb-2 text-xs text-stone-600">
            {kind === "gutter"
              ? "Dig a gutter to drain the water away. If the price reaches it, the trader packs up and leaves with what is left (stop loss)."
              : "Hang a bell. If the price reaches it, it rings and the trader goes home with the profit (take profit)."}
          </p>
          {presets.map((share) => {
            const at =
              kind === "gutter"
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
                  {kind === "gutter" ? "Lose at most " : "Win "}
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
