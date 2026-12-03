// Tells Bazaar's own log about Live trades (SPEC-ANALYTICS.md). Sent and forgotten: nothing in the game waits on it or changes when it fails.
import type { EngineState } from "@/engine/types";
import type { WalletSource } from "@/wallet/types";
import type { FillReport, TrackRequest, TradeReport } from "./types";

const KEY = "bazaar.track.v1", KEEP_MS = 7 * 86_400_000, KEEP = 100, RETRY_MS = 60_000;
/** Refused reports are tried again a few times: the server may not see a fresh transaction yet. */
const REFUSALS = 5;

interface Queued {
  id: string;
  at: number;
  refused: number;
  body: TrackRequest;
}
const read = (): Queued[] => {
  try {
    const q = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Queued[];
    return Array.isArray(q) ? q.filter((x) => Date.now() - x.at < KEEP_MS) : [];
  } catch {
    return [];
  }
};
const write = (q: Queued[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(q.slice(-KEEP)));
  } catch {
    /* no storage: the nightly check fills some of the gap */
  }
};

let sending = false;
/** Oldest first, one at a time: a trade's details are refused until its opening fill is saved. */
async function flush() {
  if (sending) return;
  sending = true;
  try {
    const tried = new Set<string>();
    for (let next = read()[0]; next; next = read().find((x) => !tried.has(x.id))!) {
      const { id, body } = next;
      tried.add(id);
      const { status } = await fetch("/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true });
      if (status === 422) write(read().flatMap((x) => (x.id !== id ? [x] : x.refused + 1 < REFUSALS ? [{ ...x, refused: x.refused + 1 }] : [])));
      else if (status === 200 || status === 202 || status === 400) write(read().filter((x) => x.id !== id));
      else return; // busy or down: the next round tries again
    }
  } catch {
    /* offline: the next round tries again */
  } finally {
    sending = false;
  }
}

/** Sends what an earlier visit could not, and keeps trying. Returns a stop function. */
export function startReporter(): () => void {
  const go = () => void (read().length && flush());
  go();
  const t = setInterval(go, RETRY_MS);
  return () => clearInterval(t);
}

const ENDING = { manual: "packedUp", bell: "takeProfit", stopLoss: "stopLoss", liquidated: "liquidated" } as const;

/** What changed between two Live engine states that the log should hear about. */
export function reportsFor(prev: EngineState | null, next: EngineState, w: Pick<WalletSource, "address" | "kind">, workers: 1 | 2 | 3, copiedFrom: string | null): TrackRequest[] {
  const out: TrackRequest[] = [], who = { wallet: w.address, walletKind: w.kind }, f = next.lastFill, was = prev?.position, p = next.position;
  if (next.mode !== "live" || !prev?.ready) return out; // a trade found on page load was reported when it opened
  if (f?.sent && f !== prev.lastFill)
    out.push({
      type: "fill", ...who, ...f.sent, good: f.good, side: f.side, fillType: "market", price: f.fillPrice, size: f.size, notionalUsdc: f.fillPrice * f.size,
      exchangeFeeUsdc: Math.max(0, f.exchangeFeeUsdc), builderFeeUsdc: Math.max(0, f.builderFeeUsdc),
    } satisfies FillReport);
  const trade = (x: NonNullable<typeof p>, more: Partial<TradeReport>): TradeReport => ({ type: "trade", ...who, good: x.good, side: x.side, tradeId: x.tradeId!, hadStopLoss: x.stopPrice != null, hadTakeProfit: x.takeProfitPrice != null, ...more });
  if (p?.tradeId) {
    const opened = was?.tradeId !== p.tradeId;
    if (opened) out.push(trade(p, { leverageAtOpen: p.leverage, workers, copiedFrom }));
    else if ((p.stopPrice != null && was?.stopPrice == null) || (p.takeProfitPrice != null && was?.takeProfitPrice == null)) out.push(trade(p, {}));
  } else if (!p && was?.tradeId && next.lastClose) out.push(trade(was, { copiedFrom, ending: ENDING[next.lastClose.reason] }));
  return out;
}

export function report(bodies: TrackRequest[]) {
  if (!bodies.length) return;
  write([...read(), ...bodies.map((body) => ({ id: crypto.randomUUID(), at: Date.now(), refused: 0, body }))]);
  void flush();
}
