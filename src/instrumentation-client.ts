// Vercel BotID: attaches its proof to the browser's calls to these routes. Each one checks it on the server (src/server/bot.ts).
// A route checked on the server must be listed here, or every caller, people included, is taken for a bot.
import { initBotId } from "botid/client/core";

initBotId({
  protect: [
    { path: "/api/track", method: "POST" },
    { path: "/api/admin/nonce", method: "GET" },
    { path: "/api/admin/login", method: "POST" },
  ],
});
