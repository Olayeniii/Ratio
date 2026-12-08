import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { KEEPER_CUTOFF_MS, keeperCutoffStatus } from "@/lib/keeper";
import { getMarket } from "@/lib/markets";
import { marketState } from "@/lib/pm-amm-helpers";
import { getSettlementPrice } from "@/lib/pyth";
import { windowPath } from "@/lib/pyth-history";
import { proSymbolFor } from "@/lib/constants";
import { isValidPubkey, readClient } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/market/[marketId] — live on-chain state + stored metadata. */
export async function GET(_req: NextRequest, { params }: { params: { marketId: string } }) {
  const marketId = params.marketId;
  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId is required" }, { status: 400 });
  }
  const meta = await getMarket(marketId);
  if (!meta) return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });

  // Keeper cutoff, status only: unresolved 15+ min past the deadline with
  // incomplete window coverage is flagged "unresolved, needs manual review".
  // Checked only once the cutoff is reached, so live markets pay no extra
  // Pyth fetch; a failed coverage read counts as incomplete (unavailable).
  const now = new Date();
  let needsManualReview = false;
  let manualReviewStatus: string | null = null;
  let manualReviewReason: string | null = null;
  if (!meta.resolved && now.getTime() >= new Date(meta.deadline).getTime() + KEEPER_CUTOFF_MS) {
    try {
      const [path, settlement] = await Promise.all([
        windowPath(new Date(meta.createdAt), new Date(meta.deadline), proSymbolFor(meta.symbol)),
        getSettlementPrice(meta.symbol).catch(() => null),
      ]);
      const cutoff = keeperCutoffStatus({
        market: meta,
        now,
        path,
        push: settlement
          ? { price: settlement.price, publishTime: new Date(settlement.publishTime * 1000), source: settlement.source }
          : null,
      });
      needsManualReview = cutoff.needsManualReview;
      manualReviewStatus = cutoff.status;
      manualReviewReason = cutoff.reason;
    } catch {
      // Coverage unreadable past the cutoff: flag it, don't crash the read.
      needsManualReview = true;
      manualReviewStatus = "unresolved, needs manual review";
      manualReviewReason =
        "Price history for the market window is unavailable 15 minutes past the deadline — survival can't be confirmed.";
    }
  }
  const cutoffFields = { needsManualReview, manualReviewStatus, manualReviewReason };

  try {
    const { client } = readClient();
    const account = await client.fetchMarket(new PublicKey(marketId));
    if (!account) return NextResponse.json({ error: "Market account not found on-chain." }, { status: 404 });
    const state = marketState(account);
    return NextResponse.json({
      ...meta,
      ...cutoffFields,
      yesPrice: state.price,
      noPrice: 1 - state.price,
      secondsLeft: state.secondsLeft,
      expired: state.expired,
      resolvedOnChain: state.resolved,
      winnerOnChain: state.winner,
      live: true,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ...meta, ...cutoffFields, live: false, liveError: msg });
  }
}
