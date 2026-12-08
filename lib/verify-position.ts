/**
 * Server-side position lookup for /api/create-market.
 *
 * The client used to send entry / liquidation / side / symbol and the server
 * trusted them — a crafted POST could open a BTC market with a $40k liq
 * (instantly REKT vs a ~$140 SOL mark) or any made-up position. Now the
 * server re-reads the position itself and ignores client numbers.
 *
 * Order: Phoenix trader state (per-wallet, cheap) → Jupiter Perps cached
 * scan → the labelled DEMO whales (demo wallets only). SOL only: the market
 * settles on SOL/USD.
 */
import { deriveLeverage, phoenixMarkPrice, traderPositions } from "./phoenix";
import { getJupiterHunt } from "./jupiter";
import { buildWhaleBoard } from "./whales";
import type { Side } from "./liquidation";

export interface VerifiedPosition {
  side: Side;
  entry: number;
  liquidation: number;
  leverage: number;
  venue: "phoenix" | "jupiter" | "demo";
  demo: boolean;
}

const ok = (n: number) => isFinite(n) && n > 0;

export async function verifySolPosition(wallet: string): Promise<VerifiedPosition | null> {
  // 1. Phoenix — live trader state for this exact wallet.
  try {
    const ps = await traderPositions(wallet, ["SOL"]);
    const p = ps.find((x) => x.symbol === "SOL" && ok(x.entry) && ok(x.liquidation));
    if (p) {
      return { side: p.side, entry: p.entry, liquidation: p.liquidation, leverage: deriveLeverage(p.entry, p.liquidation, p.side), venue: "phoenix", demo: false };
    }
  } catch {
    // fall through to Jupiter
  }
  // 2. Jupiter Perps — the cached KV-backed scan (never blocks).
  try {
    const solMark = await phoenixMarkPrice("SOL");
    const jw = (await getJupiterHunt({ SOL: solMark })).whales.find((w) => w.authority === wallet && w.symbol === "SOL");
    if (jw && ok(jw.entry) && ok(jw.liquidation)) {
      return { side: jw.side, entry: jw.entry, liquidation: jw.liquidation, leverage: jw.leverage, venue: "jupiter", demo: false };
    }
  } catch {
    // fall through to demo
  }
  // 3. DEMO whales — only the fixed, labelled demo wallets; recomputed on the
  //    server from the live mark, never taken from the client.
  try {
    const mark = await phoenixMarkPrice("SOL");
    const d = buildWhaleBoard(mark, "phoenix-mark").whales.find((w) => w.walletAddress === wallet);
    if (d) return { side: d.side, entry: d.entry, liquidation: d.liquidation, leverage: d.leverage, venue: "demo", demo: true };
  } catch {
    // no mark → no demo position
  }
  return null;
}
