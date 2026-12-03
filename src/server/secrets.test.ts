import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Server-side settings never appear in code the browser can load (SPEC-ANALYTICS.md, "Privacy and security").
const SECRETS = /DATABASE_URL|HELIUS_API_KEY|HELIUS_RPC_URL|ADMIN_WALLETS|ADMIN_SESSION_SECRET|CRON_SECRET/;

describe("secrets", () => {
  it("stay in server code", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"));
    const hits = files.filter((f) => {
      const code = readFileSync(`src/${f}`, "utf8");
      const server = /^app\/api\/.*route\.ts$/.test(f) || /^import "server-only";$/m.test(code); // "server-only" fails the build when browser code imports the file
      return !server && SECRETS.test(code);
    });
    expect(files.length).toBeGreaterThan(50);
    expect(hits).toEqual([]);
    expect(readFileSync("src/server/db.ts", "utf8")).toMatch(/^import "server-only";$/m);
  });
});
