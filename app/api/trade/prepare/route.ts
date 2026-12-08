import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { DEMO_TRADE_USDC, EXPLORER_TX } from "@/lib/constants";
import { claimIfWins } from "@/lib/liquidation";
import { getMarket } from "@/lib/markets";
import { minOutput, quoteSwap } from "@/lib/pm-amm-helpers";
import { getConnection, isValidPubkey, readClient } from "@/lib/solana";
import { ataPreIx, buildUnsignedTx } from "@/lib/tx-prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trade/prepare { marketId, side: "yes"|"no", amountUsdc?, wallet }
 *
 * Wallet-signed trade path (Esta 2026-12-07 17:47: wallet adapter, Phantom
 * + Solflare, burner stays the demo path). The server builds the swap
 * transaction — real quote from pm-amm-helpers, ATA creates, swap ix —
 * mirroring the @pm-amm/sdk `send.swap` wrapper exactly, and returns it
 * UNSIGNED for the user's wallet to sign. The server never signs and
 * never sees the user's keys. Amounts are mUSDC, default 5.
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
    const connection = getConnection();
    const { client } = readClient();
    const market = new PublicKey(marketId);
    const walletPk = new PublicKey(wallet);
    const account = await client.fetchMarket(market);
    if (!account) {
      return NextResponse.json({ error: "Market account not found on-chain." }, { status: 404 });
    }
    const direction = side === "yes" ? "usdcToYes" : "usdcToNo";
    const amountIn = Math.round(amountUsdc * 1_000_000);
    const quote = quoteSwap(account, direction, amountIn);
    const minOut = minOutput(quote);

    // ATA pre-ixs, exactly as send.swap: user YES/NO/USDC, DAO USDC, and
    // creator USDC when the signer isn't the market creator. The signer
    // (the wallet) pays for any ATA it creates.
    const collateralMint = account.collateralMint;
    const preIxs = [];
    for (const mint of [client.yesMint(market), client.noMint(market), collateralMint]) {
      const ix = await ataPreIx(connection, walletPk, walletPk, mint);
      if (ix) preIxs.push(ix);
    }
    const daoIx = await ataPreIx(connection, walletPk, PROTOCOL_DAO, collateralMint, true);
    if (daoIx) preIxs.push(daoIx);
    if (!account.authority.equals(walletPk)) {
      const creatorIx = await ataPreIx(connection, walletPk, account.authority, collateralMint, true);
      if (creatorIx) preIxs.push(creatorIx);
    }
    const swapIx = await client.ix.swap({
      signer: walletPk,
      market,
      direction,
      amountIn,
      minOutput: minOut,
      creatorAuthority: account.authority,
      collateralMint,
    });

    const { txBase64, blockhash, lastValidBlockHeight } = await buildUnsignedTx(
      connection,
      walletPk,
      [...preIxs, swapIx],
    );
    const sharesRaw = Math.floor(quote.out);
    return NextResponse.json({
      txBase64,
      blockhash,
      lastValidBlockHeight,
      side,
      sideLabel: side === "yes" ? "REKT" : "SURVIVE",
      amountUsdc,
      amountRaw: amountIn,
      sharesBoughtRaw: sharesRaw,
      sharesBought: sharesRaw / 1_000_000,
      claimIfSideWinsUsdc: claimIfWins(sharesRaw, side, side),
      quote: { out: quote.out, fee: quote.fee, avgPrice: quote.avgPrice },
      minOutput: minOut,
      marketId,
      wallet,
      note: "Unsigned transaction — sign it with your wallet. Nothing is recorded until the signed tx confirms on-chain; then POST /api/trade/record.",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Could not prepare trade: ${msg}` }, { status: 502 });
  }
}
