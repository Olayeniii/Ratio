import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { EXPLORER_TX } from "@/lib/constants";
import { evaluateKeeper } from "@/lib/keeper";
import { getMarket, markResolved } from "@/lib/markets";
import { getSettlementPrice } from "@/lib/pyth";
import { isValidPubkey, payerClient } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/resolve { marketId } — KEEPER ONLY. No UI button calls this
 * directly; the market page polls it automatically (≥15s, paused when the
 * tab is hidden). It:
 *  1. refuses before the deadline,
 *  2. refuses if the market has no liquidation price,
 *  3. fetches the settlement price ONLY from the on-chain Pyth push
 *     PriceUpdateV2 account (7UVim…, SOL/USD) — and refuses if it is stale
 *     (>60s) or unavailable,
 *  4. resolves REKT if the mark touched the liquidation price for the
 *     position's side, else SURVIVE, via the creator payer.
 *
 * Hermes is NOT used (403 with the trial key, 401 without). There is NO
 * Jupiter fallback for settlement. Never resolves on a fake/stale price.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const marketId = typeof body.marketId === "string" ? body.marketId : "";
  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId (market PDA) is required" }, { status: 400 });
  }
  const meta = getMarket(marketId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  }
  if (meta.resolved) {
    return NextResponse.json({ alreadyResolved: true, ...meta.resolved, marketId });
  }

  const now = new Date();
  const deadline = new Date(meta.deadline);
  if (now.getTime() < deadline.getTime()) {
    return NextResponse.json({
      resolved: false,
      reason: `Deadline not reached (ends ${deadline.toISOString()}). Keeper will resolve after the deadline.`,
      marketId,
    });
  }
  if (meta.liquidation === null || meta.liquidation === undefined) {
    return NextResponse.json({
      resolved: false,
      reason: "No liquidation price stored for this market — keeper cannot evaluate a liquidation without one.",
      marketId,
    });
  }

  const settlement = await getSettlementPrice();
  const decision = evaluateKeeper({
    now,
    deadline,
    liquidation: meta.liquidation,
    side: meta.side,
    price: settlement?.price ?? null,
    priceSource: settlement?.source ?? "pyth-push-devnet (unavailable)",
    priceAgeSecs: settlement?.ageSecs ?? null,
  });
  if (!decision.canResolve || !decision.winner) {
    return NextResponse.json({ resolved: false, reason: decision.reason, marketId }, { status: 503 });
  }

  const pc = payerClient();
  if (!pc) {
    return NextResponse.json(
      { resolved: false, reason: "Keeper decision made but no payer configured to sign resolveMarket — set PAYER_SECRET_KEY.", decision: decision.reason, marketId },
      { status: 503 },
    );
  }

  try {
    const market = new PublicKey(marketId);
    const sig = await pc.client.send.resolveMarket(market, decision.winner);
    const result = {
      winner: decision.winner,
      txSignature: sig,
      price: settlement!.price,
      priceSource: settlement!.source,
    };
    markResolved(marketId, result);
    return NextResponse.json({
      resolved: true,
      marketId,
      ...result,
      explorerUrl: EXPLORER_TX(sig),
      reason: decision.reason,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ resolved: false, reason: `resolveMarket failed: ${msg}`, marketId }, { status: 502 });
  }
}
