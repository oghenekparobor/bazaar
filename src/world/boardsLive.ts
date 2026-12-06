// Leaderboards, read on the server (expansion spec "Leaderboards"): the largest traders at sea and their closed trades.
import "server-only";

import { phoenix } from "@/server/reads";
import { boardsOf, type BoardTrade, type Boards } from "./boards";
import { worldBoats } from "./chain";

const BOARD_MS = 60 * 60_000, BOARD_TRADERS = 60;
let boards: { at: number; value: Boards } | null = null, boarding: Promise<Boards> | null = null;

/**
 * The three boards, read again at most once an hour: the largest traders at sea, their closed trades.
 * The first read takes about a minute (one trader a second): until it is done this returns null and keeps reading.
 */
export function seaBoards(): Boards | null {
  if (boards && Date.now() - boards.at < BOARD_MS) return boards.value;
  if (boarding) return boards?.value ?? null;
  boarding ??= (async () => {
    const { boards: list } = await worldBoatsBySize();
    const trades = new Map<string, BoardTrade[]>();
    for (const a of list) {
      try {
        const { data } = await phoenix<{ data: { closedAt: string | null; closeReason: string | null; exitSize: string; avgEntryPrice: string; netPnl: string }[] }>(
          `/v1/users/${a}/positions?traderPdaIndex=0&status=closed&limit=50`,
        );
        trades.set(
          a,
          data.filter((d) => d.closedAt).map((d) => ({ pnlUsdc: Number(d.netPnl), costUsdc: Number(d.exitSize) * Number(d.avgEntryPrice), liquidated: d.closeReason === "liquidated", closedAt: Date.parse(d.closedAt!) })),
        );
      } catch (e) {
        console.error("Boards:", e instanceof Error ? e.message : e);
      }
    }
    const value = boardsOf(trades, Date.now());
    boards = { at: Date.now(), value };
    return value;
  })().finally(() => (boarding = null));
  boarding.catch((e) => console.error("Boards:", e instanceof Error ? e.message : e));
  return boards?.value ?? null;
}

/** Traders at sea, largest open book first. */
async function worldBoatsBySize(): Promise<{ boards: string[] }> {
  const { boats } = await worldBoats(), size = new Map<string, number>();
  for (const b of boats) size.set(b.authority, (size.get(b.authority) ?? 0) + b.notionalUsdc);
  return { boards: [...size].sort((a, b) => b[1] - a[1]).slice(0, BOARD_TRADERS).map(([a]) => a) };
}
