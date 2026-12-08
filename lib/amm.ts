import type { MarketAccount } from "@pm-amm/sdk";
import { DEFAULT_DEPOSIT_USDC } from "./constants";
import type { MarketMeta } from "./markets";
import { marketState, priceAfterSwap, type MarketState } from "./pm-amm-helpers";

/**
 * Market Maker View (/tools/amm) — pure helpers over the pm-AMM curve.
 *
 * No pricing logic lives here: every price comes from
 * lib/pm-amm-helpers (marketState / priceAfterSwap / quoteSwap), the
 * same code the trade path uses. This module only shapes those numbers
 * for display: the curve points, the liquidity summary, the default
 * market pick, and the cents formatting.
 */

export type AmmSide = "rekt" | "survive";

/** Bet sizes sampled for the price curve, in mUSDC. 0 = the price now. */
export const CURVE_SIZES_USDC = [0, 5, 10, 25, 50, 100, 200, 400] as const;

export interface CurvePoint {
  /** Hypothetical single bet size, mUSDC. */
  sizeUsdc: number;
  /** YES (REKT) price in [0, 1] after a bet of this size on REKT. */
  rektPrice: number;
  /** YES (REKT) price in [0, 1] after a bet of this size on SURVIVE. */
  survivePrice: number;
}

/**
 * The pm-AMM price curve for a market: the YES price after a single
 * hypothetical bet of each sampled size, on each side. Each point is
 * independent — a single bet of that size placed now — not a sequence.
 * Throws on a resolved/expired market, like priceAfterSwap.
 */
export function buildCurve(m: MarketAccount, now?: number): CurvePoint[] {
  return CURVE_SIZES_USDC.map((sizeUsdc) => {
    const raw = Math.round(sizeUsdc * 1_000_000);
    return {
      sizeUsdc,
      rektPrice: priceAfterSwap(m, "usdcToYes", raw, now).priceYes,
      survivePrice: priceAfterSwap(m, "usdcToNo", raw, now).priceYes,
    };
  });
}

export interface AmmLiquidity {
  /** What the market was seeded with, mUSDC (50 at 50/50). */
  seedUsdc: number;
  /** Live YES reserve, mUSDC. */
  reserveYesUsdc: number;
  /** Live NO reserve, mUSDC. */
  reserveNoUsdc: number;
  /** Live pool size (both reserves), mUSDC. */
  poolUsdc: number;
  /** Recorded traded volume, mUSDC (from the market store). */
  volumeUsdc: number;
  /** Recorded trade count (from the market store). */
  trades: number;
}

/** Liquidity summary from live on-chain reserves + recorded volume. */
export function ammLiquidity(state: MarketState, meta: MarketMeta): AmmLiquidity {
  const reserveYesUsdc = state.x / 1_000_000;
  const reserveNoUsdc = state.y / 1_000_000;
  return {
    seedUsdc: DEFAULT_DEPOSIT_USDC,
    reserveYesUsdc,
    reserveNoUsdc,
    poolUsdc: reserveYesUsdc + reserveNoUsdc,
    volumeUsdc: meta.volumeUsdc,
    trades: meta.trades,
  };
}

/** "52¢" — prices are shown in cents, never as a bare decimal. */
export function formatCents(price: number): string {
  return `${Math.round(price * 100)}¢`;
}

/** True when a market can still take bets: unresolved and before its deadline. */
export function isOpenMarket(meta: MarketMeta, now = new Date()): boolean {
  return !meta.resolved && new Date(meta.deadline).getTime() > now.getTime();
}

/**
 * Default market for the view: the first open market (newest first,
 * as listed), otherwise the first market on the list (e.g. the proven
 * historical record, shown closed), otherwise null.
 */
export function pickDefaultMarket(markets: MarketMeta[], now = new Date()): MarketMeta | null {
  if (markets.length === 0) return null;
  return markets.find((m) => isOpenMarket(m, now)) ?? markets[0];
}
