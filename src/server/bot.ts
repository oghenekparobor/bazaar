// Vercel BotID on the server. Only routes listed in src/instrumentation-client.ts may ask.
import "server-only";
import { checkBotId } from "botid/server";

/** True when BotID takes this request for a bot. Off Vercel (local play, tests) nothing is checked; if BotID fails, the request goes on to the rate limits. */
export async function isBot(): Promise<boolean> {
  if (!process.env.VERCEL) return false;
  try {
    return (await checkBotId()).isBot;
  } catch (e) {
    console.error("BotID:", e instanceof Error ? e.message : e);
    return false;
  }
}
