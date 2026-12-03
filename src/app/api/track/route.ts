// POST /api/track: the game reports a Live fill, or what it knows about a Live trade. The player never waits on it.
import { db } from "@/server/db";
import { callerOf, tooMany } from "@/server/limit";
import { rpc } from "@/server/reads";
import { builderAccount, checkTx, isSaved, parseReport, saveFill, saveTrade, type ChainTx } from "@/server/track";

export const maxDuration = 30;

const answer = (status: number) => new Response(null, { status });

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
  if (tooMany(`wallet ${r.wallet}`, 30) || tooMany(`caller ${callerOf(request)}`, 120)) return answer(429);
  try {
    if (r.type === "trade") return answer((await saveTrade(db, r)) ? 202 : 422);
    if (await isSaved(db, r)) return answer(200);
    // The game reports right after confirmation: another Solana server may need a moment to have it.
    let tx: ChainTx | null = null;
    for (let i = 0; i < 3 && !tx; i++) {
      if (i) await new Promise((done) => setTimeout(done, 1500));
      tx = await rpc<ChainTx | null>("getTransaction", [r.signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
    }
    const checked = checkTx(tx, r.wallet, Date.now(), await builderAccount());
    if ("problem" in checked) return answer(422);
    await saveFill(db, r, checked);
    return answer(202);
  } catch (e) {
    console.error("Track:", e instanceof Error ? e.message : e);
    return answer(503);
  }
}
