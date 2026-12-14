import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { EXPLORER_TX, proSymbolFor } from "@/lib/constants";
import { evaluateWindowKeeper, keeperCutoffStatus } from "@/lib/keeper";
import { getMarket, markResolved } from "@/lib/markets";
import { findResolveTxSignature, marketState } from "@/lib/pm-amm-helpers";
import { getSettlementPrice } from "@/lib/pyth";
import { windowPath } from "@/lib/pyth-history";
import { isValidPubkey, payerClient, readClient } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/resolve { marketId } — KEEPER ONLY. No UI button calls this
 * directly; the market page polls it automatically (≥15s, paused when the
 * tab is hidden). It:
 *  1. refuses before the deadline,
 *  2. refuses if the market has no liquidation price,
 *  3. reads the Pyth price PATH over [createdAt, deadline] (Pyth Pro
 *     History 1m candles for the market's symbol) plus the on-chain push
 *     price for the market's symbol (only if published before the
 *     deadline),
 *  4. resolves REKT if the price touched the liquidation price at any point
 *     in the window, SURVIVE only if the full window is covered with no
 *     touch, else refuses and retries — via the creator payer.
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
  const meta = await getMarket(marketId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  }
  if (meta.resolved) {
    return NextResponse.json({ alreadyResolved: true, ...meta.resolved, marketId });
  }

  // Self-heal: the market may already be resolved ON-CHAIN while the
  // stored record lost the resolution (a stale save overwrote it, or the
  // original markResolved write failed silently — kvSafe never throws).
  // The on-chain outcome is final and decides nothing here: copy it into
  // storage with its real evidence (window extreme + the actual resolve
  // tx recovered from history). If the chain read fails, fall through to
  // normal keeper evaluation rather than block resolution on the heal.
  try {
    const { client, connection } = readClient();
    const account = await client.fetchMarket(new PublicKey(marketId));
    const state = account ? marketState(account) : null;
    if (state?.resolved && state.winner) {
      const [path, settlement, resolveSig] = await Promise.all([
        windowPath(new Date(meta.createdAt), new Date(meta.deadline), proSymbolFor(meta.symbol)),
        getSettlementPrice(meta.symbol).catch(() => null),
        findResolveTxSignature(connection, new PublicKey(marketId)),
      ]);
      if (!resolveSig) {
        return NextResponse.json(
          {
            resolved: false,
            reason:
              "Market is resolved on-chain but the resolve transaction was not found in recent history — the stored record needs manual repair.",
            marketId,
            needsManualReview: true,
            manualReviewStatus: "resolved on-chain, record needs repair",
          },
          { status: 503 },
        );
      }
      const winnerExtreme = path ? (meta.side === "long" ? path.low : path.high) : null;
      const record = {
        winner: state.winner,
        txSignature: resolveSig,
        price: winnerExtreme ?? settlement?.price ?? 0,
        priceSource: path ? path.source : (settlement?.source ?? "on-chain"),
      };
      await markResolved(marketId, record);
      return NextResponse.json({
        alreadyResolved: true,
        healed: true,
        ...record,
        marketId,
        explorerUrl: EXPLORER_TX(resolveSig),
        reason: "Stored record repaired from the on-chain resolution.",
      });
    }
  } catch {
    // Chain read unavailable: normal keeper evaluation below still runs.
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

  // Window evidence: Pyth 1m path over [createdAt, deadline] for the
  // market's symbol + the on-chain push price for the market's symbol
  // (counted only if published before the deadline). The outcome is the
  // same no matter who calls this or how long after the deadline.
  const [path, settlement] = await Promise.all([
    windowPath(new Date(meta.createdAt), deadline, proSymbolFor(meta.symbol)),
    getSettlementPrice(meta.symbol),
  ]);
  const decision = evaluateWindowKeeper({
    now,
    deadline,
    liquidation: meta.liquidation,
    side: meta.side,
    symbol: meta.symbol,
    path,
    push: settlement
      ? { price: settlement.price, publishTime: new Date(settlement.publishTime * 1000), source: settlement.source }
      : null,
  });
  if (!decision.canResolve || !decision.winner) {
    // Keeper cutoff: unresolved 15+ min past the deadline with incomplete
    // coverage is flagged for manual review — still refused, never resolved.
    const cutoff = keeperCutoffStatus({
      market: meta,
      now,
      path,
      push: settlement
        ? { price: settlement.price, publishTime: new Date(settlement.publishTime * 1000), source: settlement.source }
        : null,
    });
    if (cutoff.needsManualReview) {
      return NextResponse.json(
        {
          resolved: false,
          reason: cutoff.reason,
          marketId,
          needsManualReview: true,
          manualReviewStatus: cutoff.status,
          manualReviewReason: cutoff.reason,
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ resolved: false, reason: decision.reason, marketId }, { status: 503 });
  }
  const winnerExtreme = path ? (meta.side === "long" ? path.low : path.high) : null;
  const evidencePrice = winnerExtreme ?? settlement?.price ?? 0;
  const evidenceSource = path ? path.source : (settlement?.source ?? "unknown");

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
      price: evidencePrice,
      priceSource: evidenceSource,
    };
    await markResolved(marketId, result);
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
