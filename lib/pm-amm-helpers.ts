/**
 * pm-AMM market helpers: current state, exact swap quotes in all 6 directions,
 * and batched market reads. Adapted from the OFFICIAL pm-AMM kit file
 * (predict-pm-amm.dev) — not Pulse/PythMarkets code.
 *
 * Why it exists: on-chain reserves are stored as of `lastAccrualTs`, and every
 * swap first accrues (liquidity decays as L_eff = L_0·√(T−t)). Quoting the
 * stored reserves against today's L_eff over-promises output by a few % on a
 * market that hasn't traded for a while, so a tight `minOutput` fails with
 * `SlippageExceeded (6007)`. `marketState()` rescales the reserves to `now`
 * the way the program does, and `quoteSwap()` reproduces the program's swap
 * math, fee included.
 *
 * Deps: @pm-amm/sdk (math only), @solana/web3.js
 */
import type { Connection, PublicKey } from "@solana/web3.js";
import type { MarketAccount, PmAmmClient, SwapDirection } from "@pm-amm/sdk";
import { capitalPhi, i80f48ToNumber, phi } from "@pm-amm/sdk/math";
import bs58 from "bs58";
import { PROGRAM_ID } from "./constants";

const FEE_BPS = 200; // 2% on the USDC leg; YES<->NO is free
const Z_CLAMP = 5.9; // the program clamps the sell-side z to ±5.9

export interface MarketState {
  /** YES / NO reserves rescaled to `now` (raw 6-dp units). */
  x: number;
  y: number;
  lEff: number;
  /** YES price in [0, 1] (the winning side once resolved). */
  price: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  /** Market.winningSide: 0 = unresolved, 1 = YES, 2 = NO. */
  winner: "yes" | "no" | null;
}

const nowSecs = () => Math.floor(Date.now() / 1000);

/** State of a market as the program would see it at `now` (after accrual). */
export function marketState(m: MarketAccount, now = nowSecs()): MarketState {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
  const price = winner ? (winner === "yes" ? 1 : 0) : lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return { x, y, lEff, price, secondsLeft, expired: secondsLeft === 0, resolved: m.resolved, winner };
}

// ---- the pm-AMM curve: x = L(uΦ(u)+φ(u)−u), y = L(uΦ(u)+φ(u)), u = (y−x)/L ----

const base = (u: number) => u * capitalPhi(u) + phi(u);

/** Solve base(u) = t (base is increasing) by bisection. */
function solveU(f: (u: number) => number, target: number, increasing: boolean): number {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const xFromY = (y: number, L: number) => y - L * solveU(base, y / L, true);
const yFromX = (x: number, L: number) => {
  const u = solveU((v) => base(v) - v, x / L, false);
  return x + u * L;
};

/** Gross curve output for `dIn` (raw units, after the input fee). */
function curveOut(s: MarketState, dir: SwapDirection, dIn: number): number {
  const { x, y, lEff: L } = s;
  const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));
  switch (dir) {
    case "usdcToYes":
      return dIn + (x - xFromY(y + dIn, L));
    case "usdcToNo":
      return dIn + (y - yFromX(x + dIn, L));
    case "yesToUsdc":
      return y - L * base(clampZ((y - x - dIn) / L));
    case "noToUsdc": {
      const z = clampZ((y - x + dIn) / L);
      return x - L * (base(z) - z);
    }
    case "yesToNo":
      return y - yFromX(x + dIn, L);
    case "noToYes":
      return x - xFromY(y + dIn, L);
  }
}

export interface SwapQuote {
  /** What the user receives, raw 6-dp units (net of the 2% fee). */
  out: number;
  /** Fee charged on the USDC leg, raw units. */
  fee: number;
  /** out / amountIn. */
  avgPrice: number;
}

/**
 * Exact quote for `client.send.swap(market, direction, amountIn, minOutput)`.
 * `amountIn` in raw 6-dp units (5_000_000 = 5 mUSDC or 5 tokens).
 */
export function quoteSwap(
  m: MarketAccount,
  direction: SwapDirection,
  amountIn: number,
  now = nowSecs(),
): SwapQuote {
  const s = marketState(m, now);
  if (s.resolved || s.expired) throw new Error("market is resolved or expired: no swaps");
  const usdcIn = direction === "usdcToYes" || direction === "usdcToNo";
  const usdcOut = direction === "yesToUsdc" || direction === "noToUsdc";
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0;
  const gross = Math.max(Math.floor(curveOut(s, direction, amountIn - feeIn)), 0);
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0;
  const out = gross - feeOut;
  return { out, fee: feeIn + feeOut, avgPrice: amountIn > 0 ? out / amountIn : 0 };
}

/** `minOutput` for a swap with `slippageBps` tolerance (default 1%). */
export function minOutput(q: SwapQuote, slippageBps = 100): number {
  return Math.floor((q.out * (10_000 - slippageBps)) / 10_000);
}

export interface PriceAfterSwap {
  /** YES price in [0, 1] after the hypothetical buy. */
  priceYes: number;
  /** Tokens the buyer would receive, raw 6-dp units (net of fee). */
  out: number;
  /** Fee charged on the USDC leg, raw units. */
  fee: number;
}

/**
 * Price after a hypothetical USDC buy of one side — the same curve as
 * quoteSwap (same marketState, same 2% fee, same internal xFromY/yFromX),
 * so the Market Maker View simulator and the trade path can never
 * disagree. A buy of 0 returns the current price. Throws on a resolved
 * or expired market, like quoteSwap.
 *
 * `amountIn` in raw 6-dp units (100_000_000 = 100 mUSDC).
 */
export function priceAfterSwap(
  m: MarketAccount,
  direction: "usdcToYes" | "usdcToNo",
  amountIn: number,
  now = nowSecs(),
): PriceAfterSwap {
  const q = quoteSwap(m, direction, amountIn, now);
  const s = marketState(m, now);
  const netIn = Math.max(amountIn - q.fee, 0);
  if (s.lEff <= 0) return { priceYes: s.price, out: q.out, fee: q.fee };
  const { x, y, lEff: L } = s;
  const yAfter = direction === "usdcToYes" ? y + netIn : yFromX(x + netIn, L);
  const xAfter = direction === "usdcToYes" ? xFromY(y + netIn, L) : x + netIn;
  return { priceYes: capitalPhi((yAfter - xAfter) / L), out: q.out, fee: q.fee };
}

/** Anchor discriminator for pm-AMM `resolve_market` (IDL src/idl/pm_amm.json). */
export const RESOLVE_MARKET_DISCRIMINATOR = [155, 23, 80, 173, 46, 74, 23, 239];

/**
 * Find the transaction that resolved a market, by scanning the market
 * PDA's recent signatures for a pm-AMM `resolve_market` instruction
 * (top-level or inner). Returns the signature, or null when no resolve
 * instruction appears in the scanned window. Used to repair a stored
 * resolution record that was lost: the on-chain account carries the
 * winner but not the resolve tx, so the tx is recovered from history —
 * never invented.
 */
export async function findResolveTxSignature(
  connection: Connection,
  marketPda: PublicKey,
  limit = 50,
): Promise<string | null> {
  const sigs = await connection.getSignaturesForAddress(marketPda, { limit });
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await connection.getTransaction(s.signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) continue;
    const msg = tx.transaction.message;
    const accountKeys = msg.staticAccountKeys;
    const matches = (programIdIndex: number, data: Uint8Array): boolean => {
      if (!accountKeys[programIdIndex]?.equals(PROGRAM_ID)) return false;
      if (data.length < RESOLVE_MARKET_DISCRIMINATOR.length) return false;
      return RESOLVE_MARKET_DISCRIMINATOR.every((b, i) => data[i] === b);
    };
    const topLevel = msg.compiledInstructions.some((ix) =>
      matches(ix.programIdIndex, ix.data),
    );
    // Inner-instruction data arrives base58-encoded, unlike the
    // top-level compiled instructions' raw bytes.
    const inner = (tx.meta?.innerInstructions ?? []).some((group) =>
      group.instructions.some((ix) => matches(ix.programIdIndex, bs58.decode(ix.data))),
    );
    if (topLevel || inner) return s.signature;
  }
  return null;
}

/**
 * Read many markets in ONE RPC call (the public devnet RPC rate-limits hard).
 * Returns null for addresses that aren't markets.
 */
export async function fetchMarkets(
  client: PmAmmClient,
  pdas: PublicKey[],
): Promise<(MarketAccount | null)[]> {
  const ns = client.program.account as unknown as {
    market: { fetchMultiple(a: PublicKey[]): Promise<(MarketAccount | null)[]> };
  };
  return ns.market.fetchMultiple(pdas);
}
