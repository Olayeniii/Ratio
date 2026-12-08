import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_DEPOSIT_USDC, DEFAULT_INITIAL_PRICE_BPS, EXPLORER_TX, MIN_DURATION_SECS, feedLabelFor, isBettableSymbol } from "@/lib/constants";
import { deadlineLabel, isValidSolanaAddress, truncAddress } from "@/lib/liquidation";
import { getMarket, listMarkets, onChainName, saveMarket, whaleMarketName } from "@/lib/markets";
import { payerClient } from "@/lib/solana";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { verifyPosition } from "@/lib/verify-position";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/create-market { walletAddress, deadline, symbol? }
 * Position (side/entry/liquidation/leverage) is verified server-side.
 * Creates a real pm-AMM market on devnet with the server payer as creator
 * (creator = resolution authority). 503 if no payer is configured — the UI
 * shows that error, never a fake marketId.
 *
 * Question: "Will <wallet> get liquidated by <deadline>?" — REKT = YES,
 * SURVIVE = NO. The on-chain name is the short form (<=64 bytes); the full
 * question, position and liquidation price live in the metadata store.
 */
export async function POST(req: NextRequest) {
  // Spam guard: every market is seeded from the server payer's mUSDC.
  const ip = clientIp(req.headers);
  if (!rateLimit(`create:${ip}`, 5, 10 * 60_000) || !rateLimit("create:global", 60, 60 * 60_000)) {
    return NextResponse.json({ error: "Too many markets created — try again in a few minutes." }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
  const symbol = typeof body.symbol === "string" ? body.symbol.toUpperCase() : "SOL";
  const deadlineRaw = typeof body.deadline === "string" ? body.deadline : "";

  if (!isValidSolanaAddress(walletAddress)) {
    return NextResponse.json({ error: "walletAddress must be a valid Solana address" }, { status: 400 });
  }
  // The market settles on its own symbol's Pyth feed — enforced here, not
  // only in the UI. SOL, BTC and ETH are bettable; nothing else is.
  if (!isBettableSymbol(symbol)) {
    return NextResponse.json({ error: "Only SOL, BTC, and ETH positions can be bet on — each market settles on its own Pyth feed." }, { status: 400 });
  }
  // Entry / liquidation / side / leverage are read by the SERVER from the
  // venue. Client-sent numbers are ignored (they used to be trusted).
  const position = await verifyPosition(walletAddress, symbol);
  if (!position) {
    return NextResponse.json(
      { error: `No open ${symbol} perp position with a liquidation price found for this wallet on Phoenix or Jupiter Perps.` },
      { status: 404 },
    );
  }
  const { side, entry, liquidation, leverage } = position;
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

  // Idempotent create: an open, unresolved market already exists for this
  // whale + symbol + deadline (double-click, retry, or a second open from
  // the Rekt Card) — return it instead of a second, identical-looking
  // row on the Betting Floor. Demo deadlines differ by seconds, so a
  // fresh demo market is never swallowed by this.
  const existing = (await listMarkets()).find(
    (m) =>
      m.walletAddress === walletAddress &&
      m.symbol === symbol &&
      m.deadline === deadline.toISOString() &&
      !m.resolved &&
      new Date(m.deadline).getTime() > Date.now(),
  );
  if (existing) {
    return NextResponse.json({
      marketId: existing.marketId,
      txSignature: existing.txSignature ?? null,
      explorerUrl: existing.txSignature ? EXPLORER_TX(existing.txSignature) : null,
      marketUrl: `/market?marketId=${existing.marketId}`,
      question: existing.question,
      walletAddress,
      symbol,
      side: existing.side,
      entry: existing.entry,
      liquidation: existing.liquidation,
      leverage: existing.leverage,
      venue: position.venue,
      demo: position.demo,
      deadline: existing.deadline,
      existing: true,
    });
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
    const meta = await saveMarket({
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
      feed: feedLabelFor(symbol),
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
      venue: position.venue,
      demo: position.demo,
      deadline: deadline.toISOString(),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `createMarket failed: ${msg}` }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const marketId = req.nextUrl.searchParams.get("marketId") ?? "";
  const meta = marketId ? await getMarket(marketId) : null;
  if (!meta) return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  return NextResponse.json(meta);
}
