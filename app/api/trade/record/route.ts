import { NextRequest, NextResponse } from "next/server";
import { getMarket, recordTrade } from "@/lib/markets";
import { getConnection, isValidPubkey } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trade/record { marketId, amountUsdc, txSignature, wallet }
 *
 * Records a wallet-signed trade in the market's volume/trades AFTER the
 * client confirms the tx on-chain. The signature is verified first: the
 * tx must exist on-chain, must not have errored, and its account keys
 * must include both the market PDA and the signer's wallet. A signature
 * that fails any of those is refused — volume is never recorded from an
 * unverified claim. (The burner path records server-side in /api/trade,
 * right after its own send; this route is the wallet equivalent.)
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const marketId = typeof body.marketId === "string" ? body.marketId : "";
  const wallet = typeof body.wallet === "string" ? body.wallet : "";
  const txSignature = typeof body.txSignature === "string" ? body.txSignature : "";
  const amountUsdc = typeof body.amountUsdc === "number" && body.amountUsdc > 0 ? body.amountUsdc : 0;

  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId (market PDA) is required" }, { status: 400 });
  }
  if (!wallet || !isValidPubkey(wallet)) {
    return NextResponse.json({ error: "valid wallet (signer pubkey) is required" }, { status: 400 });
  }
  if (!txSignature || amountUsdc <= 0) {
    return NextResponse.json({ error: "txSignature and a positive amountUsdc are required" }, { status: 400 });
  }
  const meta = await getMarket(marketId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  }
  if (meta.resolved) {
    return NextResponse.json({ error: `Market already resolved ${meta.resolved.winner.toUpperCase()} — no more trades.` }, { status: 409 });
  }

  try {
    const connection = getConnection();
    const tx = await connection.getTransaction(txSignature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) {
      return NextResponse.json(
        { error: "Transaction not found on-chain yet — confirm it first, then retry." },
        { status: 502 },
      );
    }
    if (tx.meta?.err) {
      return NextResponse.json({ error: "Transaction failed on-chain — not recorded." }, { status: 400 });
    }
    // Account keys: versioned messages carry staticAccountKeys, legacy
    // ones accountKeys. The market PDA and the wallet must both be in it.
    const msg = tx.transaction.message as unknown as {
      staticAccountKeys?: { toBase58(): string }[];
      accountKeys?: { toBase58(): string }[];
    };
    const keys = [...(msg.staticAccountKeys ?? []), ...(msg.accountKeys ?? [])].map((k) => k.toBase58());
    if (!keys.includes(marketId) || !keys.includes(wallet)) {
      return NextResponse.json(
        { error: "Transaction does not involve this market and wallet — not recorded." },
        { status: 400 },
      );
    }
    await recordTrade(marketId, amountUsdc, txSignature);
    const updated = (await getMarket(marketId))!;
    return NextResponse.json({ ok: true, volumeUsdc: updated.volumeUsdc, trades: updated.trades });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Could not verify transaction: ${msg}` }, { status: 502 });
  }
}
