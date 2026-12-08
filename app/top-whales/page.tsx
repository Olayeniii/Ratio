"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopWhalesBoard, { type Board, type Whale } from "@/components/TopWhalesBoard";
import { buildPositionParams, isBoardStale } from "@/lib/position";

/**
 * Top Whales — its own screen (Esta 2026-12-07 17:53: it was only an
 * anchor section on Hunter, so the sidebar never showed it as its own
 * screen and she could not tell what the Top Whales screen looks like).
 * Same live hunt as Hunter's board — Phoenix and Jupiter Perps — ranked
 * closest to rekt first. Each row opens that whale's Rekt Card.
 */
export default function TopWhalesPage() {
  const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    setBoardError(null);
    try {
      const res = await fetch("/api/whales", { signal: AbortSignal.timeout(25_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j: Board = await res.json();
      setBoard(j);
    } catch {
      // Keep showing the last board if we have one; only error when empty.
      setBoardError("Whale board unavailable right now — retrying.");
      setTimeout(() => void loadBoardRef.current?.(), 15_000);
    }
  }, []);
  const loadBoardRef = useRef(loadBoard);
  loadBoardRef.current = loadBoard;

  // Cold start: the API answers with DEMO + huntStatus "scanning" while the
  // live Phoenix hunt runs — poll every 15s until it lands. Also poll while
  // the board source is "demo": when the hunt ran but found 0 qualifying
  // positions, the route answers the demo board with NO huntStatus, so
  // scanning-only polling would sit on the demo board forever. Stop once a
  // real board lands (source "phoenix-live" or "multi-venue-live").
  // And poll while the board data is stale (>5m old): first load must not
  // sit silently on an old snapshot.
  useEffect(() => {
    if (board?.huntStatus !== "scanning" && board?.source !== "demo" && !(board && isBoardStale(board.checkedAt))) return;
    const t = setTimeout(() => void loadBoard(), 15_000);
    return () => clearTimeout(t);
  }, [board, loadBoard]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  // The Jupiter scan runs in the background (~44s/symbol) and the first
  // board load reports it as "scanning" — re-fetch once after 45s so the
  // merged board appears without a manual refresh.
  useEffect(() => {
    if (board?.jupiterStatus !== "scanning") return;
    const t = setTimeout(() => void loadBoard(), 45_000);
    return () => clearTimeout(t);
  }, [board?.jupiterStatus, loadBoard]);

  const mark = board?.markPrice ?? null;

  const huntWhale = (w: Whale) => {
    router.push(
      `/hunt?${buildPositionParams({
        walletAddress: w.walletAddress,
        symbol: w.symbol,
        side: w.side,
        entry: w.entry,
        liquidation: w.liquidation,
        leverage: w.leverage,
        live: !w.demo,
        venue: w.venue,
        snapshotAt: board?.checkedAt ?? new Date().toISOString(),
      }).toString()}`,
    );
  };

  return (
    <main>
      {/* No "Back to Hunter" link — the bottom tab bar already has Hunter,
          and the link pushed the headline halfway down the screen on
          mobile (Esta 2026-12-08 08:49). */}
      <header className="mt-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Live intelligence · Phoenix + Jupiter Perps
        </p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Top</span>{" "}
          <span className="text-eruption">Whales.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Ranked closest to liquidation.
        </p>
      </header>
      <TopWhalesBoard board={board} boardError={boardError} mark={mark} onRetry={() => void loadBoard()} onHuntWhale={huntWhale} />
    </main>
  );
}
