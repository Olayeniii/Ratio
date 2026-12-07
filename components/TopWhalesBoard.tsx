"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import { IconHunt } from "@/components/icons";
import { distancePct, truncAddress, type Side } from "@/lib/liquidation";
import { takeTopWhales } from "@/lib/whales";
import { pluralize, snapshotLabel } from "@/lib/position";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Stat from "@/components/ui/Stat";
import { WhaleRowSkeleton } from "@/components/ui/Skeleton";

/** Position size, unmissable: full dollars under $1M, $X.XXM above. */
export function formatPositionSize(sizeUsd: number): string {
  const abs = Math.abs(sizeUsd);
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`;
  return `$${Math.round(abs).toLocaleString("en-US")}`;
}

type BoardSort = "distance" | "size";

/**
 * The Top Whales board — live hunt across two venues (Phoenix + Jupiter
 * Perps), SOL + BTC + ETH.
 * SOL rows lead (closest to rekt) because the market settles on SOL only —
 * those rows open a Rekt Card. BTC/ETH rows are a live leaderboard, labelled
 * by market and venue, and are not bettable: the Rekt Card prices off SOL.
 * Sort control: "Closest to rekt" (SOL first, then the other markets, each
 * closest first) or "Largest position" (biggest |position value| first).
 * Leverage is derived from entry/liquidation (est.); liquidation is the
 * venue's live cross-margin estimate — for Jupiter rows it is derived from
 * entry/collateral/size (0.06% close fee; borrow fees excluded — est.).
 */

export interface Whale {
  walletAddress: string;
  label: string;
  symbol: string;
  side: Side;
  leverage: number;
  entry: number;
  liquidation: number;
  sizeUsd: number;
  distancePct?: number;
  /** Which venue the position was read from — shown as a badge per row. */
  venue?: "phoenix" | "jupiter";
  demo: boolean;
}

export interface Board {
  source: string;
  markPrice: number | null;
  markSource: string | null;
  markNote: string;
  whales: Whale[];
  huntNote?: string;
  hunt?: { scannedFills: number; scannedTraders: number; skippedNoLiq: number };
  perSymbol?: Record<string, { fills: number; traders: number; positions: number }>;
  jupiterStatus?: "ready" | "scanning" | "unavailable";
  jupiter?: {
    positions: number;
    scannedPositions: number;
    openPositions: number;
    skippedClosed: number;
    perSymbol: Record<string, { scanned: number; open: number; topSizeUsd: number; error?: string }>;
    error?: string;
  } | null;
  checkedAt: string;
}

interface TopWhalesBoardProps {
  board: Board | null;
  boardError: string | null;
  mark: number | null;
  onRetry: () => void;
  onHuntWhale: (w: Whale) => void;
  /** Preview mode: show only the first `limit` rows (Hunter shows 3). */
  limit?: number;
  /** Preview mode: "View all →" link under the list (Hunter → /top-whales). */
  viewAllHref?: string;
}

/**
 * The Top Whales board — live hunt across two venues (Phoenix + Jupiter
 * Perps), ranked closest to rekt first.
 * Shared by the Hunter right rail's data and the standalone /top-whales
 * screen (Esta 2026-12-07 17:53: Top Whales was only an anchor section on
 * Hunter, so the sidebar never showed it as its own screen). Same data
 * source and labels everywhere; LIVE/DEMO state is stated on the board,
 * never implied. Leverage is derived from entry/liquidation (est.);
 * liquidation is the venue's live cross-margin estimate (Jupiter rows:
 * derived from entry/collateral/size — est.).
 */
export default function TopWhalesBoard({ board, boardError, mark, onRetry, onHuntWhale, limit, viewAllHref }: TopWhalesBoardProps) {
  const [sort, setSort] = useState<BoardSort>("distance");
  const whales = useMemo(() => {
    if (!board) return [];
    const rows = board.whales.map((w) => ({
      ...w,
      d: w.distancePct !== undefined ? w.distancePct : mark !== null ? distancePct(mark, w.liquidation, w.side) : null,
    }));
    const sorted = sort === "size"
      ? [...rows].sort((a, b) => Math.abs(b.sizeUsd) - Math.abs(a.sizeUsd))
      : (() => {
          // Closest to rekt, SOL first — the market settles on SOL only.
          const byD = (a: (typeof rows)[number], b: (typeof rows)[number]) => (a.d ?? Infinity) - (b.d ?? Infinity);
          return [...rows.filter((w) => w.symbol === "SOL").sort(byD), ...rows.filter((w) => w.symbol !== "SOL").sort(byD)];
        })();
    // Preview mode (Hunter): top `limit` only; the full board lives on /top-whales.
    return takeTopWhales(sorted, limit);
  }, [board, mark, sort, limit]);
  const perSymbolLine = board?.perSymbol
    ? Object.entries(board.perSymbol)
        .map(([s, v]) => `${s} ${v.fills} fills`)
        .join(" · ")
    : null;
  const jupiterLine = board
    ? board.jupiterStatus === "scanning"
      ? "Jupiter Perps scan running…"
      : board.jupiter && board.jupiterStatus === "ready"
        ? `Jupiter: ${board.jupiter.scannedPositions.toLocaleString("en-US")} Position accounts, ${board.jupiter.openPositions.toLocaleString("en-US")} open, ${board.jupiter.positions} on board`
        : board.jupiterStatus === "unavailable"
          ? "Jupiter Perps returned nothing usable"
          : null
    : null;
  return (
    <section aria-label="Top whales" className="mt-6 scroll-mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider">
          <IconHunt className="h-4 w-4 text-eruption" />
          Top Whales
        </h2>
        <span className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-dim">
            {board ? (
              `${board.whales.length} ${pluralize(board.whales.length, "wallet")}`
            ) : (
              <span className="inline-block h-3 w-32 animate-pulse rounded bg-line align-middle" role="status" aria-label="Loading whale count" />
            )}
          </span>
          <span className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Sort whales">
            <button
              type="button"
              onClick={() => setSort("distance")}
              aria-pressed={sort === "distance"}
              className={`px-2.5 py-1 font-mono text-[11px] ${sort === "distance" ? "bg-eruption font-bold text-white" : "text-dim hover:text-bone"}`}
            >
              Closest to rekt
            </button>
            <button
              type="button"
              onClick={() => setSort("size")}
              aria-pressed={sort === "size"}
              className={`px-2.5 py-1 font-mono text-[11px] ${sort === "size" ? "bg-eruption font-bold text-white" : "text-dim hover:text-bone"}`}
            >
              Largest position
            </button>
          </span>
        </span>
      </div>
      {board && (
        <p className="mt-1 font-mono text-[11px] text-dim">
          SOL mark {mark !== null ? `$${mark.toFixed(2)}` : "—"} · {snapshotLabel(board.checkedAt)}
          {board.hunt && <> · Phoenix: scanned {board.hunt.scannedFills} fills, {board.hunt.scannedTraders} traders</>}
          {perSymbolLine && <> ({perSymbolLine})</>}
          {jupiterLine && <> · {jupiterLine}</>}
        </p>
      )}
      {board && (board.source === "phoenix-live" || board.source === "multi-venue-live") && (
        <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
          <Badge tone="live">LIVE</Badge>{" "}
          {board.source === "multi-venue-live" ? (
            <>
              Real open positions from Phoenix Rise and Jupiter Perps. Phoenix: paged fills → trader
              state. Jupiter: on-chain Position accounts, liquidation derived from entry/collateral/size
              (0.06% close fee; borrow fees excluded — estimate). Leverage is derived from
              entry/liquidation (est.). SOL rows open a Rekt Card — the market settles on SOL;
              BTC/ETH rows are a live leaderboard only.
            </>
          ) : (
            <>
              Real open positions from Phoenix Rise (paged fills → trader state, SOL + BTC + ETH).
              Liquidation price is Phoenix&apos;s live cross-margin estimate — it moves; the market
              snapshots it at creation. Leverage is derived from entry/liquidation (est.). SOL rows
              open a Rekt Card — the market settles on SOL; BTC/ETH rows are a live leaderboard only.
              {board.jupiterStatus === "scanning" && " Jupiter Perps scan still running — board is Phoenix only for now."}
              {board.jupiterStatus === "unavailable" && " Jupiter Perps scan returned nothing usable — board is Phoenix only."}
            </>
          )}
        </p>
      )}
      {board && board.source === "demo" && (
        <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
          <Badge tone="demo">DEMO</Badge>{" "}
          Simulated positions — the real hunt found nothing rankable right now.
          Entry/liquidation are computed from the live SOL price.
          {board.huntNote && <> {board.huntNote}</>}
        </p>
      )}
      {boardError && (
        <div role="alert" className="mt-3 rounded-xl border border-line bg-panel p-3 shadow-card">
          <p className="font-mono text-[12px] text-lava">{boardError}</p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
            The whale hunt could not be reached. Your manual hunt still works once the live SOL price loads.
          </p>
          <Button size="sm" variant="secondary" onClick={onRetry} className="mt-2">
            Retry the hunt
          </Button>
        </div>
      )}
      {!board && !boardError && (
        <div className="mt-3 space-y-2">
          {[0, 1, 2].map((i) => (
            <WhaleRowSkeleton key={i} />
          ))}
        </div>
      )}
      <ul className="mt-3 space-y-2">
        {whales.map((w) => {
          const d = w.d;
          const danger = d !== null && d < 5;
          const bettable = w.symbol === "SOL" || w.demo;
          const row = (
            <>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[13px] font-bold text-bone">{truncAddress(w.walletAddress)}</span>
                {w.demo ? <Badge tone="demo">DEMO</Badge> : <Badge tone="live">LIVE</Badge>}
                <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] font-bold text-ash">{w.symbol}</span>
                {!w.demo && w.venue && (
                  <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-dim">
                    {w.venue === "jupiter" ? "Jupiter" : "Phoenix"}
                  </span>
                )}
                {!bettable && <Badge tone="demo">LEADERBOARD ONLY</Badge>}
                <span className={`flex items-center gap-1 font-mono text-[11px] ${w.side === "long" ? "text-molten" : "text-lava"}`}>
                  {w.side === "long" ? <TrendingUp className="h-3 w-3" aria-hidden /> : <TrendingDown className="h-3 w-3" aria-hidden />}
                  {w.side === "long" ? "LONG" : "SHORT"}
                </span>
                <span className="ml-auto font-mono text-[13px] font-bold text-bone">{formatPositionSize(w.sizeUsd)} <span className="text-[11px] font-normal text-dim">position</span></span>
              </span>
              <span className="mt-3 grid grid-cols-3 gap-3">
                <Stat label="Leverage" value={<>{w.leverage}x <span className="text-[11px] font-medium text-dim">est.</span></>} />
                <Stat
                  label="Liquidation"
                  value={
                    !w.demo && w.venue === "jupiter" ? (
                      <>
                        ${w.liquidation.toFixed(2)} <span className="text-[11px] font-medium text-dim">est.</span>
                      </>
                    ) : (
                      `$${w.liquidation.toFixed(2)}`
                    )
                  }
                  valueClassName="text-lava"
                />
                <Stat label="Distance to liq" value={d !== null ? `${d.toFixed(1)}%` : "—"} />
              </span>
              <span className="mt-3 block h-2.5 w-full overflow-hidden rounded-full bg-line">
                <span
                  className={`block h-2.5 volcanic-heat ${danger ? "liq-danger" : ""}`}
                  style={{ width: `${d !== null ? 100 - d : 0}%` }}
                />
              </span>
              <span className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-dim">
                <span>{d !== null ? `${d.toFixed(1)}% to liquidation` : "—"}</span>
                {bettable ? (
                  <span className="flex items-center gap-1 text-ash">
                    Open Rekt Card <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                ) : (
                  <span>Market settles on SOL — this row is a live leaderboard entry</span>
                )}
              </span>
            </>
          );
          return (
            <li key={`${w.symbol}-${w.walletAddress}`} className="overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
              {bettable ? (
                <button onClick={() => onHuntWhale(w)} className="block w-full rounded-2xl px-4 py-3 text-left transition-colors hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
                  {row}
                </button>
              ) : (
                <div className="block w-full rounded-2xl px-4 py-3 text-left">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
      {viewAllHref && board && board.whales.length > whales.length && (
        <Link href={viewAllHref} className="mt-3 flex items-center justify-end gap-1 font-mono text-[12px] font-bold text-eruption hover:underline">
          View all {board.whales.length} whales <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
      {board?.whales.length === 0 && (
        <div className="mt-3 rounded-2xl border border-line bg-panel p-4 shadow-card" role="status">
          <p className="flex items-center gap-2 text-[13px] font-bold">
            <IconHunt className="h-4 w-4 text-eruption" />
            No live price — no board.
          </p>
          <p className="mt-1 font-mono text-[12px] text-dim">{board.markNote}</p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
            Hunt a wallet by hand on the Hunter page — the manual hunt prices off the live SOL mark once it loads.
          </p>
        </div>
      )}
    </section>
  );
}
