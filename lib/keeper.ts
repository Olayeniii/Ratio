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
 *
 * `symbol` is the market's symbol ("SOL" | "BTC" | "ETH") — the price in
 * the reason strings is that symbol's Pyth feed. Defaults to SOL.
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
  symbol?: string;
}): KeeperDecision {
  const { now, deadline, liquidation, side, price, priceSource, priceAgeSecs, symbol = "SOL" } = opts;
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
        ? `${symbol}/USD $${price.toFixed(2)} ${cmp} liquidation $${liquidation.toFixed(2)} (${side}) at deadline — REKT (source: ${priceSource}).`
        : `${symbol}/USD $${price.toFixed(2)} did not reach liquidation $${liquidation.toFixed(2)} (${side}) by the deadline — SURVIVE (source: ${priceSource}).`,
  };
}

/**
 * Window keeper — matches the stated rule exactly:
 *   "REKT if {symbol} hits the whale's liquidation price before the deadline,
 *    otherwise SURVIVE."
 *
 * Evidence, strongest first:
 *  - path:  Pyth 1m candles over [createdAt, deadline] (low for a long,
 *           high for a short). A touch anywhere in the window is REKT.
 *  - push:  the on-chain Pyth push price, counted ONLY if it was published
 *           inside the window. It can prove a touch; it can never prove
 *           survival on its own.
 *
 * SURVIVE needs a COMPLETE path with no touch. A touch is REKT even if the
 * path is partial. Otherwise the keeper refuses and retries later. The
 * outcome no longer depends on when /api/resolve is called.
 */
export function evaluateWindowKeeper(opts: {
  now: Date;
  deadline: Date;
  liquidation: number | null;
  side: "long" | "short";
  path: { low: number; high: number; complete: boolean; source: string } | null;
  push?: { price: number; publishTime: Date; source: string } | null;
  symbol?: string;
}): KeeperDecision {
  const { now, deadline, liquidation, side, path, push, symbol = "SOL" } = opts;
  if (now.getTime() < deadline.getTime()) {
    return { canResolve: false, winner: null, reason: `Deadline not reached (ends ${deadline.toISOString()}). Keeper will resolve after the deadline.` };
  }
  if (liquidation === null || !isFinite(liquidation) || liquidation <= 0) {
    return { canResolve: false, winner: null, reason: "No liquidation price stored for this market — keeper cannot evaluate a liquidation without one." };
  }
  const cmp = side === "long" ? "<=" : ">=";
  const touches = (p: number) => (side === "long" ? p <= liquidation : p >= liquidation);

  if (path) {
    const extreme = side === "long" ? path.low : path.high;
    if (touches(extreme)) {
      return {
        canResolve: true,
        winner: "yes",
        reason: `${symbol}/USD window ${side === "long" ? "low" : "high"} $${extreme.toFixed(2)} ${cmp} liquidation $${liquidation.toFixed(2)} (${side}) before the deadline — REKT (source: ${path.source}).`,
      };
    }
  }
  if (push && push.publishTime.getTime() <= deadline.getTime() && touches(push.price)) {
    return {
      canResolve: true,
      winner: "yes",
      reason: `On-chain Pyth push $${push.price.toFixed(2)} ${cmp} liquidation $${liquidation.toFixed(2)} (${side}) at ${push.publishTime.toISOString()}, before the deadline — REKT (source: ${push.source}).`,
    };
  }
  if (path && path.complete) {
    const extreme = side === "long" ? path.low : path.high;
    return {
      canResolve: true,
      winner: "no",
      reason: `${symbol}/USD never reached liquidation $${liquidation.toFixed(2)} (${side}) before the deadline — window ${side === "long" ? "low" : "high"} was $${extreme.toFixed(2)} — SURVIVE (source: ${path.source}).`,
    };
  }
  return {
    canResolve: false,
    winner: null,
    reason: path
      ? "Price history for the market window is still incomplete — no touch so far, but survival can't be confirmed yet. Keeper will retry."
      : "Price history for the market window is unavailable — refusing to resolve without it. Keeper will retry.",
  };
}

/**
 * Keeper cutoff (reviewer step 3) — status surface only, never a resolve.
 *
 * A market that is still unresolved 15 minutes past its deadline, with
 * window coverage still incomplete (so a resolve attempt would refuse
 * for incomplete coverage), is flagged "unresolved, needs manual review".
 * It is NOT auto-resolved: the window/touch/coverage rules above stay
 * exactly as they are, and the keeper keeps refusing until coverage
 * completes or a human reviews it.
 *
 * Never flags: a resolved market (including the proven record), a market
 * before its deadline, a market within 15 minutes past its deadline
 * (still retrying), a market whose path is complete, or a market whose
 * path/push already proves a touch (the keeper would resolve REKT).
 */
export const KEEPER_CUTOFF_MS = 15 * 60 * 1000;
export const MANUAL_REVIEW_STATUS = "unresolved, needs manual review";

export interface KeeperCutoffStatus {
  needsManualReview: boolean;
  status: string | null;
  reason: string | null;
}

export function keeperCutoffStatus(opts: {
  market: {
    deadline: string;
    resolved?: { winner: "yes" | "no"; txSignature: string; price: number; priceSource: string } | null;
    liquidation: number | null;
    side: "long" | "short";
  };
  now: Date;
  path: { low: number; high: number; complete: boolean; source: string } | null;
  push?: { price: number; publishTime: Date; source: string } | null;
}): KeeperCutoffStatus {
  const none: KeeperCutoffStatus = { needsManualReview: false, status: null, reason: null };
  const { market, now, path, push } = opts;
  if (market.resolved) return none;
  const deadline = new Date(market.deadline);
  if (now.getTime() < deadline.getTime() + KEEPER_CUTOFF_MS) return none;
  if (market.liquidation === null || !isFinite(market.liquidation) || market.liquidation <= 0) return none;
  const touches = (p: number) =>
    market.side === "long" ? p <= market.liquidation! : p >= market.liquidation!;
  // A proven touch resolves REKT even on a partial path — not a cutoff case.
  if (path) {
    const extreme = market.side === "long" ? path.low : path.high;
    if (touches(extreme)) return none;
  }
  if (push && push.publishTime.getTime() <= deadline.getTime() && touches(push.price)) return none;
  // Complete coverage resolves SURVIVE (no touch) — not a cutoff case.
  if (path && path.complete) return none;
  const reason = path
    ? "Price history for the market window is still incomplete 15 minutes past the deadline — no touch so far, but survival can't be confirmed."
    : "Price history for the market window is unavailable 15 minutes past the deadline — survival can't be confirmed.";
  return { needsManualReview: true, status: MANUAL_REVIEW_STATUS, reason };
}
