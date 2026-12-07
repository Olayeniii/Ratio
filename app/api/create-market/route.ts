import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_DEPOSIT_USDC, DEFAULT_INITIAL_PRICE_BPS, EXPLORER_TX, MIN_DURATION_SECS } from "@/lib/constants";
import { deadlineLabel, isValidSolanaAddress, truncAddress, type Side } from "@/lib/liquidation";
import { getMarket, onChainName, saveMarket, whaleMarketName } from "@/lib/markets";
import { payerClient } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/create-market { walletAddress, deadline, symbol, side, entry, liquidation, leverage }
 * Creates a real pm-AMM market on devnet with the server payer as creator
 * (creator = resolution authority). 503 if no payer is configured — the UI
 * shows that error, never a fake marketId.
 *
 * Question: "Will <wallet> get liquidated by <deadline>?" — REKT = YES,
 * SURVIVE = NO. The on-chain name is the short form (<=64 bytes); the full
 * question, position and liquidation price live in the metadata store.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
  const symbol = typeof body.symbol === "string" ? body.symbol.toUpperCase() : "SOL";
  const side: Side = body.side === "short" ? "short" : body.side === "long" ? "long" : (null as unknown as Side);
  const entry = typeof body.entry === "number" ? body.entry : NaN;
  const liquidation = typeof body.liquidation === "number" ? body.liquidation : NaN;
  const leverage = typeof body.leverage === "number" ? body.leverage : NaN;
  const deadlineRaw = typeof body.deadline === "string" ? body.deadline : "";

  if (!isValidSolanaAddress(walletAddress)) {
    return NextResponse.json({ error: "walletAddress must be a valid Solana address" }, { status: 400 });
  }
  if (!side) {
    return NextResponse.json({ error: 'side must be "long" or "short"' }, { status: 400 });
  }
  if (!isFinite(entry) || entry <= 0 || !isFinite(liquidation) || liquidation <= 0 || !isFinite(leverage) || leverage < 1) {
    return NextResponse.json({ error: "entry, liquidation (> 0) and leverage (>= 1) are required" }, { status: 400 });
  }
  // NOTE: no long-must-be-below / short-must-be-above check here. That
  // geometry holds for an isolated position, but Phoenix's liquidation
  // price is a cross-margin account estimate and can sit on either side
  // of entry (e.g. a profitable short whose liq is below its entry).
  // The keeper rule is purely: long rekt iff mark <= liq, short iff mark >= liq.
  const deadline = deadlineRaw ? new Date(deadlineRaw) : null;
  if (!deadline || isNaN(deadline.getTime()) || deadline.getTime() <= Date.now() + MIN_DURATION_SECS * 1000) {
    return NextResponse.json(
      { error: `deadline must be at least ${MIN_DURATION_SECS}s in the future (pm-AMM minimum market duration)` },
      { status: 400 },
    );
  }

  const pc = payerClient();
  if (!pc) {
    return NextResponse.json(
      { error: "devnet payer not configured — set PAYER_SECRET_KEY in .env.local", code: "PAYER_NOT_CONFIGURED" },
      { status: 503 },
    );
  }

  const question = `Will ${truncAddress(walletAddress)} get liquidated by ${deadlineLabel(deadline)}?`;
  const name = onChainName(whaleMarketName(walletAddress, deadline));
  const durationSecs = Math.floor((deadline.getTime() - Date.now()) / 1000);
  try {
    const result = (await pc.client.send.createMarket({
      name,
      durationSecs,
      initialPriceBps: DEFAULT_INITIAL_PRICE_BPS,
      depositUsdc: DEFAULT_DEPOSIT_USDC,
    })) as unknown as { marketId?: unknown; marketPda?: unknown; signature?: string; txSignature?: string };
    const pda = String(result.marketPda ?? result.marketId ?? "");
    if (!pda) {
      return NextResponse.json({ error: "createMarket returned no market address" }, { status: 502 });
    }
    const txSignature =
      typeof result.signature === "string"
        ? result.signature
        : typeof result.txSignature === "string"
          ? result.txSignature
          : undefined;
    const meta = saveMarket({
      marketId: pda,
      numericId: typeof result.marketId === "number" ? result.marketId : undefined,
      question,
      walletAddress,
      symbol,
      side,
      entry,
      liquidation,
      leverage,
      deadline: deadline.toISOString(),
      feed: "SOL/USD",
      createdAt: new Date().toISOString(),
      txSignature,
      volumeUsdc: 0,
      trades: 0,
      resolved: null,
    });
    return NextResponse.json({
      marketId: meta.marketId,
      txSignature: txSignature ?? null,
      explorerUrl: txSignature ? EXPLORER_TX(txSignature) : null,
      marketUrl: `/market?marketId=${meta.marketId}`,
      question,
      walletAddress,
      symbol,
      side,
      entry,
      liquidation,
      leverage,
      deadline: deadline.toISOString(),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `createMarket failed: ${msg}` }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const marketId = req.nextUrl.searchParams.get("marketId") ?? "";
  const meta = marketId ? getMarket(marketId) : null;
  if (!meta) return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  return NextResponse.json(meta);
}
