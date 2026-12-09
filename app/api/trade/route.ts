import { NextRequest, NextResponse } from "next/server";
import { Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { DEMO_TRADE_USDC, EXPLORER_TX, PROGRAM_ID, USDC_MINT } from "@/lib/constants";
import { claimIfWins } from "@/lib/liquidation";
import { getMarket, recordTrade } from "@/lib/markets";
import { minOutput, quoteSwap } from "@/lib/pm-amm-helpers";
import { getConnection, isValidPubkey, topUpBurnerSol, topUpBurnerUsdc } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trade { marketId, side: "yes"|"no", amountUsdc?, demoMode }
 *
 * demoMode: server generates an ephemeral keypair, funds it with 10 mUSDC
 * from the dedicated faucet wallet (FAUCET_SECRET_KEY, 600 mUSDC on
 * devnet) plus a SOL top-up for fees, swaps via the SDK with a real
 * quote from pm-amm-helpers (never hand-rolled), returns the tx
 * signature. Amounts are mUSDC (human units in, raw 6-dp units to
 * swap). Demo default 5 mUSDC. YES = REKT, NO = SURVIVE.
 *
 * The burner used to be funded via the pm-AMM faucet (1,000 mUSDC + SOL
 * drip). The faucet hit its daily cap 2026-12-08, so every burner trade
 * failed with 502 — the route now funds the burner from our own faucet
 * wallet instead and never calls the pm-AMM faucet. The server payer
 * is never touched for burner mUSDC. The faucet also stopped dripping
 * SOL (2026-12-08: sol 0, solSkipped "reserve"), so after the mUSDC
 * transfer the route tops the burner up with 0.005 SOL from the server
 * payer when it is below 0.002 SOL — 503 if the payer is not
 * configured, same as create-market.
 *
 * The response recomputes the claim from the ACTUAL trade: shares bought
 * (quote.out, raw) redeem at 1 mUSDC each if that side wins. No hardcoded
 * payout — "Claim if REKT" is quote-derived, "Claim: pending on-chain
 * resolve" until the keeper resolves.
 *
 * Non-demo: 501 — the wallet-signed path is not wired yet.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const marketId = typeof body.marketId === "string" ? body.marketId : "";
  const side = body.side === "no" ? "no" : body.side === "yes" ? "yes" : null;
  const demoMode = body.demoMode === true;
  const amountUsdc =
    typeof body.amountUsdc === "number" && body.amountUsdc > 0 ? body.amountUsdc : DEMO_TRADE_USDC;

  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId (market PDA) is required" }, { status: 400 });
  }
  if (!side) {
    return NextResponse.json({ error: 'side must be "yes" or "no"' }, { status: 400 });
  }
  if (!demoMode) {
    return NextResponse.json(
      { error: "Non-demo (wallet-signed) trading is not wired yet — use demoMode: true.", code: "NOT_IMPLEMENTED" },
      { status: 501 },
    );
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
    const kp = Keypair.generate();
    // The pm-AMM faucet is at its daily cap — fund the burner from our
    // own faucet wallet (600 mUSDC: 500 from the backup wallet + 100
    // from the payer) instead: 10 mUSDC covers a 5 mUSDC demo trade.
    // 503 if the faucet wallet is not configured. The server payer is
    // never touched for burner mUSDC.
    const usdcTopUp = await topUpBurnerUsdc(connection, kp.publicKey);
    if (usdcTopUp.status === "error") {
      if (usdcTopUp.code === "FAUCET_NOT_CONFIGURED") {
        return NextResponse.json({ error: usdcTopUp.error, code: "FAUCET_NOT_CONFIGURED" }, { status: 503 });
      }
      return NextResponse.json({ error: `Burner mUSDC top-up failed: ${usdcTopUp.error}` }, { status: 502 });
    }
    // The faucet no longer drips SOL — top the burner up from the server
    // payer so it can pay swap fees. Skipped when the burner already has
    // enough (e.g. the faucet resumes SOL), so no payer is needed then.
    const topUp = await topUpBurnerSol(connection, kp.publicKey);
    if (topUp.status === "error") {
      if (topUp.code === "PAYER_NOT_CONFIGURED") {
        return NextResponse.json({ error: topUp.error, code: "PAYER_NOT_CONFIGURED" }, { status: 503 });
      }
      return NextResponse.json({ error: `Burner SOL top-up failed: ${topUp.error}` }, { status: 502 });
    }

    const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
    const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
    const market = new PublicKey(marketId);
    const account = await client.fetchMarket(market);
    if (!account) {
      return NextResponse.json({ error: "Market account not found on-chain." }, { status: 404 });
    }
    const direction = side === "yes" ? "usdcToYes" : "usdcToNo";
    const amountIn = Math.round(amountUsdc * 1_000_000);
    const quote = quoteSwap(account, direction, amountIn);
    const sig = await client.send.swap(market, direction, amountIn, minOutput(quote));
    await recordTrade(marketId, amountUsdc, sig);
    const sharesRaw = Math.floor(quote.out);
    return NextResponse.json({
      txSignature: sig,
      explorerUrl: EXPLORER_TX(sig),
      side,
      sideLabel: side === "yes" ? "REKT" : "SURVIVE",
      amountUsdc,
      amountRaw: amountIn,
      sharesBoughtRaw: sharesRaw,
      sharesBought: sharesRaw / 1_000_000,
      claimIfSideWinsUsdc: claimIfWins(sharesRaw, side, side),
      claimStatus: "pending on-chain resolve",
      marketId,
      burnerWallet: kp.publicKey.toBase58(),
      note: "Demo trade in mUSDC on Solana devnet. Burner wallet is ephemeral and server-side for this demo call.",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Trade failed: ${msg}` }, { status: 502 });
  }
}
