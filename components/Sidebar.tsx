"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ListOrdered, Wrench } from "lucide-react";
import { IconHunt, IconLiquidation } from "@/components/icons";

/**
 * Left sidebar — sized to read at a glance, ChatGPT reference proportions.
 * (Esta 2026-12-07 17:37: "You're yet to fix sidebar look. I mean list
 * size. See the chatgpt reference again." — the earlier 168px / 12px rail
 * never actually landed as readable. Reference: ~230px rail, 52px nav
 * rows, 16px semibold labels, 22px icons, big logo lockup, generous
 * padding. Hunter / Top Whales / Betting Floor are real routes; Tools is
 * greyed out for later (same convention as DESK's Watchlist + Activity).
 * No fake wallet address, no invented counts. No whale tail anywhere.)
 */
const NAV = [
  { href: "/", label: "Hunter", icon: IconHunt },
  { href: "/top-whales", label: "Top Whales", icon: ListOrdered },
  { href: "/market", label: "Betting Floor", icon: IconLiquidation },
];

export default function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-screen w-[230px] shrink-0 flex-col border-r border-line bg-ink px-4 py-5 md:flex">
      {/*
        Final logo — ChatGPT production package, Pressure Mark refinement B
        (public/ratio-logo-dark.svg, dark-background lockup, tile stripped so
        it sits directly on the app's Obsidian). Clear space: the px-4/py-5
        padding here is well over the rule (≥ the central orange bar's width).
        Never stretch, skew, rotate, or add effects to the mark.
      */}
      <Link href="/" className="flex items-center px-1 py-1" aria-label="Ratio — home">
        <img src="/ratio-logo-dark.svg" alt="Ratio" className="h-10 w-auto" />
      </Link>
      <nav className="mt-8 space-y-2" aria-label="Primary">
        {NAV.map(({ href, label, icon: Icon }) => {
          // Top Whales is its own route now (/top-whales), not an anchor on
          // Hunter (Esta 2026-12-07 17:53). Each item is active only on its
          // own route; Hunter is active only on "/".
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-3.5 text-[16px] font-semibold ${
                active ? "border border-eruption/40 bg-panel2 text-bone shadow-card" : "border border-transparent text-dim hover:bg-panel hover:text-bone"
              }`}
            >
              <Icon className="h-[22px] w-[22px]" />
              {label}
            </Link>
          );
        })}
        <span className="flex cursor-not-allowed items-center gap-3 rounded-xl border border-transparent px-3.5 py-3.5 text-[16px] font-semibold text-dim/50" title="Coming later">
          <Wrench className="h-[22px] w-[22px]" aria-hidden />
          Tools
          <span className="ml-auto font-mono text-[11px]">soon</span>
        </span>
      </nav>
      <div className="mt-auto space-y-3">
        <div className="rounded-xl border border-line bg-panel p-4 shadow-card">
          <p className="text-[15px] font-bold leading-snug text-bone">Track. Predict. Profit.</p>
          <p className="mt-1 font-mono text-[13px] leading-relaxed text-dim">
            Bet on the whale closest to rekt — ranked live, closest first.
          </p>
        </div>
        <p className="flex items-center gap-2 px-1 font-mono text-[13px] text-dim">
          <span className="inline-block h-2 w-2 rounded-full bg-molten" aria-hidden />
          Live on Phoenix + Jupiter
        </p>
      </div>
    </aside>
  );
}
