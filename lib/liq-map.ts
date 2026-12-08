/**
 * Liquidation Map — pure functions for app/tools/liq-map.
 *
 * The map is a price ladder of SOL liquidation levels from the live whale
 * board (/api/whales, same source as /top-whales). It NEVER builds a new
 * data pipeline and NEVER invents prices, sizes or levels: every level is
 * a bucket of real board rows.
 *
 * Rules the chart follows:
 *  - SOL rows only. BTC/ETH whales liquidate in their own markets' prices
 *    and must never land on the SOL scale.
 *  - Longs liquidate BELOW the mark, shorts ABOVE it — the mark line sits
 *    between the two sides of the ladder (see buildMapRows).
 *  - Liquidation prices and sizes are ESTIMATES (venue-reported or
 *    derived, never exchange-confirmed) — the UI labels them as such.
 *    The liquidation prices themselves come from the board rows; this
 *    module does no liquidation math of its own. isLiquidated (from
 *    lib/liquidation.ts) is the only liquidation formula used here, to
 *    flag levels whose whales are already past their liquidation price.
 */
import { isLiquidated, type Side } from "./liquidation";

/** The board-row fields the map needs — a subset of the TopWhalesBoard Whale. */
export interface MapWhale {
  symbol: string;
  side: Side;
  liquidation: number;
  sizeUsd: number;
  demo: boolean;
}

/** One price level on the ladder: all whales whose liquidation rounds here. */
export interface LiqLevel {
  /** Bucket price (rounded to the step). */
  price: number;
  totalUsd: number;
  longUsd: number;
  shortUsd: number;
  whales: number;
  /** True when every whale in the level is already past liquidation at the mark. */
  rekt: boolean;
}

/** Bucket width. $2 keeps a ~$120–$180 SOL ladder to a readable row count. */
export const LIQ_MAP_STEP = 2;

/** Round a liquidation price to the nearest bucket. */
export function bucketPrice(price: number, step = LIQ_MAP_STEP): number {
  return Math.round(price / step) * step;
}

/**
 * SOL rows only, with sane numbers — BTC/ETH rows are a different scale,
 * and a row without a price or size cannot sit on the ladder.
 */
export function solMapWhales(whales: MapWhale[]): MapWhale[] {
  return whales.filter(
    (w) =>
      w.symbol === "SOL" &&
      isFinite(w.liquidation) &&
      w.liquidation > 0 &&
      isFinite(w.sizeUsd) &&
      w.sizeUsd > 0,
  );
}

/**
 * Bucket SOL whales into price levels, ascending. Sizes sum per level,
 * split by side so the bar can show the long/short mix at each level.
 */
export function bucketLiqLevels(whales: MapWhale[], mark: number | null = null, step = LIQ_MAP_STEP): LiqLevel[] {
  const byPrice = new Map<number, { level: LiqLevel; rektCount: number }>();
  for (const w of solMapWhales(whales)) {
    const price = bucketPrice(w.liquidation, step);
    const entry = byPrice.get(price) ?? {
      level: { price, totalUsd: 0, longUsd: 0, shortUsd: 0, whales: 0, rekt: false },
      rektCount: 0,
    };
    entry.level.totalUsd += w.sizeUsd;
    if (w.side === "long") entry.level.longUsd += w.sizeUsd;
    else entry.level.shortUsd += w.sizeUsd;
    entry.level.whales += 1;
    if (mark !== null && isLiquidated(mark, w.liquidation, w.side)) entry.rektCount += 1;
    entry.level.rekt = mark !== null && entry.rektCount === entry.level.whales;
    byPrice.set(price, entry);
  }
  return [...byPrice.values()].map((e) => e.level).sort((a, b) => a.price - b.price);
}

export type MapRow = { kind: "level"; level: LiqLevel } | { kind: "mark"; price: number };

/**
 * The ladder, ascending by price, with the live mark line inserted where
 * the mark price falls: every level below the mark comes first, every
 * level above it comes after. Longs sit below the mark, shorts above it.
 */
export function buildMapRows(levels: LiqLevel[], mark: number): MapRow[] {
  const rows: MapRow[] = [];
  let markInserted = false;
  for (const level of levels) {
    if (!markInserted && level.price > mark) {
      rows.push({ kind: "mark", price: mark });
      markInserted = true;
    }
    rows.push({ kind: "level", level });
  }
  if (!markInserted) rows.push({ kind: "mark", price: mark });
  return rows;
}

/** What the map page shows — decided from the board, never from a guess. */
export type LiqMapState = "loading" | "scanning" | "empty" | "demo" | "ready";

export function liqMapState(
  board: { source: string; huntStatus?: string; markPrice: number | null; whales: MapWhale[] } | null,
): LiqMapState {
  if (!board) return "loading";
  // The real hunt is still running and the board is its DEMO placeholder —
  // show the scanning state, never the placeholder bars as if they were live.
  if (board.huntStatus === "scanning") return "scanning";
  if (board.markPrice === null || solMapWhales(board.whales).length === 0) return "empty";
  return board.source === "demo" ? "demo" : "ready";
}
