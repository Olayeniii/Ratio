import { NextResponse } from "next/server";
import { listMarketsWithProven } from "@/lib/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/markets — every Ratio market, newest first.
 *
 * Read-only and cheap: the in-memory store plus the one verified
 * historical record (2026-12-07 proven cycle, flagged `provenRecord`),
 * so the floor is never empty of proof even on a fresh server.
 * No auth needed — devnet play-money metadata, same as /api/market/[id].
 */
export async function GET() {
  return NextResponse.json({ markets: await listMarketsWithProven() });
}
