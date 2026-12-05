import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoenix } from "./reads";

const ok = () => new Response('{"a":1}'), status = (s: number) => new Response("", { status: s });

describe("server reads", () => {
  const fetch = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetch.mockReset());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const ask = async () => {
    const p = phoenix("/x?y=1").catch((e: Error) => e.message);
    await vi.runAllTimersAsync();
    return p;
  };

  it("tries again after a busy server and a dropped connection", async () => {
    fetch.mockResolvedValueOnce(status(503)).mockRejectedValueOnce(new Error("reset")).mockResolvedValueOnce(ok());
    expect(await ask()).toEqual({ a: 1 });
  });

  it("gives up after three tries, and at once when asking again cannot help", async () => {
    fetch.mockImplementation(async () => status(429));
    expect(await ask()).toBe("Phoenix /x failed (HTTP 429).");
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mockReset().mockResolvedValue(status(404));
    expect(await ask()).toBe("Phoenix /x failed (HTTP 404).");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
