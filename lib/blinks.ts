import type { MarketMeta } from "./markets";

/**
 * Blinks (Solana Actions) for Ratio markets — the pure helpers behind
 * GET/POST /api/actions/market/[id].
 *
 * A Blink turns one market into a shareable link: paste it in X, Discord
 * or Telegram and it unfurls into REKT / SURVIVE buttons that hand the
 * wallet an UNSIGNED bet transaction to sign. Same prepare path as the
 * in-app wallet trade (lib/prepare-trade) — no duplicate swap logic.
 *
 * Open markets only: a resolved or expired market gets an error, never
 * a transaction. Devnet only — bets are mUSDC stakes, no real money.
 * See the Solana Actions spec (actions.json at the site root maps
 * /api/actions/market/*) and /tools/blinks for usage.
 */

/** Preset Blink bet sizes, mUSDC. 5 is the demo bet size. */
export const BLINK_AMOUNTS = [5, 25, 100] as const;
/** Custom amounts via the Blink input field are clamped to this range. */
export const BLINK_MIN_AMOUNT = 1;
export const BLINK_MAX_AMOUNT = 1000;

export type BlinkSide = "yes" | "no";

export interface BlinkParams {
  side: BlinkSide;
  amount: number;
}

/**
 * Parse + validate ?side=yes|no&amount=N from an action URL. Amount
 * defaults to the demo bet (5 mUSDC) when absent. Throws with a
 * user-facing message on anything invalid.
 */
export function parseBlinkParams(search: URLSearchParams): BlinkParams {
  const sideRaw = search.get("side");
  if (sideRaw !== "yes" && sideRaw !== "no") {
    throw new Error("Pick a side: side=yes bets REKT, side=no bets SURVIVE.");
  }
  const amountRaw = search.get("amount");
  const amount = amountRaw === null ? 5 : Number(amountRaw);
  if (!Number.isFinite(amount) || amount < BLINK_MIN_AMOUNT || amount > BLINK_MAX_AMOUNT) {
    throw new Error(`Amount must be ${BLINK_MIN_AMOUNT}–${BLINK_MAX_AMOUNT} mUSDC.`);
  }
  return { side: sideRaw, amount };
}

/**
 * Why a market can't take Blink bets, or null when it can. A resolved
 * market names its winner; an expired one says the deadline passed.
 */
export function blinkClosedReason(meta: MarketMeta, now = new Date()): string | null {
  if (meta.resolved) {
    return `Market already resolved ${meta.resolved.winner === "yes" ? "REKT" : "SURVIVE"} — no more bets.`;
  }
  if (new Date(meta.deadline).getTime() <= now.getTime()) {
    return "Market deadline has passed — no more bets.";
  }
  return null;
}

/** Absolute action URL for a market, e.g. https://ratio.iyforge.xyz/api/actions/market/<id>. */
export function blinkActionUrl(origin: string, marketId: string): string {
  return `${origin.replace(/\/$/, "")}/api/actions/market/${encodeURIComponent(marketId)}`;
}

/** dial.to wrapper — the shareable Blink link for a market. */
export function dialToUrl(actionUrl: string): string {
  return `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
}

export interface BlinkActionLink {
  label: string;
  href: string;
  parameters?: { name: string; label: string; required: boolean; type: "number" }[];
}

export interface BlinkMetadata {
  icon: string;
  title: string;
  description: string;
  label: string;
  links: { actions: BlinkActionLink[] };
}

/**
 * GET metadata for one OPEN market (Solana Actions ActionGetResponse).
 * Six preset buttons (REKT/SURVIVE × 5/25/100 mUSDC) plus a custom-amount
 * input per side — the custom href carries the {amount} template the
 * spec requires, filled in by the Blink client on submit.
 */
export function buildBlinkMetadata(origin: string, meta: MarketMeta): BlinkMetadata {
  const base = blinkActionUrl(origin, meta.marketId);
  const deadline = new Date(meta.deadline).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
  const actions: BlinkActionLink[] = [];
  for (const side of ["yes", "no"] as const) {
    const sideLabel = side === "yes" ? "REKT" : "SURVIVE";
    for (const amount of BLINK_AMOUNTS) {
      actions.push({
        label: `${sideLabel} ${amount} mUSDC`,
        href: `${base}?side=${side}&amount=${amount}`,
      });
    }
    actions.push({
      label: `${sideLabel} custom amount`,
      href: `${base}?side=${side}&amount={amount}`,
      parameters: [
        { name: "amount", label: `mUSDC amount (${BLINK_MIN_AMOUNT}–${BLINK_MAX_AMOUNT})`, required: true, type: "number" },
      ],
    });
  }
  return {
    icon: `${origin.replace(/\/$/, "")}/apple-touch-icon.png`,
    title: `Ratio: ${meta.question}`,
    description:
      `${meta.symbol} ${meta.side} · entry $${meta.entry} · liquidation $${meta.liquidation} · ends ${deadline} WAT. ` +
      `Bet REKT if the whale gets liquidated before the deadline, SURVIVE if it doesn't. ` +
      `Solana devnet · mUSDC stakes, no real money.`,
    label: "Bet on this whale",
    links: { actions },
  };
}
