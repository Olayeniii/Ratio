import { NextResponse } from "next/server";
import { pushPrice } from "@/lib/pyth";
import { huntWhalesCached, orderBoardWhales } from "@/lib/phoenix";
import { getJupiterHunt, type JupiterHuntResult } from "@/lib/jupiter";
import { buildRealBoard, buildWhaleBoard } from "@/lib/whales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/whales — whale leaderboard, two live venues.
 *
 * REAL Phoenix live data FIRST (proven 2026-12-07, proof/PROOF.md §1):
 *  1. GET /v1/trades/{SOL,BTC,ETH}/fills (paged, 200/symbol) → recent
 *     PlaceMarketOrder txs, biggest trades first by |quoteQty|.
 *  2. getTransaction (mainnet) → first signer = trader authority.
 *  3. GET /v1/trader/state/{authority} → open positions + live
 *     liquidationPrice estimate. GET /v1/market/{SYMBOL}/mark-price → live mark.
 *  4. SOL whales first (market settles on SOL), each group ranked by
 *     distance to liquidation, closest to rekt first; BTC/ETH join as a
 *     live leaderboard, labelled by market.
 * No key, no session. There is no Phoenix leaderboard endpoint — the
 * board is Ratio-computed from fills.
 *
 * SECOND VENUE: Jupiter Perps (lib/jupiter.ts, verified live 2026-12-07).
 * Drift was the first choice for a second source and is DEAD — ~$285M
 * exploit 2026-04-01, full operational pause, no public reopening; its
 * perp market accounts are NULL on mainnet. Jupiter replaces it: on-chain
 * Position accounts, liquidation derived from entry/collateral/size.
 * The Jupiter scan is slow (~44s/symbol), so it runs in the background
 * behind a 5-minute stale-while-revalidate cache and NEVER blocks this
 * route — the board reports `jupiterStatus: "scanning"` until the first
 * refresh lands, and the pages re-fetch once after 45s in that state.
 *
 * DEMO fallback ONLY if BOTH venues find zero qualifying whales or the
 * hunt errors: fixed demo wallets priced off a live mark (Phoenix mark,
 * then Pyth push, then Jupiter display-only), every card labelled DEMO.
 * Never present a mocked position as a real live position.
 */
export async function GET() {
  try {
    const hunt = await huntWhalesCached();
    const jupiter = getJupiterHunt(hunt.marks);
    const merged = orderBoardWhales([...hunt.whales, ...jupiter.whales]);
    if (merged.length > 0) {
      return NextResponse.json(
        buildRealBoard(
          merged,
          hunt.markPrice,
          {
            scannedFills: hunt.scannedFills,
            scannedTraders: hunt.scannedTraders,
            skippedNoLiq: hunt.skippedNoLiq,
          },
          hunt.perSymbol,
          toJupiterStats(jupiter),
        ),
      );
    }
    // Both venues ran but found nothing rankable — say so, then demo fallback.
    return NextResponse.json({
      ...(await demoBoard()),
      huntNote: `Real hunt ran but found 0 qualifying positions — Phoenix scanned ${hunt.scannedFills} fills across SOL/BTC/ETH, ${hunt.scannedTraders} traders, ${hunt.skippedNoLiq} skipped (no computable liquidation price); Jupiter Perps scanned ${jupiter.scannedPositions} Position accounts, ${jupiter.openPositions} open (${jupiter.status}). Showing DEMO board.`,
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return NextResponse.json({
      ...(await demoBoard()),
      huntNote: `Real Phoenix hunt failed (${reason}). Showing DEMO board.`,
    });
  }
}

function toJupiterStats(j: JupiterHuntResult) {
  return {
    status: j.status,
    positions: j.whales.length,
    scannedPositions: j.scannedPositions,
    openPositions: j.openPositions,
    skippedClosed: j.skippedClosed,
    perSymbol: j.perSymbol,
    error: j.error,
  };
}

async function demoBoard() {
  // Phoenix mark first (live perps mark), then Pyth push, then Jupiter display-only.
  try {
    const res = await fetch("https://perp-api.phoenix.trade/v1/market/SOL/mark-price", {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const body = await res.json();
      const price = Number(body?.markPrice?.price);
      if (isFinite(price) && price > 0) return buildWhaleBoard(price, "phoenix-mark");
    }
  } catch {
    // fall through
  }
  const push = await pushPrice();
  if (push) return buildWhaleBoard(push.price, "pyth-push-devnet");
  try {
    const res = await fetch("https://api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112", {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const body = await res.json();
      const price = Number(body?.data?.["So11111111111111111111111111111111111111112"]?.price);
      if (isFinite(price) && price > 0) return buildWhaleBoard(price, "jupiter-display-only");
    }
  } catch {
    // fall through
  }
  return buildWhaleBoard(null, null);
}
