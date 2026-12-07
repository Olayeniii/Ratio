/**
 * Liquidation math — pure functions, unit-tested.
 *
 * A LONG liquidates BELOW its entry, a SHORT liquidates ABOVE it.
 * (The v1 spec example "20x long, entry $180, liquidation $195" was
 * inverted — a long never liquidates above its entry.)
 *
 * Rough liquidation estimate for an isolated perp position, ignoring
 * maintenance-margin and funding (labelled as an estimate in the UI):
 *   long:  liq ≈ entry * (1 - 1/leverage)
 *   short: liq ≈ entry * (1 + 1/leverage)
 * A 0.9 safety factor keeps the estimate inside the true boundary.
 *
 * Distance to liquidation, from the live mark price:
 *   long:  (mark - liq) / mark
 *   short: (liq - mark) / mark
 * 0 means at the liquidation price; negative means already liquidated.
 */
export type Side = "long" | "short";

export function liquidationPrice(entry: number, leverage: number, side: Side): number {
  if (!isFinite(entry) || entry <= 0) throw new Error("entry must be a positive price");
  if (!isFinite(leverage) || leverage < 1) throw new Error("leverage must be >= 1");
  const f = 0.9 / leverage;
  return side === "long" ? entry * (1 - f) : entry * (1 + f);
}

/** Fraction of the mark price remaining before liquidation (0 = liquidated). */
export function distanceToLiquidation(mark: number, liq: number, side: Side): number {
  if (!isFinite(mark) || mark <= 0) throw new Error("mark must be a positive price");
  if (!isFinite(liq) || liq <= 0) throw new Error("liquidation price must be positive");
  return side === "long" ? (mark - liq) / mark : (liq - mark) / mark;
}

/** Distance as a 0–100% bar value, clamped. Negative (already rekt) shows as 0. */
export function distancePct(mark: number, liq: number, side: Side): number {
  return Math.max(0, Math.min(100, distanceToLiquidation(mark, liq, side) * 100));
}

export function isLiquidated(mark: number, liq: number, side: Side): boolean {
  return side === "long" ? mark <= liq : mark >= liq;
}

/** Human sentence for the distance bar. Side-aware: a short liquidates ABOVE. */
export function distanceText(dist: number | null, side: Side): string {
  if (dist === null) return "Waiting on the live mark price…";
  if (dist <= 0) return "Mark is AT or PAST the liquidation price — this whale is already rekt.";
  return side === "long"
    ? `Mark is ${(dist * 100).toFixed(1)}% above the liquidation price. The bar fills as the whale gets closer to rekt.`
    : `Mark is ${(dist * 100).toFixed(1)}% below the liquidation price. The bar fills as the whale gets closer to rekt.`;
}

export function truncAddress(addr: string, head = 4, tail = 4): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

import bs58 from "bs58";

/** Solana base58 address validation (32 bytes, no 0/O/I/l). */
export function isValidSolanaAddress(s: string): boolean {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(s)) return false;
  try {
    return bs58.decode(s).length === 32;
  } catch {
    return false;
  }
}

/** "Friday 8pm UTC" style label for a deadline. */
export function deadlineLabel(d: Date): string {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const hh = d.getUTCHours();
  const ampm = hh >= 12 ? "pm" : "am";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${days[d.getUTCDay()]} ${h12}${ampm} UTC`;
}

/** Next Friday 20:00 UTC from now (the market question's default deadline). */
export function nextFriday8pmUTC(now = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(20, 0, 0, 0);
  const add = (5 - d.getUTCDay() + 7) % 7;
  if (add === 0 && d.getTime() <= now.getTime()) d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCDate(d.getUTCDate() + add);
  return d;
}

/**
 * Payout if a side wins, recomputed from the actual trade — never hardcoded.
 * pm-AMM winning shares redeem at 1 mUSDC each, so the claim is the number
 * of shares bought (raw 6-dp units → human mUSDC). Losing shares pay 0.
 */
export function claimIfWins(sharesRaw: number, winner: "yes" | "no", side: "yes" | "no"): number {
  if (winner !== side) return 0;
  return sharesRaw / 1_000_000;
}
