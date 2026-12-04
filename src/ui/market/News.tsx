"use client";

// The Chief's news: a messenger unrolls a short report above the bottom bar. Read only (SPEC-UPDATE-2.md, Market Day v15).

import { useEffect, useState } from "react";
import { PLACES } from "@/game/farms";
import type { NewsItem } from "@/game/news";
import { CARD_MS, dismissNews, newsStore, setNews, startNews, useNews, type NewsSettings } from "@/store/newsStore";
import { uiStore } from "@/store/uiStore";
import { pickFarm } from "./actions";
import { useNow } from "./farms";
import { dur } from "./format";

const KIND = { village: "Village report", calendar: "Calendar", headline: "Headline" } as const;
const about = (n: NewsItem) => (n.farm ? `${PLACES[n.farm].name}${n.symbol ? ` · ${n.symbol}` : ""}` : "The kingdom");

/** The space the bottom bar takes, so the card sits above it. */
function useAboveBar(on: boolean) {
  const [bottom, setBottom] = useState(16);
  useEffect(() => {
    if (!on) return;
    const measure = () => {
      const tops = [...document.querySelectorAll("[data-hudb]")].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => window.innerHeight - r.top);
      setBottom(Math.min(Math.max(8, ...tops) + 10, window.innerHeight - 260));
    };
    measure();
    const id = setInterval(measure, 500);
    return () => clearInterval(id);
  }, [on]);
  return bottom;
}

const Rod = () => (
  <span className="relative z-[1] -my-3 flex w-5 flex-none flex-col items-center" aria-hidden>
    <span className="h-3 w-5 rounded-[5px] border-[3px] border-[#161c2e] bg-[#c8922a]" />
    <span className="w-3.5 flex-1 border-x-[3px] border-[#161c2e] bg-[#935c33]" />
    <span className="h-3 w-5 rounded-[5px] border-[3px] border-[#161c2e] bg-[#c8922a]" />
  </span>
);

export function NewsCard() {
  useEffect(startNews, []);
  const card = useNews((s) => s.card), blocked = useNews((s) => s.blocked), bottom = useAboveBar(!!card), now = useNow(30_000);
  if (!card || blocked) return null;
  const hold = (held: boolean) => () => newsStore.setState({ held });
  const btn = "min-h-11 flex-1 px-2 text-sm font-bold";
  return (
    <div key={card.id} role="status" className="absolute inset-x-2 z-[4] mx-auto flex max-w-[516px] items-end" style={{ bottom }} onPointerEnter={hold(true)} onPointerLeave={hold(false)} onFocus={hold(true)} onBlur={hold(false)}>
      <div className="-mr-1.5 flex w-20 flex-none flex-col items-center min-[480px]:w-24" aria-hidden>
        <div className="relative h-24 w-full overflow-hidden">
          <div className="messenger absolute left-1/2 top-[-13px] h-40 w-40 -translate-x-1/2" style={{ backgroundImage: "url(/assets/ts/pY.webp)", backgroundSize: "960px auto", imageRendering: "pixelated" }} />
        </div>
        <span className="md-label bg-[#161c2e] px-1.5 py-0.5 text-[10px] text-[#fff6e3]">Messenger</span>
      </div>
      <div className="mb-6 flex min-w-0 flex-1 items-stretch">
        <Rod />
        <div className="unroll min-w-0 flex-1 border-y-[3px] border-[#161c2e] bg-[#f4e6bf]">
          <div className="flex flex-col gap-1 px-3 pt-2.5 leading-tight">
            <div className="flex items-baseline justify-between gap-2">
              <span className="md-label whitespace-nowrap text-[11px] text-[#9a3326]">{KIND[card.kind]}</span>
              <span className="truncate text-[11px] text-[#5f5140]">{about(card)}</span>
            </div>
            <p className="text-[15px] font-semibold">{card.line}</p>
            {card.story && (
              <>
                <p className="text-base font-bold">{card.story.headline}</p>
                {card.story.summary && <p className="text-xs text-[#4e4232]">{card.story.summary}</p>}
                <p className="text-[11px] text-[#5f5140]">
                  {card.story.source}
                  {now > 0 && ` · ${dur(now - card.story.at)} ago`}
                </p>
              </>
            )}
            <div className="mt-1.5 flex gap-1.5">
              {card.story && (
                <a className={`md-btn flex items-center justify-center ${btn}`} href={card.story.url} target="_blank" rel="noopener noreferrer" onClick={() => dismissNews("link")}>
                  Read
                </a>
              )}
              {card.farm && (
                <button
                  className={`md-btn ${btn}`}
                  onClick={() => {
                    dismissNews("farm");
                    pickFarm(card.farm!);
                  }}
                >
                  Open farm
                </button>
              )}
              <button className={`md-btn ${btn}`} onClick={() => dismissNews("skipped")}>
                Skip
              </button>
            </div>
          </div>
          <div className="mt-2.5 h-1 bg-[#e6d3a6]" aria-hidden>
            <div className="h-full bg-[#9a3326] transition-[width] duration-1000 ease-linear" style={{ width: `${(card.left / CARD_MS) * 100}%` }} />
          </div>
        </div>
        <Rod />
      </div>
    </div>
  );
}

/** Newest first. */
export function NewsLog({ max = 50 }: { max?: number }) {
  const log = useNews((s) => s.log), now = useNow(30_000);
  if (!log.length) return <p className="border-[3px] border-dashed border-[#161c2e] bg-[#fff6e3] p-4 text-center text-[15px]">The messenger has brought nothing yet.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {log.slice(0, max).map((n) => (
        <li key={n.id} className="border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-2 leading-snug">
          <div className="text-xs text-[#5f5140]">
            {KIND[n.kind]} · {about(n)}
            {now > 0 && (now - n.at < 60_000 ? " · just now" : ` · ${dur(now - n.at)} ago`)}
          </div>
          <div className="text-[15px] font-medium">
            {n.line}{" "}
            {n.story && (
              <a className="underline" href={n.story.url} target="_blank" rel="noopener noreferrer">
                {n.story.headline} ({n.story.source})
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

const SWITCHES: [keyof NewsSettings, string, string][] = [
  ["all", "All news", "one switch for every kind"],
  ["village", "Village reports", "results you were not there to see"],
  ["calendar", "Calendar", "market hours, company reports and kingdom dates"],
  ["headline", "Headlines", "real stories about the markets on your signs"],
];

export function NewsSettingsPanel() {
  const settings = useNews((s) => s.settings), headlines = useNews((s) => s.headlines);
  return (
    <div className="flex flex-col gap-2 px-3.5 pb-4 pt-3">
      {SWITCHES.filter(([k]) => k !== "headline" || headlines).map(([k, name, sub]) => (
        <button key={k} role="switch" aria-checked={settings[k]} disabled={k !== "all" && !settings.all} onClick={() => setNews(k, !settings[k])} className="md-btn flex min-h-[54px] items-center justify-between gap-3 px-3 text-left">
          <span className="flex flex-col leading-tight">
            <span className="text-[15px] font-semibold">{name}</span>
            <span className="text-xs">{sub}</span>
          </span>
          <span className="md-label border-[3px] border-[#161c2e] px-2 py-0.5 text-xs" style={{ background: settings[k] ? "#7fd88f" : "#fff6e3" }}>
            {settings[k] ? "On" : "Off"}
          </span>
        </button>
      ))}
      <div className="mt-2 flex items-baseline justify-between">
        <span className="text-[17px] font-bold">Recent</span>
        <button className="text-sm underline" onClick={() => uiStore.setState({ sheet: null, hall: "news" })}>
          Messenger&apos;s log
        </button>
      </div>
      <NewsLog max={6} />
    </div>
  );
}
