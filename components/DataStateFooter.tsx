"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { footerCopy, type BoardSource } from "@/lib/position";
import Badge from "@/components/ui/Badge";

/**
 * State-aware footer — ONE slim line, nothing more.
 * (Esta 2026-12-07: "space is too much in footer" — the old three-paragraph
 * block is gone; one line, small type, state-aware data label only.)
 * Reads the same /api/whales board the Hunter shows (60s server-side
 * cache) and states exactly one data state — live Phoenix / live Phoenix +
 * Jupiter Perps vs DEMO, never both claims at once.
 * On a Rekt Card (/hunt) the footer's state is the CARD's state, from the
 * URL's live flag — a DEMO card must never sit above a LIVE · PHOENIX
 * footer (visual review 2026-12-07 15:48).
 */
export default function DataStateFooter() {
  const pathname = usePathname();
  const [source, setSource] = useState<BoardSource>("unknown");

  useEffect(() => {
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (pathname === "/hunt") {
      const live = new URLSearchParams(window.location.search).get("live") === "1";
      if (alive) setSource(live ? "phoenix-live" : "demo");
      return () => {
        alive = false;
      };
    }
    fetch("/api/whales")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setSource(
          j.source === "phoenix-live"
            ? "phoenix-live"
            : j.source === "multi-venue-live"
              ? "multi-venue-live"
              : j.source === "demo"
                ? "demo"
                : "unknown",
        );
        // First load answers Phoenix-only while Jupiter is still scanning
        // (3–4 min background scan). Re-fetch once when it lands, like the
        // board does, or the footer sticks on LIVE · PHOENIX under a
        // Phoenix + Jupiter board.
        if (j.jupiterStatus === "scanning") {
          const t = setTimeout(() => {
            if (!alive) return;
            fetch("/api/whales")
              .then((r) => r.json())
              .then((j2) => {
                if (alive)
                  setSource(
                    j2.source === "multi-venue-live"
                      ? "multi-venue-live"
                      : j2.source === "phoenix-live"
                        ? "phoenix-live"
                        : j2.source === "demo"
                          ? "demo"
                          : "unknown",
                  );
              })
              .catch(() => {});
          }, 45000);
          timers.push(t);
        }
      })
      .catch(() => {
        if (alive) setSource("unknown");
      });
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
  }, [pathname]);

  const copy = footerCopy(source);
  // Terminal strip: one slim mono line. No credits anywhere in this
  // codebase (verified 2026-12-07: no "Built with" credit exists) and
  // none is added here — the footer states the data state only.
  return (
    <footer className="mt-4 border-t border-line pt-2.5 font-mono text-[10px] uppercase leading-snug tracking-wider text-dim">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-bold text-bone">Ratio</span>
        <span aria-hidden className="text-line">/</span>
        <span className="font-bold text-eruption">Devnet · mUSDC stakes, no real money</span>
        <span aria-hidden className="text-line">/</span>
        {source === "unknown" ? (
          <span className="inline-block h-3.5 w-16 animate-pulse rounded bg-line align-middle" role="status" aria-label="Checking data state" />
        ) : (
          <Badge tone={source === "demo" ? "demo" : "live"}>{copy.badge}</Badge>
        )}
        <span className="normal-case tracking-normal">
          {source === "unknown" ? "Checking whether the whale board is live Phoenix or demo…" : copy.text}
        </span>
      </p>
    </footer>
  );
}
