"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, FileText, ListOrdered, Wrench } from "lucide-react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconHunt,
  IconLiquidation,
} from "@/components/icons";
import { readSidebarCollapsed, writeSidebarCollapsed } from "@/lib/sidebar";

/**
 * Left sidebar — sized to read at a glance, ChatGPT reference proportions.
 * (Esta 2026-12-07 17:37: "You're yet to fix sidebar look. I mean list
 * size. See the chatgpt reference again." — the earlier 168px / 12px rail
 * never actually landed as readable. Reference: ~230px rail, 52px nav
 * rows, 16px semibold labels, 22px icons, big logo lockup, generous
 * padding. Hunter / Top Whales / Betting Floor / Position Reports /
 * Stats are real routes; Tools is
 * greyed out for later (same convention as DESK's Watchlist + Activity).
 * No fake wallet address, no invented counts. No whale tail anywhere.)
 *
 * Collapse (Esta 2026-12-07 20:11): a quiet toggle at the bottom shrinks
 * the rail to an icons-only 72px strip. The choice persists in
 * localStorage ("ratio:sidebar-collapsed"). The server renders expanded
 * and the stored state is applied in a layout effect — before paint, so
 * no hydration mismatch and no layout flash.
 */

// Layout effect on the client (runs before paint), plain effect on the
// server (where layout effects do nothing) — avoids the SSR warning.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const NAV = [
  { href: "/", label: "Hunter", icon: IconHunt },
  { href: "/top-whales", label: "Top Whales", icon: ListOrdered },
  { href: "/market", label: "Betting Floor", icon: IconLiquidation },
  { href: "/hunt", label: "Position Reports", icon: FileText },
  { href: "/stats", label: "Stats", icon: BarChart3 },
  { href: "/how-it-works", label: "How it works", icon: BookOpen },
];

export default function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  useIsomorphicLayoutEffect(() => {
    setCollapsed(readSidebarCollapsed());
  }, []);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsed(next);
      return next;
    });
  };

  return (
    <aside
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-ink py-5 transition-[width] duration-200 md:flex ${
        collapsed ? "w-[72px] px-2" : "w-[230px] px-4"
      }`}
    >
      {/*
        Final logo — ChatGPT production package, Pressure Mark refinement B
        (public/ratio-logo-dark.svg, dark-background lockup, tile stripped so
        it sits directly on the app's Obsidian). Clear space: the px-4/py-5
        padding here is well over the rule (≥ the central orange bar's width).
        Never stretch, skew, rotate, or add effects to the mark.
        Collapsed: the standalone symbol only (public/ratio-symbol-dark.svg).
      */}
      <Link
        href="/"
        className={`flex items-center py-1 ${collapsed ? "justify-center px-0" : "px-1"}`}
        aria-label="Ratio — home"
      >
        {collapsed ? (
          <img src="/ratio-symbol-dark.svg" alt="Ratio" className="h-10 w-10" />
        ) : (
          <img src="/ratio-logo-dark.svg" alt="Ratio" className="h-10 w-auto" />
        )}
      </Link>
      <nav className="mt-8 space-y-2" aria-label="Primary">
        {!collapsed && (
          <p className="px-3.5 pb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-dim" aria-hidden>
            Navigate
          </p>
        )}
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
              aria-label={label}
              title={collapsed ? label : undefined}
              className={`flex items-center gap-3 rounded-xl py-3.5 text-[16px] font-semibold ${
                collapsed ? "justify-center px-0" : "px-3.5"
              } ${
                active ? "border border-eruption/40 bg-panel2 text-bone shadow-card" : "border border-transparent text-dim hover:bg-panel hover:text-bone"
              }`}
            >
              <Icon className="h-[22px] w-[22px] shrink-0" />
              {!collapsed && label}
            </Link>
          );
        })}
        <span
          className={`flex cursor-not-allowed items-center gap-3 rounded-xl border border-transparent py-3.5 text-[16px] font-semibold text-dim/50 ${
            collapsed ? "justify-center px-0" : "px-3.5"
          }`}
          title={collapsed ? "Tools — coming later" : "Coming later"}
          aria-label="Tools — coming later"
        >
          <Wrench className="h-[22px] w-[22px] shrink-0" aria-hidden />
          {!collapsed && (
            <>
              Tools
              <span className="ml-auto font-mono text-[11px]">soon</span>
            </>
          )}
        </span>
      </nav>
      <div className="mt-auto space-y-3">
        {!collapsed && (
          <>
            <div className="rounded-lg border border-line bg-panel p-4 shadow-card">
              <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-molten" aria-hidden>
                Ratio Terminal
              </p>
              <p className="mt-2 text-[15px] font-bold leading-snug text-bone">Track. Predict. Profit.</p>
              <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
                Bet on the whale closest to rekt — ranked live, closest first.
              </p>
            </div>
            <p className="flex items-center gap-2 px-1 font-mono text-[11px] uppercase tracking-wider text-dim">
              <span className="inline-block h-2 w-2 rounded-full bg-molten" aria-hidden />
              Live on Phoenix + Jupiter
            </p>
          </>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`flex items-center gap-2 rounded-xl border border-transparent py-2.5 font-mono text-[12px] text-dim hover:bg-panel hover:text-bone ${
            collapsed ? "justify-center px-0" : "px-3.5"
          }`}
        >
          {collapsed ? (
            <IconChevronRight className="h-[18px] w-[18px] shrink-0" />
          ) : (
            <>
              <IconChevronLeft className="h-[18px] w-[18px] shrink-0" />
              Collapse
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
