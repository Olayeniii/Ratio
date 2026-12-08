import { NextRequest, NextResponse } from "next/server";
import {
  blinkClosedReason,
  buildBlinkMetadata,
  parseBlinkParams,
} from "@/lib/blinks";
import { getMarket } from "@/lib/markets";
import { prepareTradeTx } from "@/lib/prepare-trade";
import { isValidPubkey } from "@/lib/solana";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Solana Action for one Ratio market — GET metadata, POST transaction.
 *
 *   GET  /api/actions/market/[id]            → ActionGetResponse (title,
 *                                              icon, REKT/SURVIVE buttons)
 *   POST /api/actions/market/[id]?side=yes&amount=5  { account } →
 *                                              { transaction, message }
 *
 * Blink clients (dial.to, wallets) call this cross-origin, so every
 * response carries the Actions CORS headers plus X-Action-Version and
 * the devnet chain id. Open markets only: unknown → 404, resolved →
 * 409, expired → 410 — an error, never a transaction.
 *
 * POST builds the bet through lib/prepare-trade — the same unsigned-tx
 * path as the in-app wallet trade. It only BUILDS a transaction; the
 * caller's wallet signs and sends it. Nothing is created or recorded
 * here, and no trade is ever sent by this endpoint.
 */
const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "X-Action-Version": "1",
  // Solana devnet chain id (genesis hash) per the Actions spec.
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

function actionJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ACTION_HEADERS });
}

function actionError(message: string, status: number): NextResponse {
  return actionJson({ message }, status);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const marketId = params.id;
  if (!marketId || !isValidPubkey(marketId)) {
    return actionError("valid market id (market PDA) is required", 400);
  }
  const meta = await getMarket(marketId);
  if (!meta) {
    return actionError("Unknown market — it may have been created on another instance.", 404);
  }
  const closed = blinkClosedReason(meta);
  if (closed) {
    return actionError(closed, meta.resolved ? 409 : 410);
  }
  return actionJson(buildBlinkMetadata(req.nextUrl.origin, meta));
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const marketId = params.id;
  if (!marketId || !isValidPubkey(marketId)) {
    return actionError("valid market id (market PDA) is required", 400);
  }
  const body = await req.json().catch(() => ({}));
  const account = typeof body.account === "string" ? body.account : "";
  if (!account || !isValidPubkey(account)) {
    return actionError("valid account (signer pubkey) is required", 400);
  }
  let side: "yes" | "no";
  let amount: number;
  try {
    ({ side, amount } = parseBlinkParams(req.nextUrl.searchParams));
  } catch (e) {
    return actionError(e instanceof Error ? e.message : "Invalid side or amount.", 400);
  }
  const meta = await getMarket(marketId);
  if (!meta) {
    return actionError("Unknown market — it may have been created on another instance.", 404);
  }
  const closed = blinkClosedReason(meta);
  if (closed) {
    return actionError(closed, meta.resolved ? 409 : 410);
  }
  try {
    const prepared = await prepareTradeTx({ marketId, side, amountUsdc: amount, wallet: account });
    return actionJson({
      transaction: prepared.txBase64,
      message: `Bet ${amount} mUSDC ${side === "yes" ? "REKT" : "SURVIVE"} — ${meta.question} Sign in your wallet to place it.`,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return actionError(`Could not prepare bet: ${msg}`, 502);
  }
}
