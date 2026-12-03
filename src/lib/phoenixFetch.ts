// Phoenix's public API takes about 7 requests at once, then about 1 a second, and answers 429 with retry-after past that.
// Every browser read goes through this one queue so a page load never loses data to the limit.

const BURST = 5, EVERY_MS = 900, TRIES = 4, TIMEOUT_MS = 15_000;

let tokens = BURST, last = 0, pausedUntil = 0, running = false;
const urgent: (() => void)[] = [], normal: (() => void)[] = [];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function run() {
  if (running) return;
  running = true;
  while (urgent.length || normal.length) {
    const now = Date.now();
    tokens = Math.min(BURST, tokens + (now - last) / EVERY_MS);
    last = now;
    if (now < pausedUntil) {
      // Nothing is saved up while waiting, or the next burst would be refused too.
      await sleep(pausedUntil - now);
      last = Date.now();
      tokens = 1;
    }
    else if (tokens < 1) await sleep((1 - tokens) * EVERY_MS);
    else {
      tokens -= 1;
      (urgent.shift() ?? normal.shift())!();
    }
  }
  running = false;
}

/** `priority: "high"` (something the player is waiting for) goes ahead of background reads. */
export async function phoenixFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  for (let i = 1; ; i++) {
    await new Promise<void>((go) => {
      (init?.priority === "high" ? urgent : normal).push(go);
      void run();
    });
    const res = await fetch(input, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
    if (res.status !== 429 || i >= TRIES) return res;
    const wait = Math.max(1, Number(res.headers.get("retry-after")) || 2) * 1000;
    pausedUntil = Math.max(pausedUntil, Date.now() + wait);
    tokens = 0;
  }
}
