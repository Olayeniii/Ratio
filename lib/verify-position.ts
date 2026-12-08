/**
 * Server-side position lookup for /api/create-market.
 *
 * The client used to send entry / liquidation / side / symbol and the server
 * trusted them — a crafted POST could open a BTC market with a $40k liq
 * (instantly REKT vs a ~$140 SOL mark) or any made-up position. Now the
 * server re-reads the position itself and ignores client numbers.
 *
 * Order: Phoenix trader state (per-wallet, cheap) → Jupiter Perps cached
 * scan → the labelled DEMO whales (demo wallets only). The position's
 * symbol decides the settlement feed: SOL markets settle on SOL/USD,
 * BTC on BTC/USD, ETH on ETH/USD — each read from its own Pyth feed, never
 * priced against another symbol's mark.
 */
import { deriveLeverage, phoenixMarkPrice, traderPositions } from "./phoenix";
import { getJupiterHunt } from "./jupiter";
import { buildWhaleBoard } from "./whales";
import { isBettableSymbol, type BettableSymbol } from "./constants";
import type { Side } from "./liquidation";

export interface VerifiedPosition {
  side: Side;
  entry: number;
  liquidation: number;
  leverage: number;
  venue: "phoenix" | "jupiter" | "demo";
  demo: boolean;
  symbol: BettableSymbol;
}

const ok = (n: number) => isFinite(n) && n > 0;

export async function verifyPosition(wallet: string, symbol: string): Promise<VerifiedPosition | null> {
  const sym: BettableSymbol = isBettableSymbol(symbol) ? symbol : "SOL";
  // 1. Phoenix — live trader state for this exact wallet.
  try {
    const ps = await traderPositions(wallet, [sym]);
    const p = ps.find((x) => x.symbol === sym && ok(x.entry) && ok(x.liquidation));
    if (p) {
      return { side: p.side, entry: p.entry, liquidation: p.liquidation, leverage: deriveLeverage(p.entry, p.liquidation, p.side), venue: "phoenix", demo: false, symbol: sym };
    }
  } catch {
    // fall through to Jupiter
  }
  // 2. Jupiter Perps — the cached KV-backed scan (never blocks).
  try {
    const mark = await phoenixMarkPrice(sym);
    const jw = (await getJupiterHunt({ [sym]: mark })).whales.find((w) => w.authority === wallet && w.symbol === sym);
    if (jw && ok(jw.entry) && ok(jw.liquidation)) {
      return { side: jw.side, entry: jw.entry, liquidation: jw.liquidation, leverage: jw.leverage, venue: "jupiter", demo: false, symbol: sym };
    }
  } catch {
    // fall through to demo
  }
  // 3. DEMO whales — only the fixed, labelled demo wallets; recomputed on the
  //    server from the live mark for this symbol, never taken from the client.
  try {
    const mark = await phoenixMarkPrice(sym);
    const d = buildWhaleBoard(mark, "phoenix-mark", sym).whales.find((w) => w.walletAddress === wallet);
    if (d) return { side: d.side, entry: d.entry, liquidation: d.liquidation, leverage: d.leverage, venue: "demo", demo: true, symbol: sym };
  } catch {
    // no mark → no demo position
  }
  return null;
}

/** Back-compat: SOL positions only. */
export async function verifySolPosition(wallet: string): Promise<VerifiedPosition | null> {
  return verifyPosition(wallet, "SOL");
}
