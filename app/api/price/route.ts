import { NextResponse } from "next/server";
import { pushPrice } from "@/lib/pyth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/price — live SOL/USD from the on-chain Pyth push feed. 503 if stale/missing. */
export async function GET() {
  const p = await pushPrice();
  if (!p) {
    return NextResponse.json(
      {
        error:
          "No fresh Pyth push price available (account 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE stale or unreachable, max age 60s).",
        source: "pyth-push-devnet",
      },
      { status: 503 },
    );
  }
  return NextResponse.json({ symbol: "SOL/USD", ...p, feedId: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d" });
}
