import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssetClass } from "@/engine/types";
import type { Db } from "./db";
import { coinsIn, headlines, mentions, namesOf, refreshWatched, tidy } from "./news";

const pg = new PGlite(), db = pg as unknown as Db, schema = readFileSync("db/schema.sql", "utf8");
const kinds = new Map<string, AssetClass>([["NVDA", "equity"], ["BTC", "crypto"], ["SOL", "crypto"], ["GOLD", "commodity"]]);
const sec = () => Math.floor(Date.now() / 1000) - 3600;
const row = (id: number, headline: string) => ({ id, headline, summary: "More.", url: `https://news.example/${id}`, source: "Wire", datetime: sec() });
const json = (x: unknown) => new Response(JSON.stringify(x));

describe("headlines", () => {
  const fetch = vi.fn<(url: string) => Promise<Response>>();
  const asked = (host: string) => fetch.mock.calls.filter(([u]) => u.includes(host)).length;
  beforeEach(async () => {
    await pg.exec("drop schema public cascade; create schema public;");
    await pg.exec(schema);
    await pg.exec(schema);
    vi.stubGlobal("fetch", fetch.mockReset());
    for (const k of ["FINNHUB_API_KEY", "ALPACA_KEY_ID", "ALPACA_SECRET_KEY"]) vi.stubEnv(k, "test");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("asks once for two players, and answers both from the saved copy", async () => {
    fetch.mockImplementation(async () => json([row(1, "Nvidia ships a chip"), row(2, "Nvidia ships a chip")]));
    const [first] = await headlines(db, ["NVDA"], kinds);
    expect(first).toMatchObject({ symbol: "NVDA", headline: "Nvidia ships a chip", summary: "More.", url: "https://news.example/1", source: "Wire" });
    expect(await headlines(db, ["NVDA"], kinds)).toEqual([first]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to Alpaca for a stock when Finnhub fails, and never for a coin", async () => {
    fetch.mockImplementation(async (u) => (u.includes("finnhub") ? new Response("", { status: 500 }) : json({ news: [{ id: 9, headline: "Chips &amp; more", summary: "", url: "https://b.example/9", source: "benzinga", created_at: new Date().toISOString() }] })));
    expect(await headlines(db, ["NVDA", "BTC"], kinds)).toMatchObject([{ symbol: "NVDA", headline: "Chips & more", summary: null }]);
    expect([asked("finnhub"), asked("alpaca")]).toEqual([2, 1]);
  });

  it("matches one crypto feed to coins, and asks nobody about gold", async () => {
    fetch.mockImplementation(async () => json([row(1, "Bitcoin and Solana rise"), row(2, "Banks fall")]));
    expect((await headlines(db, ["SOL"], kinds)).map((h) => h.symbol)).toEqual(["SOL"]);
    expect(await headlines(db, ["BTC"], kinds)).toHaveLength(1);
    expect(await headlines(db, ["GOLD"], kinds)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stays quiet once the minute's calls are used up, and answers from the saved copy", async () => {
    await pg.exec("insert into news_fetch_log select 'X' || g, 'finnhub_company', now(), 'ok' from generate_series(1, 50) g");
    fetch.mockImplementation(async () => json([row(1, "Nvidia ships a chip")]));
    expect(await headlines(db, ["NVDA"], kinds)).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("says nothing when a provider answers 429", async () => {
    fetch.mockImplementation(async () => new Response("", { status: 429 }));
    expect(await headlines(db, ["NVDA"], kinds)).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("the scheduled job fetches what players watch, and players then only read", async () => {
    fetch.mockImplementation(async (u) => json(u.includes("crypto") ? [row(5, "Bitcoin climbs")] : [row(1, "Nvidia ships a chip")]));
    expect(await refreshWatched(db, kinds)).toBe(0); // nobody watches anything yet
    expect(fetch).not.toHaveBeenCalled();
    await pg.exec("insert into news_watch values ('NVDA', now()), ('BTC', now()), ('GONE', now()), ('SOL', now() - interval '1 hour')");
    expect(await refreshWatched(db, kinds)).toBe(2);
    expect([asked("company-news"), asked("category=crypto")]).toEqual([1, 1]);
    fetch.mockClear();
    expect((await headlines(db, ["NVDA", "BTC"], kinds)).map((h) => h.symbol).sort()).toEqual(["BTC", "NVDA"]);
    expect(fetch).not.toHaveBeenCalled();
    expect(await pg.query("select symbol from news_watch order by 1")).toMatchObject({ rows: [{ symbol: "BTC" }, { symbol: "GONE" }, { symbol: "NVDA" }] });
  });

  it("updates a watched market's time, and gives the last calls to the most recently asked", async () => {
    await headlines(db, ["NVDA"], kinds);
    await pg.exec("update news_watch set last_asked_at = now() - interval '30 seconds'");
    await headlines(db, ["NVDA"], kinds);
    expect((await pg.query<{ fresh: boolean }>("select last_asked_at > now() - interval '5 seconds' fresh from news_watch")).rows).toEqual([{ fresh: true }]);
    const more = new Map(kinds).set("AAPL", "equity").set("MSFT", "equity");
    await pg.exec("delete from news_fetch_log; insert into news_fetch_log select 'X' || g, 'finnhub_company', now(), 'ok' from generate_series(1, 49) g");
    await pg.exec("delete from news_watch; insert into news_watch values ('AAPL', now() - interval '5 minutes'), ('MSFT', now())");
    fetch.mockClear().mockImplementation(async () => json([]));
    await refreshWatched(db, more);
    expect(fetch.mock.calls.filter(([u]) => u.includes("finnhub")).map(([u]) => new URL(u).searchParams.get("symbol"))).toEqual(["MSFT"]);
  });

  it("keeps company news only when it names the company", async () => {
    const ant = namesOf("ANT", "Anthropic");
    expect(mentions("Anthropic Overtakes Tesla, Hitting $1.7 Trillion Market Cap", "ANT", ant)).toBe(true);
    expect(mentions("AI and Quantum Are on a Collision Course. Anthropic’s research highlights the risks", "ANT", ant)).toBe(true);
    expect(mentions("Bitcoin dives below $50K for first time in two years", "ANT", ant)).toBe(false);
    expect(mentions("Tesla’s Annual Meeting Proved It Needs a SpaceX Bailout", "ANT", ant)).toBe(false);
    expect(mentions("A giant leap for ants", "ANT", ant)).toBe(false);
    expect(mentions("A New Strategy For Retirement", "MSTR", namesOf("MSTR", "Strategy"))).toBe(false);
    expect(mentions("MicroStrategy buys more bitcoin", "MSTR", namesOf("MSTR", "Strategy"))).toBe(true);
    expect(mentions("Texas Weather Hits Farms", "TXN", namesOf("TXN", "Texas Instruments"))).toBe(false);
    expect(namesOf("CRWD", "CrowdStrike Holdings")).toEqual(["CrowdStrike"]);
    fetch.mockImplementation(async () => json([row(1, "Anthropic ships a model"), row(2, "Bitcoin crashes below $50K")]));
    expect((await headlines(db, ["ANT"], new Map([["ANT", "equity"]]), Date.now(), new Map([["ANT", "Anthropic"]]))).map((h) => h.headline)).toEqual(["Anthropic ships a model"]);
  });

  it("needs a whole word, in capitals for a ticker", () => {
    expect(coinsIn("Consolation for SOLAR firms, sol", ["SOL"])).toEqual([]);
    expect(coinsIn("SOL, kPEPE's rival PEPE and Ether", ["SOL", "kPEPE", "ETH", "BTC"])).toEqual(["SOL", "kPEPE", "ETH"]);
  });

  it("drops links that are not https and cuts long summaries", () => {
    const i = { id: "1", symbol: "X", headline: "A", summary: "b".repeat(400), url: "https://a.example", source: "S", at: 1 };
    expect(tidy([i, { ...i, url: "javascript:alert(1)", headline: "B" }])).toMatchObject([{ headline: "A", summary: `${"b".repeat(159)}…` }]);
  });
});
