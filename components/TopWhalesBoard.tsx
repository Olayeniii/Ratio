"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import { IconHunt } from "@/components/icons";
import { distancePct, truncAddress, type Side } from "@/lib/liquidation";
import { takeTopWhales } from "@/lib/whales";
import { isBettableSymbol } from "@/lib/constants";
import { dataAgeLabel, isBoardStale, pluralize, snapshotLabel } from "@/lib/position";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import MethodNote from "@/components/MethodNote";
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
 * Perps), SOL + BTC + ETH, as an intelligence table: wallet, side, size,
 * leverage, liq price, distance, updated. Ranked globally closest to rekt
 * first, every symbol together (SOL, BTC and ETH rows open a Rekt Card,
 * each market settling on its own Pyth feed).
 * On phones the table becomes stacked rows — same data, no sideways scroll.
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
  huntStatus?: "scanning";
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

type RowWhale = Whale & { d: number | null };

function SideCell({ side }: { side: Side }) {
  return (
    <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${side === "long" ? "text-molten" : "text-lava"}`}>
      {side === "long" ? <TrendingUp className="h-3 w-3" aria-hidden /> : <TrendingDown className="h-3 w-3" aria-hidden />}
      {side === "long" ? "LONG" : "SHORT"}
    </span>
  );
}

/** Distance cell: the % plus a flat bar that fills as the whale nears rekt. */
function DistanceCell({ d }: { d: number | null }) {
  if (d === null) return <span className="font-mono text-[12px] text-dim">—</span>;
  const danger = d < 5;
  return (
    <span className="block min-w-[88px]">
      <span className={`font-mono text-[13px] font-bold ${danger ? "text-lava" : "text-bone"}`}>
        {d.toFixed(1)}%
      </span>
      <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-line">
        <span
          className={`block h-1.5 volcanic-heat ${danger ? "liq-danger" : ""}`}
          style={{ width: `${Math.max(0, Math.min(100, 100 - d))}%` }}
        />
      </span>
    </span>
  );
}

export default function TopWhalesBoard({ board, boardError, mark, onRetry, onHuntWhale, limit, viewAllHref }: TopWhalesBoardProps) {
  const [sort, setSort] = useState<BoardSort>("distance");
  // Clock for the honest data-age label — ticks every 15s so "3m old"
  // doesn't freeze at the render time.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const stale = board ? isBoardStale(board.checkedAt, nowMs) : false;
  const whales: RowWhale[] = useMemo(() => {
    if (!board) return [];
    const rows = board.whales.map((w) => ({
      ...w,
      d: w.distancePct !== undefined ? w.distancePct : mark !== null ? distancePct(mark, w.liquidation, w.side) : null,
    }));
    const sorted = sort === "size"
      ? [...rows].sort((a, b) => Math.abs(b.sizeUsd) - Math.abs(a.sizeUsd))
      : [...rows].sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity)); // Closest to rekt — all symbols, globally by distance.
    // Preview mode (Hunter): top `limit` only; the full board lives on /top-whales.
    return takeTopWhales(sorted, limit);
  }, [board, mark, sort, limit]);
  const jupiterLine = board
    ? board.jupiterStatus === "scanning"
      ? "Jupiter scan running…"
      : board.jupiter && board.jupiterStatus === "ready"
        ? `Jupiter: ${board.jupiter.scannedPositions.toLocaleString("en-US")} accounts, ${board.jupiter.openPositions.toLocaleString("en-US")} open`
        : board.jupiterStatus === "unavailable"
          ? "Jupiter unavailable"
          : null
    : null;
  const updated = board ? board.checkedAt.slice(11, 19) : null;
  /** Preview mode (Hunter): the column is ~640px, so the table drops the
      Updated column — the snapshot time is already in the meta line above
      — and the Open column shrinks to an arrow. The full /top-whales table
      keeps all eight columns. */
  const compact = limit !== undefined;

  return (
    <section aria-label="Top whales" className="mt-6 scroll-mt-4">
      {/* No "Top Whales" section header here — the page already has the
          "Top Whales." hero title, and the duplicate pushed the cards
          down (Esta 2026-12-08 08:49). The sort controls sit right. */}
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        {/* On phones the controls stack: count on its own line, sort toggle
            full-width below with the two tabs sharing the row — at 360px
            the count + toggle side by side clipped "Largest position"
            (shell-topbar-fix-mobile-360.png). */}
        <span className="flex w-full flex-col items-start gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end">
          <span className="shrink-0 font-mono text-[11px] text-ash">
            {board ? (
              `${board.whales.length} ${pluralize(board.whales.length, "wallet")}`
            ) : (
              <span className="inline-block h-3 w-32 animate-pulse rounded bg-line align-middle" role="status" aria-label="Loading whale count" />
            )}
          </span>
          <span className="flex w-full shrink-0 overflow-hidden rounded-lg border border-line sm:w-auto" role="group" aria-label="Sort whales">
            <button
              type="button"
              onClick={() => setSort("distance")}
              aria-pressed={sort === "distance"}
              className={`flex-1 whitespace-nowrap px-2 py-1 font-mono text-[11px] sm:flex-none sm:px-2.5 ${sort === "distance" ? "bg-eruption font-bold text-white" : "text-ash hover:text-bone"}`}
            >
              Closest to rekt
            </button>
            <button
              type="button"
              onClick={() => setSort("size")}
              aria-pressed={sort === "size"}
              className={`flex-1 whitespace-nowrap px-2 py-1 font-mono text-[11px] sm:flex-none sm:px-2.5 ${sort === "size" ? "bg-eruption font-bold text-white" : "text-ash hover:text-bone"}`}
            >
              Largest position
            </button>
          </span>
        </span>
      </div>
      {board && (
        <p className="mt-1 font-mono text-[11px] text-ash">
          SOL mark {mark !== null ? `$${mark.toFixed(2)}` : "—"} · {snapshotLabel(board.checkedAt)}
          {" · "}
          {dataAgeLabel(board.checkedAt, nowMs)}
          {stale && (
            <>
              {" · "}
              <Badge tone="demo">STALE — refreshing</Badge>
            </>
          )}
          {board.hunt && <> · Phoenix: {board.hunt.scannedFills} fills, {board.hunt.scannedTraders} traders</>}
          {jupiterLine && <> · {jupiterLine}</>}
        </p>
      )}
      {board && (board.source === "phoenix-live" || board.source === "multi-venue-live") && (
        <>
          <p className="mt-1 font-mono text-[11px] text-ash">
            <Badge tone="live">LIVE</Badge> Real open positions · SOL, BTC and ETH rows open a Rekt Card
          </p>
          <MethodNote label="How the board works">
            {board.source === "multi-venue-live" ? (
              <>
                Phoenix: paged fills → trader state. Jupiter: on-chain Position accounts, liquidation
                derived from entry/collateral/size (0.06% close fee; borrow fees excluded — estimate).
                Leverage is derived from entry/liquidation (est.).
              </>
            ) : (
              <>
                Phoenix: paged fills → trader state, SOL + BTC + ETH. Liquidation is Phoenix&apos;s live
                cross-margin estimate — it moves; the market snapshots it at creation. Leverage is
                derived from entry/liquidation (est.).
                {board.jupiterStatus === "scanning" && " Jupiter Perps scan still running — board is Phoenix only for now."}
                {board.jupiterStatus === "unavailable" && " Jupiter Perps scan returned nothing usable — board is Phoenix only."}
              </>
            )}
          </MethodNote>
        </>
      )}
      {board && board.source === "demo" && (
        <>
          <p className="mt-1 font-mono text-[11px] text-dim">
            <Badge tone="demo">DEMO</Badge> Simulated positions — the real hunt found nothing rankable.
          </p>
          {board.huntNote && <MethodNote label="Why demo">{board.huntNote}</MethodNote>}
        </>
      )}
      {boardError && (
        <div role="alert" className="mt-3 rounded-xl border border-line bg-panel p-3 shadow-card">
          <p className="font-mono text-[12px] text-lava">{boardError}</p>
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

      {board && whales.length > 0 && (
        <>
          {/* Desktop — the intelligence table. */}
          <div className="mt-3 hidden overflow-x-auto rounded-xl border border-line bg-panel shadow-card sm:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-line font-mono text-[10px] uppercase tracking-wider text-dim">
                  <th scope="col" className="px-3 py-2.5 font-medium">Wallet</th>
                  <th scope="col" className="px-2 py-2.5 font-medium">Side</th>
                  <th scope="col" className="px-2 py-2.5 text-right font-medium">Size</th>
                  <th scope="col" className="px-2 py-2.5 text-right font-medium">Lev</th>
                  <th scope="col" className="px-2 py-2.5 text-right font-medium">Liq price</th>
                  <th scope="col" className="px-2 py-2.5 font-medium">Distance</th>
                  {!compact && <th scope="col" className="px-2 py-2.5 text-right font-medium">Updated</th>}
                  <th scope="col" className="px-2 py-2.5"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {whales.map((w) => {
                  const bettable = isBettableSymbol(w.symbol) || w.demo;
                  return (
                    <tr
                      key={`${w.symbol}-${w.walletAddress}`}
                      onClick={bettable ? () => onHuntWhale(w) : undefined}
                      className={`border-b border-line last:border-b-0 ${bettable ? "cursor-pointer hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60" : ""}`}
                      tabIndex={bettable ? 0 : undefined}
                      onKeyDown={bettable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onHuntWhale(w); } } : undefined}
                    >
                      <td className="px-3 py-2.5">
                        <span className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
                          <span className="font-mono text-[13px] font-bold text-bone">{truncAddress(w.walletAddress)}</span>
                          {w.demo ? <Badge tone="demo">DEMO</Badge> : <Badge tone="live">LIVE</Badge>}
                          <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] font-bold text-ash">{w.symbol}</span>
                          {!w.demo && w.venue && (
                            <span className="font-mono text-[11px] text-dim">
                              · {w.venue === "jupiter" ? "Jupiter" : "Phoenix"}
                            </span>
                          )}
                          {!bettable && <Badge tone="demo">Leaderboard only</Badge>}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5"><SideCell side={w.side} /></td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-[13px] font-bold text-bone">{formatPositionSize(w.sizeUsd)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-[13px] text-bone">
                        {w.leverage}x <span className="text-[11px] text-dim">est.</span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-[13px] font-bold text-lava">
                        ${w.liquidation.toFixed(2)}
                        {!w.demo && w.venue === "jupiter" && <span className="text-[11px] font-normal text-dim"> est.</span>}
                      </td>
                      <td className="px-2 py-2.5"><DistanceCell d={w.d} /></td>
                      {!compact && <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-[11px] text-ash">{updated ?? "—"}</td>}
                      <td className="px-2 py-2.5 text-right">
                        {bettable ? (
                          compact ? (
                            <span title="Open Rekt Card">
                              <ArrowRight className="h-3.5 w-3.5 text-ash" aria-hidden />
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ash" title="Open Rekt Card">
                              Open <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                            </span>
                          )
                        ) : (
                          <span className="font-mono text-[11px] text-dim">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile — stacked rows, same data, no sideways scroll. */}
          <ul className="mt-3 space-y-2 sm:hidden">
            {whales.map((w) => {
              const bettable = isBettableSymbol(w.symbol) || w.demo;
              const inner = (
                <>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[13px] font-bold text-bone">{truncAddress(w.walletAddress)}</span>
                    {w.demo ? <Badge tone="demo">DEMO</Badge> : <Badge tone="live">LIVE</Badge>}
                    <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] font-bold text-ash">{w.symbol}</span>
                    {!w.demo && w.venue && (
                      <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-dim">
                        {w.venue === "jupiter" ? "Jupiter" : "Phoenix"}
                      </span>
                    )}
                    {!bettable && <Badge tone="demo">Leaderboard only</Badge>}
                    <span className="ml-auto"><SideCell side={w.side} /></span>
                  </span>
                  <span className="mt-2.5 grid grid-cols-3 gap-3">
                    <span className="min-w-0">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-dim">Size</span>
                      <span className="mt-1 block truncate font-mono text-[14px] font-bold text-bone">{formatPositionSize(w.sizeUsd)}</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-dim">Lev</span>
                      <span className="mt-1 block font-mono text-[14px] font-bold text-bone">
                        {w.leverage}x <span className="text-[11px] font-normal text-dim">est.</span>
                      </span>
                    </span>
                    <span className="min-w-0">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-dim">Liq price</span>
                      <span className="mt-1 block font-mono text-[14px] font-bold text-lava">
                        ${w.liquidation.toFixed(2)}
                        {!w.demo && w.venue === "jupiter" && <span className="text-[11px] font-normal text-dim"> est.</span>}
                      </span>
                    </span>
                  </span>
                  <span className="mt-2.5 block"><DistanceCell d={w.d} /></span>
                  <span className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-ash">
                    <span>Updated {updated ? `${updated} UTC` : "—"}</span>
                    {bettable ? (
                      <span className="flex items-center gap-1 text-ash">
                        Open Rekt Card <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                      </span>
                    ) : (
                      <span>Leaderboard only</span>
                    )}
                  </span>
                </>
              );
              return (
                <li key={`${w.symbol}-${w.walletAddress}`} className="overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
                  {bettable ? (
                    <button onClick={() => onHuntWhale(w)} className="block w-full rounded-2xl px-4 py-3 text-left transition-colors hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
                      {inner}
                    </button>
                  ) : (
                    <div className="block w-full rounded-2xl px-4 py-3 text-left">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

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
        </div>
      )}
    </section>
  );
}
