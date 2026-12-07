// POST /api/track: the game reports a Live fill, or what it knows about a Live trade. The player never waits on it.
import { isBot } from "@/server/bot";
import { db } from "@/server/db";
import { callerOf, tooMany } from "@/server/limit";
import { rpc } from "@/server/reads";
import { builderAccount, checkTx, isSaved, parseReport, saveFill, saveTrade, type ChainTx } from "@/server/track";

export const maxDuration = 30;

const answer = (status: number) => new Response(null, { status });

/**
 * Transactions this server has looked up: a confirmed one never changes, so a repeated report costs no Solana call.
 * One that was not found is remembered briefly, so the same unknown signature cannot be sent again and again. Bounded.
 */
const looked = new Map<string, { tx: ChainTx | null; until: number }>();
const FOUND_MS = 10 * 60_000, MISSING_MS = 60_000, MAX_LOOKED = 2000;

async function lookUp(signature: string): Promise<ChainTx | null> {
  const now = Date.now(), hit = looked.get(signature);
  if (hit && hit.until > now) return hit.tx;
  // The game reports right after confirmation: another Solana server may need a moment to have it.
  let tx: ChainTx | null = null;
  for (let i = 0; i < 3 && !tx; i++) {
    if (i) await new Promise((done) => setTimeout(done, 1500));
    tx = await rpc<ChainTx | null>("getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  }
  looked.delete(signature);
  if (looked.size >= MAX_LOOKED) looked.delete(looked.keys().next().value!); // the oldest
  looked.set(signature, { tx, until: Date.now() + (tx ? FOUND_MS : MISSING_MS) });
  return tx;
}

export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  let body: unknown = null;
  if (text.length < 4000)
    try {
      body = JSON.parse(text);
    } catch {
      /* refused below */
    }
  const r = parseReport(body);
  if (!r) return answer(400);
  if (await isBot()) return answer(403);
  if ((await tooMany(`caller ${callerOf(request)}`, 120)) || (await tooMany(`wallet ${r.wallet}`, 30))) return answer(429);
  try {
    if (r.type === "trade") return answer((await saveTrade(db, r)) ? 202 : 422);
    if (await isSaved(db, r)) return answer(200);
    const tx = await lookUp(r.signature);
    const checked = checkTx(tx, r.wallet, Date.now(), await builderAccount());
    if ("problem" in checked) return answer(422);
    await saveFill(db, r, checked);
    return answer(202);
  } catch (e) {
    console.error("Track:", e instanceof Error ? e.message : e);
    return answer(503);
  }
}
