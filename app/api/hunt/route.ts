import { NextResponse } from "next/server";
import { isValidSolanaAddress } from "@/lib/liquidation";
import { huntWalletPositions } from "@/lib/hunt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/hunt?wallet=<address> — that wallet's REAL levered perp
 * positions, Phoenix + Jupiter Perps (lib/hunt.ts).
 *
 * 200 with positions[] when the lookup ran: positions found, or an honest
 * empty result when the wallet holds no levered perps on either venue.
 * 400 for a missing/invalid address. 502 only when BOTH venues failed —
 * a one-venue failure still returns the other venue's positions, with the
 * failure named per venue. Never a fabricated what-if: no positions means
 * positions: [], never a demo estimate of the wallet.
 */
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Provide a valid Solana wallet address — 32 bytes, base58." },
      { status: 400 },
    );
  }
  const result = await huntWalletPositions(wallet);
  if (result.positions.length === 0 && result.phoenix.error && result.jupiter.error) {
    return NextResponse.json(
      {
        error: `Wallet lookup failed — Phoenix: ${result.phoenix.error}; Jupiter Perps: ${result.jupiter.error}`,
        ...result,
      },
      { status: 502 },
    );
  }
  return NextResponse.json(result);
}
