import { describe, expect, it } from "vitest";
import { boardsOf, type BoardTrade } from "./boards";

const DAY = 86_400_000, NOW = 100 * DAY;
const t = (pnlUsdc: number, more: Partial<BoardTrade> = {}): BoardTrade => ({ pnlUsdc, costUsdc: 1000, liquidated: false, closedAt: NOW - DAY, ...more });

describe("leaderboards", () => {
  it("richest harvest needs 3 trades in 7 days and ranks by the sum", () => {
    const b = boardsOf(new Map([["a", [t(10), t(10), t(10)]], ["b", [t(500), t(500)]], ["c", [t(50), t(1), t(1), t(9e9, { closedAt: NOW - 8 * DAY })]]]), NOW);
    expect(b.richest.map((r) => [r.authority, r.figure])).toEqual([["c", 52], ["a", 30]]);
  });

  it("best return needs 5 trades and 100 USDC average", () => {
    const five = (cost: number) => Array.from({ length: 5 }, () => t(10, { costUsdc: cost }));
    const b = boardsOf(new Map([["a", five(1000)], ["b", five(50)]]), NOW);
    expect(b.bestReturn).toEqual([{ authority: "a", figure: 0.05, lost: 0 }]);
  });

  it("longest safe streak counts trades in a row without a burn-down", () => {
    const list = Array.from({ length: 12 }, (_, i) => t(1, { closedAt: NOW - DAY + i, liquidated: i === 4 }));
    const b = boardsOf(new Map([["a", list]]), NOW);
    expect(b.safeStreak).toEqual([{ authority: "a", figure: 7, lost: 1 }]);
  });
});
