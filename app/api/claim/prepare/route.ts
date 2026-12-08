import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getMarket } from "@/lib/markets";
import { getConnection, isValidPubkey, readClient } from "@/lib/solana";
import { ataPreIx, buildUnsignedTx } from "@/lib/tx-prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/claim/prepare { marketId, wallet }
 *
 * Wallet-signed claim path. The market must already be resolved
 * (on-chain, by the Pyth keeper — there is no manual resolve). The
 * server builds the claimWinnings transaction — "burn all user tokens
 * (winning + losing), pay winning side at 1 USDC each" — mirroring the
 * @pm-amm/sdk `send.claimWinnings` wrapper exactly (same ATA pre-ixs,
 * same default amount), and returns it UNSIGNED for the user's wallet
 * to sign. Losing side claims 0: the program pays only the winning
 * side, so a losing wallet's claim tx succeeds but pays nothing — the
 * UI says so before offering the button.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const marketId = typeof body.marketId === "string" ? body.marketId : "";
  const wallet = typeof body.wallet === "string" ? body.wallet : "";

  if (!marketId || !isValidPubkey(marketId)) {
    return NextResponse.json({ error: "valid marketId (market PDA) is required" }, { status: 400 });
  }
  if (!wallet || !isValidPubkey(wallet)) {
    return NextResponse.json({ error: "valid wallet (signer pubkey) is required" }, { status: 400 });
  }
  const meta = await getMarket(marketId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown marketId." }, { status: 404 });
  }
  if (!meta.resolved) {
    return NextResponse.json({ error: "Market is not resolved yet — the keeper resolves it after the deadline." }, { status: 400 });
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
    const collateralMint = account.collateralMint;
    const preIxs = [];
    for (const mint of [client.yesMint(market), client.noMint(market), collateralMint]) {
      const ix = await ataPreIx(connection, walletPk, walletPk, mint);
      if (ix) preIxs.push(ix);
    }
    const claimIx = await client.ix.claimWinnings({ signer: walletPk, market, collateralMint });
    const { txBase64, blockhash, lastValidBlockHeight } = await buildUnsignedTx(
      connection,
      walletPk,
      [...preIxs, claimIx],
    );
    return NextResponse.json({
      txBase64,
      blockhash,
      lastValidBlockHeight,
      marketId,
      wallet,
      winner: meta.resolved.winner,
      note: "Unsigned transaction — sign it with your wallet. The program pays the winning side 1 mUSDC per winning share; a losing side pays nothing.",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Could not prepare claim: ${msg}` }, { status: 502 });
  }
}
