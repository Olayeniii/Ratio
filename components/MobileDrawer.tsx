"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, FileText, ListOrdered, X } from "lucide-react";
import { IconHunt, IconLiquidation } from "@/components/icons";

/**
 * Mobile burger drawer — the overflow menu for phones (Esta 2026-12-08
 * 03:24: "You could make one like DESK but not exactly. Burger? The
 * bottom one is good but more will cramp."). The bottom tab bar keeps
 * exactly its 5 tabs (Hunter / Leaderboard / Floor / Reports / Stats);
 * this drawer is the overflow for what the bar cannot fit — above all
 * "How it works" (/how-it-works), which lives only in the desktop
 * sidebar and is otherwise unreachable on phones.
 *
 * It is NOT a replacement for the tab bar and it does NOT duplicate the
 * sidebar: it is a slide-over from the left with the full nav, the same
 * 16px semibold / 22px icon typography and active-pill language as the
 * sidebar, in Ratio's flat Volcanic tokens (solid Obsidian panel,
 * hairline border, no gradients, no whale imagery). No "soon" /
 * placeholder items — only real routes. The "Tools" item was removed
 * (it was a "soon" placeholder) and must not come back.
 *
 * Behaviour: tapping a link navigates and closes; tapping the overlay
 * or the × closes; Escape closes; background scroll is locked while
 * open. Rendered only on mobile — the button that opens it is
 * md:hidden in TopBar, and the desktop sidebar already covers md+.
 */

const NAV = [
  { href: "/", label: "Hunter", icon: IconHunt },
  { href: "/top-whales", label: "Leaderboard", icon: ListOrdered },
  { href: "/market", label: "Betting Floor", icon: IconLiquidation },
  { href: "/hunt", label: "Position Reports", icon: FileText },
  { href: "/stats", label: "Stats", icon: BarChart3 },
];

export default function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();

  // Escape closes. Scroll is locked while the drawer is open so the
  // page behind it cannot move under the user's thumb.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const linkClass = (href: string) =>
    `flex items-center gap-3 rounded-xl py-3.5 text-[16px] font-semibold ${
      pathname === href
        ? "border border-eruption/40 bg-panel2 text-bone shadow-card"
        : "border border-transparent text-dim hover:bg-panel hover:text-bone"
    } px-3.5`;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/60 md:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        id="mobile-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col border-r border-line bg-ink px-4 py-5 md:hidden"
      >
        <div className="flex items-center justify-between">
          <Link href="/" onClick={onClose} aria-label="Ratio — home">
            <img src="/ratio-logo-dark.svg" alt="Ratio" className="h-10 w-auto" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex items-center justify-center rounded-lg border border-line bg-panel p-2 text-bone hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
          >
            <X className="h-[22px] w-[22px]" aria-hidden />
          </button>
        </div>
        <nav className="mt-8 space-y-2" aria-label="Primary">
          <p className="px-3.5 pb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-dim" aria-hidden>
            Navigate
          </p>
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={onClose}
              aria-current={pathname === href ? "page" : undefined}
              aria-label={label}
              className={linkClass(href)}
            >
              <Icon className="h-[22px] w-[22px] shrink-0" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-6">
          <p className="px-3.5 pb-1 font-mono text-[10px] font-bold uppercase tracking-widest text-dim" aria-hidden>
            Learn
          </p>
          <Link
            href="/how-it-works"
            onClick={onClose}
            aria-current={pathname === "/how-it-works" ? "page" : undefined}
            aria-label="How it works"
            className={linkClass("/how-it-works")}
          >
            <BookOpen className="h-[22px] w-[22px] shrink-0" aria-hidden />
            How it works
          </Link>
        </div>
        <p className="mt-auto flex items-center gap-2 px-1 pt-6 font-mono text-[11px] uppercase tracking-wider text-dim">
          <span className="inline-block h-2 w-2 rounded-full bg-molten" aria-hidden />
          Live on Phoenix + Jupiter
        </p>
      </div>
    </>
  );
}
