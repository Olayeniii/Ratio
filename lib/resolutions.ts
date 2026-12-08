import type { MarketMeta } from "./markets";

/**
 * Resolution Explorer — pure helpers for /tools/resolutions.
 *
 * The page lists every resolved market with the evidence behind its
 * outcome. Nothing here invents data: the window low/high comes only
 * from `resolved.window` when the keeper recorded it, and a market
 * resolved on a push price alone reports "not recorded" instead of a
 * made-up range. Liquidation prices are venue-reported / derived
 * estimates, so the page labels them as such.
 */

export type Outcome = "REKT" | "SURVIVE";

/** Resolved markets only, newest first (listMarkets already sorts that way; re-sort defensively). */
export function resolvedMarkets(markets: MarketMeta[]): MarketMeta[] {
  return markets
    .filter((m) => m.resolved)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The market question is "Will this whale get REKT by the deadline?".
 * A "yes" win means the whale WAS liquidated (REKT); "no" means the
 * position held past the deadline (SURVIVE).
 */
export function outcomeOf(market: MarketMeta): Outcome {
  return market.resolved?.winner === "yes" ? "REKT" : "SURVIVE";
}

/** Short wallet, e.g. J7cQ…NbrH. */
export function shortWallet(address: string): string {
  if (address.length <= 8) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Short market id for display: numeric id when known, else the PDA trimmed. */
export function shortMarketId(market: MarketMeta): string {
  if (market.numericId !== undefined) return String(market.numericId);
  return `${market.marketId.slice(0, 4)}…${market.marketId.slice(-4)}`;
}

/** Solana Explorer (devnet) link for a resolve tx. */
export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

/** Short signature for display, e.g. 2Mfe…MC7NQ. */
export function shortSignature(signature: string): string {
  if (signature.length <= 8) return signature;
  return `${signature.slice(0, 4)}…${signature.slice(-4)}`;
}

/** The recorded window evidence, or null when the resolution never recorded one. */
export function windowEvidence(
  market: MarketMeta,
): { low: number; high: number; source: string } | null {
  return market.resolved?.window ?? null;
}

/** Evidence source label: the window source when recorded, else the resolve price source. */
export function evidenceSource(market: MarketMeta): string {
  const w = windowEvidence(market);
  if (w) return w.source;
  return market.resolved?.priceSource ?? "Not recorded";
}

/** Format a USD price with cents, e.g. $60.98. */
export function formatUsd(price: number): string {
  return `$${price.toFixed(2)}`;
}
