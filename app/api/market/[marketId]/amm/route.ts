import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { buildCurve, type CurvePoint } from "@/lib/amm";
import { getMarket } from "@/lib/markets";
import { marketState, priceAfterSwap, quoteSwap } from "@/lib/pm-amm-helpers";
import { isValidPubkey, readClient } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/market/[marketId]/amm?amount=100&side=rekt|survive
 *
 * Live pm-AMM state for the Market Maker View: on-chain reserves
 * (rescaled by accrual, via marketState), the price curve (buildCurve),
 * and — when amount+side are given — the exact quote for a hypothetical
 * bet (quoteSwap + priceAfterSwap, same math as the trade path).
 *
 * Nothing here settles or resolves anything: read-only, no signing.
 * A resolved/expired market still returns its state, with
 * tradable: false and no curve/quote — the curve is closed.
 * When the on-chain read fails, the stored metadata is returned with
 * live: false so the page can say so instead of inventing a curve.
 */
export async function GET(req: NextRequest, { params }: { params: { marketId: string } }) {
  const marketId = params.marketId;
  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId is required" }, { status: 400 });
  }
  const meta = await getMarket(marketId);
  if (!meta) return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });

  const { searchParams } = new URL(req.url);
  const amountRaw = searchParams.get("amount");
  const amountUsdc =
    amountRaw !== null && amountRaw !== "" ? Number(amountRaw) : null;
  const sideParam = searchParams.get("side");
  const side = sideParam === "survive" ? "survive" : "rekt";

  const base = {
    marketId: meta.marketId,
    numericId: meta.numericId ?? null,
    question: meta.question,
    symbol: meta.symbol,
    side: meta.side,
    entry: meta.entry,
    liquidation: meta.liquidation,
    deadline: meta.deadline,
    createdAt: meta.createdAt,
    volumeUsdc: meta.volumeUsdc,
    trades: meta.trades,
    resolved: meta.resolved ?? null,
    provenRecord: meta.provenRecord ?? false,
  };

  let account;
  try {
    const { client } = readClient();
    account = await client.fetchMarket(new PublicKey(marketId));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ...base, live: false, liveError: msg, tradable: false, curve: null, quote: null });
  }
  if (!account) {
    return NextResponse.json({
      ...base,
      live: false,
      liveError: "Market account not found on-chain.",
      tradable: false,
      curve: null,
      quote: null,
    });
  }

  const state = marketState(account);
  const tradable = !state.resolved && !state.expired;

  let curve: CurvePoint[] | null = null;
  if (tradable) {
    try {
      curve = buildCurve(account);
    } catch {
      curve = null;
    }
  }

  let quote = null;
  if (tradable && amountUsdc !== null && Number.isFinite(amountUsdc) && amountUsdc > 0 && amountUsdc <= 10_000) {
    try {
      const amountIn = Math.round(amountUsdc * 1_000_000);
      const direction = side === "rekt" ? "usdcToYes" : "usdcToNo";
      const q = quoteSwap(account, direction, amountIn);
      const after = priceAfterSwap(account, direction, amountIn);
      quote = {
        amountUsdc,
        side,
        outTokens: q.out / 1_000_000,
        feeUsdc: q.fee / 1_000_000,
        priceBefore: state.price,
        priceAfter: after.priceYes,
      };
    } catch {
      quote = null;
    }
  }

  return NextResponse.json({
    ...base,
    live: true,
    tradable,
    yesPrice: state.price,
    noPrice: 1 - state.price,
    reserveYesUsdc: state.x / 1_000_000,
    reserveNoUsdc: state.y / 1_000_000,
    poolUsdc: (state.x + state.y) / 1_000_000,
    secondsLeft: state.secondsLeft,
    expired: state.expired,
    resolvedOnChain: state.resolved,
    winnerOnChain: state.winner,
    curve,
    quote,
  });
}
