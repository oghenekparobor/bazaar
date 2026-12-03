import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// SPEC-CORRECTION-1.md "Names in code": engines and maths use trading words; only game/ and ui/ use pictures.
const PICTURES = /\b(bears?|bulls?|fires?|fired|ablaze|flood\w*|gutters?|sandbags?|fences?|stations?|bees?|bandits?|goblins?|trolls?|rain|clouds?)\b/i;

describe("layer rule", () => {
  it.each(["src/engine", "src/records", "src/wallet", "src/analytics", "src/server"])("%s has no picture words", (path) => {
    const dir = join(process.cwd(), path);
    const hits = readdirSync(dir, { withFileTypes: true })
      .flatMap((f) => (f.isFile() ? [f.name] : []))
      .filter((f) => f !== "layers.test.ts")
      .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").map((l, i) => `${f}:${i + 1} ${l.trim()}`))
      .filter((l) => PICTURES.test(l.replace(/([a-z])([A-Z])/g, "$1 $2")));
    expect(hits).toEqual([]);
  });
});
