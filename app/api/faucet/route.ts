import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { fundViaFaucet } from "@/lib/solana";

/**
 * One-click mUSDC for connected wallets (Esta 2026-12-08). Proxies the
 * shared pm-AMM faucet — the client never calls the faucet directly.
 * The faucet's own error passes through verbatim (hourly per-wallet
 * limit, daily global cap); a 429 from the faucet stays a 429 here,
 * so the UI can show the faucet's own retry message, never an
 * invented success.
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
  const funded = await fundViaFaucet(pubkey.toBase58());
  if (!funded.ok) {
    const status = funded.status === 429 ? 429 : 502;
    return NextResponse.json({ error: funded.error ?? "Faucet claim failed." }, { status });
  }
  return NextResponse.json({ ok: true, amountUsdc: 1000, wallet: pubkey.toBase58() });
}
