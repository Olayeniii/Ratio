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

/**
 * Window keeper — matches the stated rule exactly:
 *   "REKT if SOL hits the whale's liquidation price before the deadline,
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
}): KeeperDecision {
  const { now, deadline, liquidation, side, path, push } = opts;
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
        reason: `SOL/USD window ${side === "long" ? "low" : "high"} $${extreme.toFixed(2)} ${cmp} liquidation $${liquidation.toFixed(2)} (${side}) before the deadline — REKT (source: ${path.source}).`,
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
      reason: `SOL/USD never reached liquidation $${liquidation.toFixed(2)} (${side}) before the deadline — window ${side === "long" ? "low" : "high"} was $${extreme.toFixed(2)} — SURVIVE (source: ${path.source}).`,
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
