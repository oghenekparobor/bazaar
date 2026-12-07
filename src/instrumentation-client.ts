// Runs in the browser before the game starts.
import { initBotId } from "botid/client/core";
import { createDefaultAuthorizationCache, createDefaultChainSelector, createDefaultWalletNotFoundHandler, registerMwa } from "@solana-mobile/wallet-standard-mobile";
import { SHELL_UA, surface } from "@/lib/surface";

surface(); // remembers ?shell=seeker before anything changes the address

// Vercel BotID: attaches its proof to the browser's calls to these routes. Each one checks it on the server (src/server/bot.ts).
// A route checked on the server must be listed here, or every caller, people included, is taken for a bot.
initBotId({
  protect: [
    { path: "/api/track", method: "POST" },
    { path: "/api/admin/nonce", method: "GET" },
    { path: "/api/admin/login", method: "POST" },
  ],
});

// Inside the Solana dApp Store app (SPEC-STORE.md) there are no wallet extensions, and the wallet adapter leaves out
// Mobile Wallet Adapter in any WebView. Registered here, it reaches the Seeker's own wallet or an installed wallet app.
// Only in the store app: phone browsers already get Mobile Wallet Adapter from the wallet adapter itself.
if (navigator.userAgent.includes(SHELL_UA))
  registerMwa({
    appIdentity: { name: "Bazaar", uri: window.location.origin, icon: "/icon.png" },
    authorizationCache: createDefaultAuthorizationCache(),
    chains: ["solana:mainnet"],
    chainSelector: createDefaultChainSelector(),
    onWalletNotFound: createDefaultWalletNotFoundHandler(),
  });
