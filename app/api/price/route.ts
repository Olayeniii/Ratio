import { NextRequest, NextResponse } from "next/server";
import { getSettlementPrice } from "@/lib/pyth";
import { SYMBOL_FEEDS, isBettableSymbol, type BettableSymbol } from "@/lib/constants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/price?symbol=SOL — live price from the on-chain Pyth push feed for that symbol. 503 if stale/missing. */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("symbol") ?? "SOL";
  const upper = raw.toUpperCase();
  const symbol: BettableSymbol = isBettableSymbol(upper) ? upper : "SOL";
  const feed = SYMBOL_FEEDS[symbol];
  const p = await getSettlementPrice(symbol);
  if (!p) {
    return NextResponse.json(
      {
        error:
          `No fresh Pyth push price available (account ${feed.pushAccount} stale or unreachable, max age 60s).`,
        source: "pyth-push-devnet",
        symbol: feed.label,
      },
      { status: 503 },
    );
  }
  // `symbol` after the spread: the response keeps the display label
  // ("SOL/USD"), not the SettlementPrice's bare symbol ("SOL").
  return NextResponse.json({ ...p, symbol: feed.label, feedId: feed.feedId });
}
