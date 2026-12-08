import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import {
  FAUCET_CLAIM_USDC_RAW,
  getConnection,
  loadFaucetWallet,
  sendUsdcFromFaucet,
} from "@/lib/solana";
import { checkClaim, releaseClaim, reserveClaim } from "@/lib/faucet-claims";

/**
 * One-click mUSDC + SOL for connected wallets (Esta 2026-12-08). Sends
 * from Ratio's own dedicated faucet wallet (FAUCET_SECRET_KEY) — the
 * shared pm-AMM faucet is down (402 DEPLOYMENT_DISABLED since
 * 2026-12-08), so the button can no longer use it. 10 mUSDC + a 0.01
 * SOL fee top-up per claim, one claim per wallet per 24 h, 100
 * mUSDC/day total (the same wallet also funds burner trades, so the
 * cap keeps a reserve). The claim is reserved before the transfer and
 * released if the transfer fails, so a failed claim never burns the
 * wallet's daily slot. The burner trade route is untouched — it
 * already uses the same faucet wallet.
 */
export async function POST(req: Request) {
  const body: unknown = await req.json().catch(() => null);
  const wallet =
    typeof (body as { wallet?: unknown } | null)?.wallet === "string"
      ? (body as { wallet: string }).wallet
      : "";
  let pubkey: PublicKey;
  try {
    pubkey = new PublicKey(wallet);
  } catch {
    return NextResponse.json({ error: "A valid Solana wallet address is required." }, { status: 400 });
  }

  const faucetWallet = loadFaucetWallet();
  if (!faucetWallet) {
    return NextResponse.json(
      { error: "Faucet not configured.", code: "FAUCET_NOT_CONFIGURED" },
      { status: 503 },
    );
  }

  const check = await checkClaim(pubkey.toBase58());
  if (!check.allowed) {
    return NextResponse.json({ error: check.error }, { status: 429 });
  }

  const reserved = await reserveClaim(pubkey.toBase58(), FAUCET_CLAIM_USDC_RAW);
  if (!reserved) {
    return NextResponse.json({ error: "Already claimed — try again tomorrow." }, { status: 429 });
  }

  const sent = await sendUsdcFromFaucet(
    getConnection(),
    pubkey,
    FAUCET_CLAIM_USDC_RAW,
    faucetWallet,
  );
  if (sent.status === "error") {
    await releaseClaim(pubkey.toBase58(), FAUCET_CLAIM_USDC_RAW);
    const status = sent.code === "FAUCET_NOT_CONFIGURED" ? 503 : 502;
    return NextResponse.json({ error: sent.error, code: sent.code }, { status });
  }

  return NextResponse.json({
    ok: true,
    amountUsdc: FAUCET_CLAIM_USDC_RAW / 1e6,
    solTopUpLamports: sent.solTopUpLamports,
    signature: sent.signature,
    wallet: pubkey.toBase58(),
  });
}
