// Everything behind /admin. Without a valid session every data route answers 404, like a route that does not exist.
import { cookies } from "next/headers";
import { COOKIE, login, newNonce, newSession, SESSION_MS, sessionWallet } from "@/server/admin";
import { isBot } from "@/server/bot";
import { db } from "@/server/db";
import { callerOf, tooMany } from "@/server/limit";
import { addReceipt, breakdown, csv, daily, health, quality, rangeOf, receipts, summary, traders } from "@/server/stats";
import { decode58 } from "@/server/track";

const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
const json = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "no-store" } });
const cookie = { httpOnly: true, secure: true, sameSite: "strict", path: "/api/admin" } as const;
const VIEWS = { summary, daily, breakdown, health, traders, quality, receipts };

async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    console.error("Admin:", e instanceof Error ? e.message : e);
    return answer(503);
  }
}

export async function GET(request: Request, { params }: RouteContext<"/api/admin/[view]">) {
  const { view } = await params, url = new URL(request.url), q = url.searchParams, site = request.headers.get("host") ?? url.host;
  return guarded(async () => {
    if (view === "nonce") {
      const wallet = q.get("wallet");
      if (!decode58(wallet, 32)) return answer(400);
      if (await isBot()) return answer(403);
      return (await tooMany(`sign-in ${callerOf(request)}`, 20)) ? answer(429) : json(await newNonce(db, site, wallet!));
    }
    if (!sessionWallet((await cookies()).get(COOKIE)?.value)) return answer(404);
    const range = rangeOf(q);
    if (!range) return answer(400);
    if (view === "export") {
      const text = await csv(db, q.get("table"), range);
      return text == null ? answer(400) : new Response(text, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bazaar-${q.get("table")}.csv"`, "Cache-Control": "no-store" } });
    }
    if (!Object.hasOwn(VIEWS, view)) return answer(404);
    if (view === "traders") return json(await traders(db, range, q));
    return json(await VIEWS[view as Exclude<keyof typeof VIEWS, "traders">](db, range));
  });
}

export async function POST(request: Request, { params }: RouteContext<"/api/admin/[view]">) {
  const { view } = await params, site = request.headers.get("host") ?? new URL(request.url).host;
  return guarded(async () => {
    const jar = await cookies();
    if (view === "logout") {
      jar.delete({ name: COOKIE, path: cookie.path });
      return answer(204);
    }
    if (view === "login") {
      if (await isBot()) return answer(403);
      if (await tooMany(`sign-in ${callerOf(request)}`, 20)) return answer(429);
      const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!b || !decode58(b.wallet, 32) || typeof b.nonce !== "string" || typeof b.signature !== "string" || b.signature.length > 200) return answer(400);
      const result = await login(db, site, b.wallet as string, b.nonce, b.signature);
      if (result !== "ok") return answer(result === "paused" ? 429 : 401);
      jar.set(COOKIE, newSession(b.wallet as string), { ...cookie, maxAge: SESSION_MS / 1000 });
      return answer(204);
    }
    const wallet = sessionWallet(jar.get(COOKIE)?.value);
    if (!wallet || view !== "receipts") return answer(404);
    return answer((await addReceipt(db, await request.json().catch(() => null), wallet)) ? 201 : 400);
  });
}
