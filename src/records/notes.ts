// What Phoenix cannot know about a Live trade (leverage chosen, who it was copied from, the price that was quoted),
// kept on this device per wallet and merged into Phoenix's rows. Losing it never changes a money figure from Phoenix.
import type { Good, Side } from "@/engine/types";
import { deviceStore, readJson, writeJson, type Store } from "./storage";

export interface TradeNote {
  good: Good;
  side: Side;
  openedAt: number;
  leverage: number;
  stakeUsdc: number;
  copiedFrom: string | null;
  /** The rest is known once the trade ended here. */
  closedAt?: number;
  slippageUsdc?: number;
  /** Builder fees that Phoenix does not count in its own fee figures. */
  extraFeesUsdc?: number;
  guarded?: boolean;
  netUsdc?: number;
}
export interface Notes {
  /** When notes began for this wallet: older trades may well be from the game. */
  since: number;
  trades: TradeNote[];
  margins: { at: number; usdc: number }[];
}

const KEY = "bazaar.notes.v1.", MAX = 500, SAME_MS = 3 * 60_000;

export const readNotes = (address: string, store: Store | null = deviceStore()): Notes => ({ since: Infinity, trades: [], margins: [], ...readJson<Partial<Notes>>(store, KEY + address) });

function change(address: string, fn: (n: Notes) => Notes, store: Store | null) {
  const n = readNotes(address, store);
  const next = fn({ ...n, since: Number.isFinite(n.since) && n.since != null ? n.since : Date.now() });
  writeJson(store, KEY + address, { ...next, trades: next.trades.slice(-MAX), margins: next.margins.slice(-MAX) });
}

/** Start keeping notes for a wallet (does nothing the second time). */
export const startNotes = (address: string, store = deviceStore()) => change(address, (n) => n, store);

/** Add a note, or fill in the one already there for the same trade. */
export const saveNote = (address: string, note: TradeNote, store = deviceStore()) =>
  change(
    address,
    (n) => {
      const old = findNote(n, note.good, note.side, note.openedAt);
      return { ...n, trades: [...n.trades.filter((t) => t !== old), { ...old, ...note, copiedFrom: note.copiedFrom ?? old?.copiedFrom ?? null, leverage: old?.leverage ?? note.leverage }] };
    },
    store,
  );

export const noteMargin = (address: string, usdc: number, at: number, store = deviceStore()) => change(address, (n) => ({ ...n, margins: [...n.margins, { at, usdc }] }), store);

/** The note for a trade: same market and side, opened within three minutes (a wallet approval takes time). */
export function findNote(n: Notes, market: string, side: Side, openedAt: number): TradeNote | undefined {
  return n.trades
    .filter((t) => t.good === market && t.side === side && Math.abs(t.openedAt - openedAt) < SAME_MS)
    .sort((a, b) => Math.abs(a.openedAt - openedAt) - Math.abs(b.openedAt - openedAt))[0];
}
