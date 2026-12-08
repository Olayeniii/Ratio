"use client";

import type { LiqLevel, MapRow } from "@/lib/liq-map";
import { formatPositionSize } from "@/components/TopWhalesBoard";

/**
 * Liquidation Map chart — a price ladder of SOL liquidation levels.
 *
 * Horizontal bars: each row is a $2 price level, the bar width is the
 * total tracked whale size liquidating at that level, split into its
 * long (Molten Gold) and short (Lava) mix. The live SOL mark price is a
 * line across the ladder; longs sit below it, shorts above it.
 *
 * Flat colours only, no gradients. Every price and size is an estimate
 * (venue-reported or derived, not exchange-confirmed) — the page labels
 * them as such; this component renders only what the board gave it.
 */

function LevelRow({ level, maxUsd }: { level: LiqLevel; maxUsd: number }) {
  const longW = (level.longUsd / maxUsd) * 100;
  const shortW = (level.shortUsd / maxUsd) * 100;
  return (
    <li className="grid grid-cols-[64px_1fr_auto] items-center gap-2 sm:grid-cols-[72px_1fr_auto] sm:gap-3">
      <span className={`font-mono text-[13px] font-bold tabular-nums ${level.rekt ? "text-lava" : "text-bone"}`}>
        ${level.price}
        {level.rekt && (
          <span className="ml-1.5 rounded border border-lava/60 px-1 py-px font-mono text-[9px] font-bold uppercase tracking-wider text-lava">
            Rekt
          </span>
        )}
      </span>
      <span
        className="flex h-6 min-w-0 overflow-hidden rounded-md bg-panel2"
        role="img"
        aria-label={`$${level.price} level: ${formatPositionSize(level.totalUsd)} liquidated, ${level.whales} ${level.whales === 1 ? "whale" : "whales"}`}
      >
        {level.longUsd > 0 && <span className="h-full bg-molten" style={{ width: `${longW}%` }} />}
        {level.shortUsd > 0 && <span className="h-full bg-lava" style={{ width: `${shortW}%` }} />}
      </span>
      <span className="whitespace-nowrap text-right font-mono text-[13px] font-bold tabular-nums text-bone">
        {formatPositionSize(level.totalUsd)}
        <span className="ml-1.5 font-mono text-[10px] font-normal text-dim">
          {level.whales} {level.whales === 1 ? "whale" : "whales"}
        </span>
      </span>
    </li>
  );
}

function MarkRow({ price }: { price: number }) {
  return (
    <li className="flex items-center gap-2 py-0.5" aria-label={`SOL mark price $${price.toFixed(2)}`}>
      <span className="h-0.5 flex-1 rounded-full bg-molten" aria-hidden />
      <span className="whitespace-nowrap rounded-md border border-molten/60 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-molten">
        SOL mark ${price.toFixed(2)}
      </span>
      <span className="h-0.5 flex-1 rounded-full bg-molten" aria-hidden />
    </li>
  );
}

export default function LiqMapChart({ rows, maxUsd }: { rows: MapRow[]; maxUsd: number }) {
  return (
    <div>
      {/* Legend — the bar colours are never the sole indicator: each row
          also carries its price and size in text. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-molten" aria-hidden />
          Longs liquidate below
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-lava" aria-hidden />
          Shorts liquidate above
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded-full bg-molten" aria-hidden />
          Live SOL mark
        </span>
      </div>
      <ul className="mt-4 space-y-1.5">
        {rows.map((row, i) =>
          row.kind === "mark" ? (
            <MarkRow key={`mark-${row.price}`} price={row.price} />
          ) : (
            <LevelRow key={`level-${row.level.price}-${i}`} level={row.level} maxUsd={maxUsd} />
          ),
        )}
      </ul>
    </div>
  );
}
