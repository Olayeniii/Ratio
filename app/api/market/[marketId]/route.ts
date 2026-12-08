import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getMarket } from "@/lib/markets";
import { marketState } from "@/lib/pm-amm-helpers";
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
  try {
    const { client } = readClient();
    const account = await client.fetchMarket(new PublicKey(marketId));
    if (!account) return NextResponse.json({ error: "Market account not found on-chain." }, { status: 404 });
    const state = marketState(account);
    return NextResponse.json({
      ...meta,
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
    return NextResponse.json({ ...meta, live: false, liveError: msg });
  }
}
