// Public site details for metadata, robots, sitemap and the manifest.

/** Canonical origin. NEXT_PUBLIC_SITE_URL wins; Vercel's production domain next; the current deploy last. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://bazaar-umber-one.vercel.app")
).replace(/\/$/, "");

export const SITE_NAME = "Bazaar · Market Day";
export const SITE_SHORT = "Market Day";
export const SITE_TITLE = "Bazaar · Market Day — trade Solana perps as a pixel farm";
export const SITE_DESCRIPTION =
  "Trade real Solana perpetual futures as a pixel-art village. Each farm is a live Phoenix market (SOL, BTC, ETH): fill crates to go long, empty them to go short, station bulls (stop-loss), set a shield (take-profit) and keep the bears off the farm (liquidation). Practice free with paper coins, or go Live with USDC.";
export const THEME = "#47aba9";

/** Where players write for support, data deletion and legal notices (terms, privacy, support pages and the store listing). */
export const SUPPORT_EMAIL = "robor.eminokanju@gmail.com";
/** Telegram handle for support, without the @. */
export const SUPPORT_TELEGRAM = "oghenekparob_r";
/** The date the terms and privacy policy last changed. */
export const LEGAL_UPDATED = "7 December 2026";
