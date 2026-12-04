import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/country/route";
import { cameFrom, deviceOf } from "./visitor";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/";

describe("what is known about a visitor", () => {
  it("names the browser, system and kind of device", () => {
    expect(deviceOf(`${MAC}537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`, false)).toEqual({ device_type: "computer", $os: "Mac OS X", $browser: "Chrome", $browser_version: 143 });
    expect(deviceOf(`${MAC}605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15`, true)).toMatchObject({ device_type: "tablet", $os: "iOS", $browser: "Safari" });
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.1 Mobile/15E148 Safari/604.1", true)).toMatchObject({ device_type: "phone", $os: "iOS", $browser: "Chrome" });
    expect(deviceOf("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", true)).toMatchObject({ device_type: "phone", $os: "Android" });
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", true)).toMatchObject({ device_type: "computer", $os: "Windows", $browser: "Microsoft Edge" });
    expect(deviceOf("something else", false)).toEqual({ device_type: "computer" });
  });
  it("keeps the other site's name and the campaign, never a full address or a wallet in the link", () => {
    expect(cameFrom("https://x.com/someone/status/1?secret=2", "?farm=7xKpWallet&utm_source=x", "www.bazaarr.fun")).toEqual({ $initial_referring_domain: "x.com", utm_source: "x" });
    expect(cameFrom("", "", "www.bazaarr.fun")).toEqual({ $initial_referring_domain: "$direct" });
    expect(cameFrom("https://www.bazaarr.fun/world", "", "www.bazaarr.fun")).toEqual({ $initial_referring_domain: "$direct" });
  });
  it("gives the country Vercel found, and nothing else", async () => {
    const ask = async (h: Record<string, string>) => (await GET(new Request("http://x/api/country", { headers: h }))).json();
    expect(await ask({ "x-vercel-ip-country": "NG", "x-real-ip": "1.2.3.4" })).toEqual({ country: "NG" });
    expect(await ask({})).toEqual({ country: null });
  });
});
