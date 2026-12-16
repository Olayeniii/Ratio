import { NextResponse } from "next/server";
import { pushPrice } from "@/lib/pyth";
import {
  BOARD_MARK_SYMBOL,
  HUNT_SYMBOLS,
  getPhoenixHunt,
  phoenixHuntCapturedAt,
  phoenixMarkPrice,
  waitPhoenixHunt,
} from "@/lib/phoenix";
import { getJupiterHunt, type JupiterHuntResult } from "@/lib/jupiter";
import { buildRealBoard, buildWhaleBoard, refreshBoardMarks } from "@/lib/whales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** 300s budget: the Jupiter scan continues after the response via
 * waitUntil. At 60s the function was killed mid-scan (the Phoenix leg
 * eats part of the budget, then a symbol scan needs up to ~50s of GPA
 * plus decode batches) — scans never saved and the board sat on a
 * 4-day-old snapshot. 300s lets one symbol scan finish and persist. */
export const maxDuration = 300;

/**
 * GET /api/whales — whale leaderboard, two live venues.
 *
 * REAL Phoenix live data FIRST (proven 2026-12-07, proof/PROOF.md §1):
 *  1. GET /v1/trades/{SOL,BTC,ETH}/fills (paged, 200/symbol) → recent
 *     PlaceMarketOrder txs, biggest trades first by |quoteQty|.
 *  2. getTransaction (mainnet) → first signer = trader authority.
 *  3. GET /v1/trader/state/{authority} → open positions + live
 *     liquidationPrice estimate. GET /v1/market/{SYMBOL}/mark-price → live mark.
 *  4. All whales ranked globally by distance to liquidation, closest to
 *     rekt first — no asset grouping; SOL, BTC and ETH are all bettable,
 *     each market settling on its own Pyth feed.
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
 * PHOENIX HUNT IS SWR TOO (fixed 2026-12-07, live 60s timeout): the
 * cold-cache Phoenix hunt takes ~8s on a keyed RPC (27s on the public
 * fallback), and Vercel instances start cold — awaiting it in the route
 * killed the route at the platform limit with an empty body, so the board
 * sat on skeletons forever. The route now waits at most PHOENIX_WAIT_MS
 * for the hunt, then answers with what it has: real rows when the hunt
 * landed, the scanning board (demo rows, jupiterStatus "scanning") while
 * it is still running. The hunt keeps running in the background and the
 * pages re-fetch after 45s, so the real board fills in on the next fetch.
 *
 * DEMO fallback ONLY if BOTH venues find zero qualifying whales or the
 * hunt errors: fixed demo wallets priced off a live mark (Phoenix mark,
 * then Pyth push, then Jupiter display-only), every card labelled DEMO.
 * Never present a mocked position as a real live position.
 */
/** Max time the route waits for a cold Phoenix hunt before answering with the scanning board.
 * 20s: the public-RPC hunt needs ~15s (8 candidates/symbol, concurrency 3);
 * the frontend aborts at 25s, so 20s stays under it. Vercel Hobby caps at 60s. */
const PHOENIX_WAIT_MS = 20_000;

export async function GET() {
  try {
    // Never block on a cold hunt (see header): wait briefly for the
    // Phoenix hunt, then answer with what we have. The hunt keeps running
    // in the background and the pages re-fetch after 45s while
    // jupiterStatus is "scanning", so the real board fills in.
    const hunt = await waitPhoenixHunt(PHOENIX_WAIT_MS);
    if (!hunt) {
      const state = getPhoenixHunt();
      return NextResponse.json({
        ...(await demoBoard()),
        jupiterStatus: "scanning",
        huntStatus: "scanning",
        huntNote:
          state.status === "unavailable"
            ? `Live Phoenix hunt failed (${state.error ?? "unknown"}). Showing DEMO board — retrying in the background.`
            : "Live Phoenix hunt still running — the real board fills in on the next fetch.",
      });
    }
    // Marks are fetched live at serve time, never served from the hunt
    // snapshot: a stale mark leg (board stuck at $57.28 vs a live ~$55.7
    // on 2026-12-15/16) silently corrupts every distance and the ranking
    // while rows still read LIVE. Positions stay on their scan cadence;
    // distances and order are recomputed against the live marks.
    const marks = await liveMarks(hunt.marks);
    const jupiter = await getJupiterHunt(marks);
    const merged = refreshBoardMarks([...hunt.whales, ...jupiter.whales], marks);
    if (merged.length > 0) {
      // Honest board timestamp: the OLDEST leg's capture time, not the
      // response time. The Phoenix hunt stamps its capture (60s cache) and
      // Jupiter stamps its oldest symbol scan (5-min cache) — stamping now
      // here used to present minutes-old rows as fresh.
      const legs: number[] = [];
      const phoenixAt = phoenixHuntCapturedAt();
      if (phoenixAt) legs.push(phoenixAt);
      const jupiterOldest = Date.parse(jupiter.checkedAtOldest);
      if (isFinite(jupiterOldest)) legs.push(jupiterOldest);
      const boardCheckedAt =
        legs.length > 0 ? new Date(Math.min(...legs)).toISOString() : new Date().toISOString();
      return NextResponse.json(
        buildRealBoard(
          merged,
          marks[BOARD_MARK_SYMBOL] ?? hunt.markPrice,
          {
            scannedFills: hunt.scannedFills,
            scannedTraders: hunt.scannedTraders,
            skippedNoLiq: hunt.skippedNoLiq,
          },
          hunt.perSymbol,
          toJupiterStats(jupiter),
          marks,
          boardCheckedAt,
        ),
      );
    }
    // Both venues ran but found nothing rankable — say so, then demo fallback.
    return NextResponse.json({
      ...(await demoBoard()),
      huntNote: `Real hunt ran but found 0 qualifying positions — Phoenix scanned ${hunt.scannedFills} fills across SOL/BTC/ETH, ${hunt.scannedTraders} traders (tx lookups ${hunt.txLookups.attempted} attempted / ${hunt.txLookups.threw} threw / ${hunt.txLookups.null} null; rpc ${hunt.rpcHost} key ${hunt.rpcKeyHash}${hunt.txFirstError ? `; first error: ${hunt.txFirstError}` : ""}${hunt.rawProbe ? `; raw probe: ${hunt.rawProbe}` : ""}), ${hunt.skippedNoLiq} skipped (no computable liquidation price); Jupiter Perps scanned ${jupiter.scannedPositions} Position accounts, ${jupiter.openPositions} open (${jupiter.status}). Showing DEMO board.`,
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return NextResponse.json({
      ...(await demoBoard()),
      huntNote: `Real Phoenix hunt failed (${reason}). Showing DEMO board.`,
    });
  }
}

/** Live per-symbol marks from Phoenix, fetched at serve time. A symbol
 * whose live fetch fails keeps the hunt's mark for that symbol — a stale
 * mark for one symbol beats dropping its rows — but the board never
 * serves the hunt snapshot when the live endpoint answers. */
async function liveMarks(fallback: Record<string, number>): Promise<Record<string, number>> {
  const entries = await Promise.all(
    HUNT_SYMBOLS.map(async (s) => {
      try {
        return [s, await phoenixMarkPrice(s)] as const;
      } catch {
        return [s, fallback[s]] as const;
      }
    }),
  );
  const marks: Record<string, number> = {};
  for (const [s, m] of entries) {
    if (isFinite(m) && m > 0) marks[s] = m;
  }
  return marks;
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
    checkedAtOldest: j.checkedAtOldest,
  };
}

async function demoBoard() {
  // Phoenix mark first (live perps mark), then Pyth push, then Jupiter display-only.
  try {
    const res = await fetch("https://perp-api.phoenix.trade/v1/market/SOL/mark-price", {
      cache: "no-store",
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
      cache: "no-store",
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
