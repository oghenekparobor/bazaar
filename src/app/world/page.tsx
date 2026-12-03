import type { Metadata } from "next";
import { GOODS } from "@/engine/types";
import { pageUrl } from "@/world/url";
import { WorldView } from "@/ui/world/WorldView";

export const metadata: Metadata = {
  title: "The World",
  description: "A map of real traders' open positions on Phoenix. Visit any farm, see its danger, and copy its market and side with your own settings.",
};

export default function WorldPage() {
  return (
    <>
      {/* The first page of the map, asked for before the code has loaded. Same address as getPage() builds. */}
      <link rel="preload" as="fetch" crossOrigin="anonymous" href={pageUrl({ sort: "biggest", goods: [...GOODS] })} />
      <WorldView />
    </>
  );
}
