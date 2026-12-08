/**
 * Position snapshots — single source of truth for a hunted whale.
 *
 * ChatGPT review (2026-12-07) found Hunter and Rekt Card showing different
 * leverage/liquidation for the same whale. Root cause: Phoenix reports entry
 * and liquidation, NOT leverage — leverage is a derived estimate
 * (lib/phoenix.ts deriveLeverage), and the liquidation price is a live
 * cross-margin estimate that moves as the mark moves. Two screens fetched
 * at two different times therefore showed two different numbers.
 *
 * Fix: ONE shared position object, built once on the Hunter and passed to
 * the Rekt Card verbatim in the URL (entry / liquidation / leverage /
 * live / snapshot time). The Rekt Card never re-derives those values — it
 * only ticks the live mark price. Leverage is always labelled "est." and
 * the liquidation is labelled a cross-margin estimate. Both screens show
 * the snapshot time; if a value ever changes between screens it is a new
 * snapshot with a new time, never a silent contradiction.
 */
import type { Side } from "./liquidation";

export interface PositionSnapshot {
  walletAddress: string;
  symbol: string;
  side: Side;
  entry: number;
  liquidation: number;
  leverage: number; // derived estimate — Phoenix reports entry + liquidation, not leverage
  live: boolean;
  /** Which venue the position was read from — the Rekt Card names it. */
  venue?: "phoenix" | "jupiter";
  /** ISO timestamp the snapshot was taken (board checkedAt). */
  snapshotAt: string;
}

export function buildPositionParams(p: PositionSnapshot): URLSearchParams {
  const params = new URLSearchParams({
    wallet: p.walletAddress,
    symbol: p.symbol,
    side: p.side,
    entry: String(p.entry),
    liq: String(p.liquidation),
    lev: String(p.leverage),
    live: p.live ? "1" : "0",
    ts: p.snapshotAt,
  });
  // Venue is optional — old links without it still parse (default phoenix).
  if (p.venue) params.set("venue", p.venue);
  return params;
}

export function parsePositionParams(params: URLSearchParams): PositionSnapshot | null {
  const wallet = params.get("wallet") ?? "";
  const symbol = params.get("symbol") ?? "SOL";
  const side = params.get("side") === "short" ? "short" : "long";
  const entry = Number(params.get("entry") ?? NaN);
  const liquidation = Number(params.get("liq") ?? NaN);
  const leverage = Number(params.get("lev") ?? NaN);
  const live = params.get("live") === "1";
  const venueParam = params.get("venue");
  const venue = venueParam === "jupiter" ? "jupiter" : venueParam === "phoenix" ? "phoenix" : undefined;
  const snapshotAt = params.get("ts") ?? "";
  if (!wallet || !isFinite(entry) || entry <= 0 || !isFinite(liquidation) || liquidation <= 0 || !isFinite(leverage) || leverage < 1) {
    return null;
  }
  return { walletAddress: wallet, symbol, side, entry, liquidation, leverage, live, venue, snapshotAt };
}

/** "1 wallet" / "2 wallets" — the board header pluralised correctly. */
export function pluralize(n: number, singular: string, plural?: string): string {
  return n === 1 ? singular : plural ?? `${singular}s`;
}

/** "Snapshot 15:09:34 UTC" from an ISO timestamp, for display. */
export function snapshotLabel(iso: string): string {
  if (!iso) return "snapshot time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "snapshot time unknown";
  return `snapshot ${d.toISOString().slice(11, 19)} UTC`;
}

/** "just now" / "45s old" / "3m old" — the board's honest data age. */
export function dataAgeLabel(iso: string, nowMs: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!isFinite(t)) return "";
  const ageMs = Math.max(0, nowMs - t);
  if (ageMs < 15_000) return "just now";
  if (ageMs < 60_000) return `${Math.floor(ageMs / 1000)}s old`;
  return `${Math.floor(ageMs / 60_000)}m old`;
}

/** True when the board data is older than the Jupiter cache window — the
 * pages re-fetch in that state instead of showing stale rows as fresh.
 * 5 minutes, matching the Jupiter SWR window: the Jupiter leg is a
 * 5-minute snapshot by design, so anything older is genuinely stale. */
export const BOARD_STALE_MS = 5 * 60_000;
export function isBoardStale(iso: string, nowMs: number = Date.now()): boolean {
  const t = Date.parse(iso);
  if (!isFinite(t)) return true;
  return nowMs - t > BOARD_STALE_MS;
}

/** Price-tick change vs the previous tick (Live Feed strip). Pure. */
export function tickChange(prev: number | null, curr: number): { delta: number; pct: number } | null {
  if (prev === null || !isFinite(prev) || prev <= 0) return null;
  const delta = curr - prev;
  return { delta, pct: (delta / prev) * 100 };
}

export type BoardSource = "phoenix-live" | "multi-venue-live" | "jupiter-live" | "demo" | "unknown";

/**
 * State-aware footer copy. The old footer said "Demo whale positions are
 * labelled DEMO — they are not real wallets" on EVERY page, even live pages
 * carrying a LIVE · PHOENIX badge — a direct contradiction. The footer now
 * says exactly one of the two, matching the board that is actually shown.
 */
export function footerCopy(source: BoardSource): { badge: string; text: string } {
  if (source === "multi-venue-live") {
    return {
      badge: "LIVE · PHOENIX + JUPITER",
      text: "Top Whales are real open perp positions from Phoenix and Jupiter Perps. Liquidation prices are live cross-margin estimates — they move.",
    };
  }
  if (source === "phoenix-live") {
    return {
      badge: "LIVE · PHOENIX",
      text: "Top Whales are real open perp positions from Phoenix. Liquidation prices are live cross-margin estimates — they move.",
    };
  }
  if (source === "jupiter-live") {
    return {
      badge: "LIVE · JUPITER",
      text: "This whale is a real open perp position from Jupiter Perps. Liquidation price is derived from entry/collateral/size — an estimate.",
    };
  }
  if (source === "demo") {
    return {
      badge: "DEMO",
      text: "Phoenix hunt found no rankable positions — positions shown are DEMO, not real wallets.",
    };
  }
  return {
    badge: "DATA STATE",
    text: "Live Phoenix positions when available; demo positions are labelled DEMO, not real wallets.",
  };
}
