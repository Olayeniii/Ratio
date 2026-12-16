/**
 * Whale leaderboard.
 *
 * Phoenix Rise (perp-api.phoenix.trade) is the live perps venue, verified
 * 2026-12-07: per-wallet open positions ARE retrievable, public, no key —
 * GET /v1/trades/SOL/fills → trader authority → GET
 * /v1/trader/state/{authority} returns open positions with a live
 * `liquidationPrice` estimate (see lib/phoenix.ts and proof/PROOF.md §1).
 * There is no Phoenix leaderboard endpoint — the board is Ratio-computed
 * from fills (see buildRealBoard).
 *
 * The DEMO board below is used ONLY when the real hunt finds zero
 * rankable positions (or errors): fixed wallet-shaped entries whose entry
 * and liquidation prices are computed from the LIVE mark price for the
 * requested symbol at request time, so the distance to liquidation is
 * real arithmetic on a live price, but the positions themselves are not
 * real wallets. Every demo card in the UI is labelled DEMO. Nothing here
 * is presented as a real live position.
 */
import { distanceToLiquidation, liquidationPrice, type Side } from "./liquidation";
import type { RealPosition } from "./phoenix";

export interface LiveWhale {
  walletAddress: string;
  label: string;
  symbol: string;
  side: Side;
  leverage: number; // derived estimate (Phoenix reports entry + liquidation, not leverage)
  entry: number;
  liquidation: number;
  sizeUsd: number;
  distancePct: number;
  riskState: string | null;
  riskTier: string | null;
  /** Which venue the position was read from — shown as a badge per row. */
  venue: "phoenix" | "jupiter";
  demo: false;
}

export type BoardWhale = LiveWhale | DemoWhale;

/**
 * The Hunter right rail's whale: the closest SOL whale, or null.
 * Kept for callers that specifically want the SOL rail. The rail itself
 * now uses closestWhale (any bettable symbol) with that symbol's mark.
 * Generic over the whale shape — callers only need `symbol`.
 */
export function closestSolWhale<T extends { symbol: string }>(whales: T[]): T | null {
  return whales.find((w) => w.symbol === "SOL") ?? null;
}

/**
 * The whale closest to rekt, across bettable symbols: smallest distance
 * to liquidation. Live whales carry distancePct (computed at board-build
 * time against their own symbol's mark); demo whales don't, so they fall
 * back to a distance computed from the board mark (demo whales are SOL,
 * priced off the SOL mark, so the fallback is correct for them).
 */
export function closestWhale<T extends { symbol: string; distancePct?: number; liquidation: number; side: Side }>(
  whales: T[],
  markPrice: number | null,
): T | null {
  if (whales.length === 0) return null;
  let best: T | null = null;
  let bestDist = Infinity;
  for (const w of whales) {
    const d =
      w.distancePct !== undefined
        ? w.distancePct
        : markPrice !== null
          ? distanceToLiquidation(markPrice, w.liquidation, w.side)
          : Infinity;
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

/**
 * Preview slicing: Hunter shows the top `limit` rows of the same board the
 * full /top-whales screen shows. Order is preserved — the caller sorts
 * first, this only takes the head. No limit = the whole board.
 */
export function takeTopWhales<T>(whales: T[], limit?: number): T[] {
  if (limit === undefined) return whales;
  return whales.slice(0, Math.max(0, limit));
}

export interface JupiterBoardStats {
  status: "ready" | "scanning" | "unavailable";
  /** Rankable Jupiter positions on the board. */
  positions: number;
  scannedPositions: number;
  openPositions: number;
  skippedClosed: number;
  perSymbol: Record<string, { scanned: number; open: number; topSizeUsd: number; error?: string }>;
  error?: string;
  /** Oldest symbol cache time (ISO) — the board's honest age uses this. */
  checkedAtOldest?: string;
}

export interface RealBoard {
  source: "phoenix-live" | "multi-venue-live";
  /** Headline mark: the SOL mark. Per-symbol marks live in `marks`. */
  markPrice: number;
  /** Live mark per symbol (SOL/BTC/ETH) from the hunt — the rail and the
   * Rekt Card price a whale against ITS symbol's mark, never the SOL mark. */
  marks?: Record<string, number>;
  markSource: "phoenix-mark";
  markNote: string;
  whales: LiveWhale[];
  hunt: { scannedFills: number; scannedTraders: number; skippedNoLiq: number };
  perSymbol: Record<string, { fills: number; traders: number; positions: number }>;
  /** Jupiter Perps scan state — the board says so when it is not ready. */
  jupiterStatus: "ready" | "scanning" | "unavailable";
  jupiter: JupiterBoardStats | null;
  checkedAt: string;
}

/**
 * Re-price board positions against LIVE marks at serve time and re-rank.
 *
 * Positions are scanned on a cache cadence (Phoenix hunt / Jupiter symbol
 * scans), but a position's distance to liquidation is only as fresh as the
 * mark it was computed against. When the mark leg goes stale (observed
 * 2026-12-15/16: board SOL mark stuck at $57.28 while Phoenix's live mark
 * was ~$55.7), every distance and the ranking go wrong while the rows
 * still read LIVE. Recomputing here keeps the board honest between scans:
 * positions keep their scanned liquidation/entry/size, distances and
 * order always reflect the current mark. A symbol with no live mark
 * keeps its scanned distance rather than dropping the row.
 */
export function refreshBoardMarks(
  whales: RealPosition[],
  liveMarks: Record<string, number>,
): RealPosition[] {
  return whales
    .map((w) => {
      const mark = liveMarks[w.symbol];
      if (!isFinite(mark) || mark <= 0 || !isFinite(w.liquidation) || w.liquidation <= 0) return w;
      return { ...w, distancePct: (Math.abs(mark - w.liquidation) / mark) * 100 };
    })
    .sort((a, b) => a.distancePct - b.distancePct);
}

export function toLiveWhale(p: RealPosition, rank: number): LiveWhale {
  return {
    walletAddress: p.authority,
    label: `Whale ${String(rank + 1).padStart(2, "0")}`,
    symbol: p.symbol,
    side: p.side,
    leverage: p.leverage,
    entry: p.entry,
    liquidation: p.liquidation,
    sizeUsd: Math.abs(p.positionValueUsd),
    distancePct: p.distancePct,
    riskState: p.riskState,
    riskTier: p.riskTier,
    venue: p.venue,
    demo: false,
  };
}

export function buildRealBoard(
  whales: RealPosition[],
  markPrice: number,
  hunt: RealBoard["hunt"],
  perSymbol: RealBoard["perSymbol"] = {},
  jupiter: JupiterBoardStats | null = null,
  marks?: Record<string, number>,
  /**
   * Honest data timestamp: when the OLDEST leg of this board was captured
   * (Phoenix hunt time / oldest Jupiter symbol scan). Defaults to now for
   * callers that have no capture time. NEVER stamp the response time here
   * when the data came from a cache — that faked freshness (a 4-minute-old
   * Jupiter leg reading as "just now", bug 2026-12-09).
   */
  checkedAt: string = new Date().toISOString(),
): RealBoard {
  const multi = jupiter !== null && jupiter.status === "ready" && jupiter.positions > 0;
  return {
    source: multi ? "multi-venue-live" : "phoenix-live",
    markPrice,
    marks,
    markSource: "phoenix-mark",
    markNote: multi
      ? "Live open perp positions from Phoenix Rise and Jupiter Perps. Phoenix: paged fills → trader state. Jupiter: on-chain Position accounts, liquidation derived from entry/collateral/size (0.06% close fee; borrow fees excluded — estimate). SOL, BTC, and ETH rows are bettable — each market settles on its own Pyth feed. Ranked closest to rekt first."
      : "Live open perp positions from Phoenix Rise (paged fills → trader state, SOL + BTC + ETH). Liquidation price is Phoenix's live per-position estimate (it moves with mark/funding; the market snapshots it at creation). SOL, BTC, and ETH rows are bettable — each market settles on its own Pyth feed. Ranked closest to rekt first." +
        (jupiter !== null && jupiter.status === "scanning"
          ? " Jupiter Perps scan still running — board is Phoenix only for now."
          : jupiter !== null && jupiter.status === "unavailable"
            ? " Jupiter Perps scan returned nothing usable — board is Phoenix only."
            : ""),
    whales: whales.map((w, i) => toLiveWhale(w, i)),
    hunt,
    perSymbol,
    jupiterStatus: jupiter?.status ?? "unavailable",
    jupiter,
    checkedAt,
  };
}

export interface DemoWhale {
  walletAddress: string;
  label: string;
  symbol: string;
  side: Side;
  leverage: number;
  /** Entry = live mark at request time; liquidation derived from it. */
  entry: number;
  liquidation: number;
  sizeUsd: number;
  demo: true;
}

export interface WhaleBoard {
  source: "demo";
  markPrice: number | null;
  markSource: "phoenix-mark" | "pyth-push-devnet" | "jupiter-display-only" | null;
  markNote: string;
  whales: DemoWhale[];
  checkedAt: string;
}

const DEMO_WHALES: Array<{
  walletAddress: string;
  label: string;
  leverage: number;
  side: Side;
  sizeUsd: number;
}> = [
  { walletAddress: "ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH", label: "Whale 01", leverage: 20, side: "long", sizeUsd: 2_400_000 },
  { walletAddress: "3ZMboc7ViSejZFBdAnxHNgGuURH4U7kvYrdMsKmxJ9CW", label: "Whale 02", leverage: 12, side: "long", sizeUsd: 1_150_000 },
  { walletAddress: "Ee6dQoPBGW86AYwBdum1x52JmUxofKZCJuZA3oy9Cd6X", label: "Whale 03", leverage: 25, side: "short", sizeUsd: 860_000 },
  { walletAddress: "A2hR4JgVdnuqr3GKEeQWYSBY5gseVJfEn7RJByTQzj1F", label: "Whale 04", leverage: 8, side: "long", sizeUsd: 540_000 },
  { walletAddress: "DZdyVqAEVVgYutaM6BW5tKefSWNUuwsANFTzGutVqFSg", label: "Whale 05", leverage: 15, side: "short", sizeUsd: 310_000 },
];

export function buildWhaleBoard(
  markPrice: number | null,
  markSource: WhaleBoard["markSource"],
  symbol: string = "SOL",
): WhaleBoard {
  const whales: DemoWhale[] =
    markPrice !== null
      ? DEMO_WHALES.map((w) => ({
          ...w,
          symbol,
          entry: markPrice,
          liquidation: liquidationPrice(markPrice, w.leverage, w.side),
          demo: true as const,
        }))
          // Closest to rekt first: sort by distance to liquidation ascending.
          // NOT by wallet size — a small whale about to blow up outranks a big safe one.
          .sort(
            (a, b) =>
              distanceToLiquidation(markPrice, a.liquidation, a.side) -
              distanceToLiquidation(markPrice, b.liquidation, b.side),
          )
      : [];
  return {
    source: "demo",
    markPrice,
    markSource,
    markNote:
      markSource === "phoenix-mark"
        ? `Live ${symbol} mark price from Phoenix Rise (perp-api.phoenix.trade). Per-wallet positions ARE retrievable from Phoenix via trader state (see lib/phoenix.ts) — the real hunt simply found no rankable positions right now, so positions below are DEMO.`
        : markSource === "pyth-push-devnet"
          ? `Live ${symbol}/USD from the on-chain Pyth push feed (devnet).`
          : markSource === "jupiter-display-only"
            ? "Pyth push unavailable — display price from Jupiter Price v3. Display only, never used for settlement."
            : `No live ${symbol} price available right now — demo positions cannot be priced.`,
    whales,
    checkedAt: new Date().toISOString(),
  };
}
