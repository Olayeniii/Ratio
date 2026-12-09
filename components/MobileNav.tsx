"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FileText, ListOrdered, Wallet, Wrench } from "lucide-react";
import { IconHunt, IconLiquidation } from "@/components/icons";

/**
 * Mobile navigation — bottom tab bar, md:hidden.
 *
 * Why a tab bar, not a hamburger drawer: the app has five real routes
 * (Hunter / Top Whales / Betting Floor / Position Reports / Stats) and a
 * terminal wants them one tap away, thumb-reachable, always visible — the
 * same reason trading apps (Hyperliquid, Jupiter) use bottom tabs on
 * phones. A hamburger would hide the only navigation behind a second tap
 * and a drawer state. Flat Volcanic: solid Obsidian bar, top hairline,
 * active tab in bone + Amber icon with a flat Magma indicator — the
 * sidebar's active-pill language, adapted to a tab. No gradients.
 *
 * Five tabs fit because the labels are shortened on mobile ("Top Whales"
 * → "Leaderboard", "Betting Floor" → "Floor", "Position Reports" →
 * "Reports"); the full name stays in each tab's aria-label. Content
 * bottom padding lives in app/layout.tsx (pb-24 below md) so the fixed
 * bar never covers the footer. Tools joined as a sixth tab 2026-12-08.
 * My Bets joined as a seventh tab 2026-12-09 ("Bets") — seven narrow
 * tabs still fit at 360px because every label is one short word.
 */

const TABS = [
  { href: "/", label: "Hunter", shortLabel: "Hunter", icon: IconHunt },
  { href: "/top-whales", label: "Top Whales leaderboard", shortLabel: "Leaderboard", icon: ListOrdered },
  { href: "/market", label: "Betting Floor", shortLabel: "Floor", icon: IconLiquidation },
  { href: "/my-bets", label: "My bets", shortLabel: "Bets", icon: Wallet },
  { href: "/hunt", label: "Position Reports", shortLabel: "Reports", icon: FileText },
  { href: "/stats", label: "Stats", shortLabel: "Stats", icon: BarChart3 },
  { href: "/tools", label: "Tools", shortLabel: "Tools", icon: Wrench },
];

export default function MobileNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="grid grid-cols-7">
        {TABS.map(({ href, label, shortLabel, icon: Icon }) => {
          const active = pathname === href || (href === "/tools" && pathname.startsWith("/tools/"));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              aria-label={label}
              className={`relative flex min-w-0 flex-col items-center gap-1 py-2.5 font-mono text-[10px] font-bold uppercase tracking-wide ${
                active ? "text-bone" : "text-dim hover:text-bone"
              }`}
            >
              {active && (
                <span aria-hidden className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-eruption" />
              )}
              <Icon className={`h-[22px] w-[22px] ${active ? "text-molten" : ""}`} />
              <span className="truncate">{shortLabel}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
