import { NextRequest, NextResponse } from "next/server";
import { DEMO_TRADE_USDC } from "@/lib/constants";
import { getMarket } from "@/lib/markets";
import { prepareTradeTx } from "@/lib/prepare-trade";
import { isValidPubkey } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trade/prepare { marketId, side: "yes"|"no", amountUsdc?, wallet }
 *
 * Wallet-signed trade path (Esta 2026-12-07 17:47: wallet adapter, Phantom
 * + Solflare, burner stays the demo path). The server builds the swap
 * transaction via lib/prepare-trade (shared with the Blink action) and
 * returns it UNSIGNED for the user's wallet to sign. The server never
 * signs and never sees the user's keys. Amounts are mUSDC, default 5.
 *
 * The client then: decodeUnsignedTx (feePayer + unsigned checks) →
 * sendTransaction via the adapter → confirm → POST /api/trade/record.
 * Nothing is recorded until the tx is confirmed on-chain.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const marketId = typeof body.marketId === "string" ? body.marketId : "";
  const side = body.side === "no" ? "no" : body.side === "yes" ? "yes" : null;
  const wallet = typeof body.wallet === "string" ? body.wallet : "";
  const amountUsdc =
    typeof body.amountUsdc === "number" && body.amountUsdc > 0 ? body.amountUsdc : DEMO_TRADE_USDC;

  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId (market PDA) is required" }, { status: 400 });
  }
  if (!side) {
    return NextResponse.json({ error: 'side must be "yes" or "no"' }, { status: 400 });
  }
  if (!wallet || !isValidPubkey(wallet)) {
    return NextResponse.json({ error: "valid wallet (signer pubkey) is required" }, { status: 400 });
  }
  const meta = await getMarket(marketId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown marketId — create it via /api/create-market first." }, { status: 404 });
  }
  if (meta.resolved) {
    return NextResponse.json({ error: `Market already resolved ${meta.resolved.winner.toUpperCase()} — no more trades.` }, { status: 409 });
  }

  try {
    const prepared = await prepareTradeTx({ marketId, side, amountUsdc, wallet });
    return NextResponse.json(prepared);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Preserved from the pre-refactor route: a market whose account is
    // missing on-chain is a 404, everything else upstream is a 502.
    if (msg === "Market account not found on-chain.") {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json({ error: `Could not prepare trade: ${msg}` }, { status: 502 });
  }
}
