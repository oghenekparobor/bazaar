// Admin sign-in (SPEC-ANALYTICS.md): a signed message proves control of a wallet on ADMIN_WALLETS. Checked here, never in the browser.
import "server-only";
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import type { Db } from "./db";
import { decode58 } from "./track";

const NONCE_MS = 5 * 60_000;
export const SESSION_MS = 12 * 3_600_000;
export const COOKIE = "bazaar_admin";

const isAdmin = (wallet: string) => (process.env.ADMIN_WALLETS ?? "").split(",").some((w) => w.trim() === wallet);

const message = (site: string, wallet: string, nonce: string, issued: Date) =>
  [
    "Bazaar admin sign-in",
    `Site: ${site}`,
    `Wallet: ${wallet}`,
    `Code: ${nonce}`,
    `Issued: ${issued.toISOString()}`,
    "This signs you in to the Bazaar admin page. It is not a transaction and costs nothing.",
  ].join("\n");

/** A one-time code for this wallet, and the message to sign. Any wallet gets one: the answer never says who is an admin. */
export async function newNonce(db: Db, site: string, wallet: string, now = Date.now()) {
  const nonce = randomBytes(16).toString("hex"), expires = new Date(now + NONCE_MS);
  await db.query("delete from admin_nonces where expires_at < $1", [new Date(now - 86_400_000)]);
  await db.query("insert into admin_nonces (nonce, wallet, expires_at) values ($1, $2, $3)", [nonce, wallet, expires]);
  return { nonce, message: message(site, wallet, nonce, new Date(now)) };
}

const ED25519_DER = Buffer.from("302a300506032b6570032100", "hex");
function signedBy(wallet: string, text: string, signature: string): boolean {
  const key = decode58(wallet, 32), sig = Buffer.from(signature, "base64");
  if (!key || sig.length !== 64) return false;
  try {
    return verify(null, Buffer.from(text), createPublicKey({ key: Buffer.concat([ED25519_DER, key]), format: "der", type: "spki" }), sig);
  } catch {
    return false;
  }
}

/** "ok", "no", or "paused" after five refusals in ten minutes. Only attempts the wallet really signed count, so nobody can lock an admin out. */
export async function login(db: Db, site: string, wallet: string, nonce: string, signature: string, now = Date.now()): Promise<"ok" | "no" | "paused"> {
  // One statement, so a code works once even when two requests race.
  const { rows } = await db.query<{ expires_at: Date }>("update admin_nonces set used = true where nonce = $1 and wallet = $2 and not used and expires_at > $3 returning expires_at", [nonce, wallet, new Date(now)]);
  if (!rows.length) return "no";
  const signed = signedBy(wallet, message(site, wallet, nonce, new Date(rows[0].expires_at.getTime() - NONCE_MS)), signature);
  const tries = await db.query<{ at: Date }>("select at from admin_logins where wallet = $1 and signed and not ok and at > $2 order by at desc", [wallet, new Date(now - 70 * 60_000)]);
  const at = tries.rows.map((r) => r.at.getTime());
  if (at.some((t, i) => i + 4 < at.length && t - at[i + 4] < 10 * 60_000 && now - t < 3_600_000)) return "paused";
  const ok = signed && isAdmin(wallet);
  await db.query("insert into admin_logins (wallet, ok, signed, at) values ($1, $2, $3, $4)", [wallet, ok, signed, new Date(now)]);
  return ok ? "ok" : "no";
}

const seal = (text: string) => createHmac("sha256", process.env.ADMIN_SESSION_SECRET!).update(text).digest("hex");
const ready = () => (process.env.ADMIN_SESSION_SECRET ?? "").length >= 32;

export function newSession(wallet: string, now = Date.now()): string {
  if (!ready()) throw new Error("ADMIN_SESSION_SECRET is missing or shorter than 32 characters.");
  const body = `${wallet}.${now + SESSION_MS}`;
  return `${body}.${seal(body)}`;
}

/** The admin behind this cookie, or null. A wallet taken off the list is out at once. */
export function sessionWallet(token: string | undefined, now = Date.now()): string | null {
  const [wallet, expires, mark] = (token ?? "").split(".");
  if (!ready() || !mark) return null;
  const want = Buffer.from(seal(`${wallet}.${expires}`)), got = Buffer.from(mark);
  return want.length === got.length && timingSafeEqual(want, got) && Number(expires) > now && isAdmin(wallet) ? wallet : null;
}
