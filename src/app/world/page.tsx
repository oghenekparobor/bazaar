import type { Metadata } from "next";
import { Pixelify_Sans, Silkscreen } from "next/font/google";
import { pageUrl } from "@/world/url";
import { Offline } from "@/ui/Offline";
import { WorldView } from "@/ui/world/WorldView";

export const metadata: Metadata = {
  title: "The open sea",
  description: "Every boat is a real trader's open trade on Phoenix. See how close each one is to the kraken, open any boat, and copy its market and side with your own settings.",
};

// The sea's lettering, as in the design: Pixelify Sans for text, Silkscreen for labels, flags and name boards.
const pixelify = Pixelify_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-pixelify" });
const silkscreen = Silkscreen({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-silkscreen" });

export default function WorldPage() {
  return (
    <>
      {/* The first page of the sea, asked for before the code has loaded. Same address as getPage() builds. */}
      <link rel="preload" as="fetch" crossOrigin="anonymous" href={pageUrl({ sort: "biggest" })} />
      <div className={`${pixelify.variable} ${silkscreen.variable}`}>
        <WorldView />
        <Offline />
      </div>
    </>
  );
}
