/**
 * Keeper condition evaluation — pure logic, unit-tested.
 *
 * A whale market resolves REKT (YES) iff, at/after its deadline, the
 * settlement mark price has touched the liquidation price:
 *   long:  mark <= liquidation
 *   short: mark >= liquidation
 * Otherwise it resolves SURVIVE (NO).
 *
 * The keeper REFUSES — with the exact reason — before the deadline, without
 * a liquidation price, or without a fresh settlement price. It never
 * resolves on a fake, stale, or missing price.
 */
export interface KeeperDecision {
  canResolve: boolean;
  winner: "yes" | "no" | null;
  reason: string;
}

export function evaluateKeeper(opts: {
  now: Date;
  deadline: Date;
  liquidation: number | null;
  side: "long" | "short";
  price: number | null;
  priceSource: string;
  priceAgeSecs?: number | null;
}): KeeperDecision {
  const { now, deadline, liquidation, side, price, priceSource, priceAgeSecs } = opts;
  if (now.getTime() < deadline.getTime()) {
    return {
      canResolve: false,
      winner: null,
      reason: `Deadline not reached (ends ${deadline.toISOString()}). Keeper will resolve after the deadline.`,
    };
  }
  if (liquidation === null || !isFinite(liquidation) || liquidation <= 0) {
    return {
      canResolve: false,
      winner: null,
      reason: "No liquidation price stored for this market — keeper cannot evaluate a liquidation without one.",
    };
  }
  if (price === null || !isFinite(price) || price <= 0) {
    return {
      canResolve: false,
      winner: null,
      reason: `No settlement price available from ${priceSource} — refusing to resolve on a missing price.`,
    };
  }
  if (priceAgeSecs !== null && priceAgeSecs !== undefined && priceAgeSecs > 60) {
    return {
      canResolve: false,
      winner: null,
      reason: `Settlement price is stale (${priceAgeSecs}s old, max 60s) from ${priceSource} — refusing to resolve on a stale price.`,
    };
  }
  const rekt = side === "long" ? price <= liquidation : price >= liquidation;
  const winner = rekt ? "yes" : "no";
  const cmp = side === "long" ? "<=" : ">=";
  return {
    canResolve: true,
    winner,
    reason:
      winner === "yes"
        ? `SOL/USD $${price.toFixed(2)} ${cmp} liquidation $${liquidation.toFixed(2)} (${side}) at deadline — REKT (source: ${priceSource}).`
        : `SOL/USD $${price.toFixed(2)} did not reach liquidation $${liquidation.toFixed(2)} (${side}) by the deadline — SURVIVE (source: ${priceSource}).`,
  };
}
