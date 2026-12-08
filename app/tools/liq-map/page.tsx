"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buildMapRows, bucketLiqLevels, liqMapState, solMapWhales } from "@/lib/liq-map";
import type { Board } from "@/components/TopWhalesBoard";
import LiqMapChart from "@/components/LiqMapChart";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import MethodNote from "@/components/MethodNote";
import { snapshotLabel } from "@/lib/position";

/**
 * Liquidation Map — where the whales get rekt.
 *
 * Same live board as /top-whales (/api/whales): SOL liquidation prices
 * bucketed to $2 levels, bar width = total tracked whale size
 * liquidating at that level. Longs below the live SOL mark, shorts
 * above it. Every price and size is an estimate (venue-reported or
 * derived, not exchange-confirmed) and is labelled as such.
 *
 * Honest states only: while the real hunt is still scanning, or the
 * board has no SOL whales, the page says so in a designed empty state —
 * never a blank hole, never placeholder bars.
 */
export default function LiqMapPage() {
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

  // Same polling as /top-whales: the API answers with the scanning board
  // while the live hunt runs, and the Jupiter scan lands in the background.
  useEffect(() => {
    if (board?.huntStatus !== "scanning" && board?.source !== "demo") return;
    const t = setTimeout(() => void loadBoard(), 15_000);
    return () => clearTimeout(t);
  }, [board, loadBoard]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    if (board?.jupiterStatus !== "scanning") return;
    const t = setTimeout(() => void loadBoard(), 45_000);
    return () => clearTimeout(t);
  }, [board?.jupiterStatus, loadBoard]);

  const state = liqMapState(board);
  const mark = board?.markPrice ?? null;
  const levels = useMemo(
    () => (board && mark !== null ? bucketLiqLevels(board.whales, mark) : []),
    [board, mark],
  );
  const rows = useMemo(() => (mark !== null ? buildMapRows(levels, mark) : []), [levels, mark]);
  const maxUsd = useMemo(() => Math.max(0, ...levels.map((l) => l.totalUsd)), [levels]);
  const solCount = board ? solMapWhales(board.whales).length : 0;

  return (
    <main>
      <Link href="/tools" className="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Back to Tools
      </Link>
      <header className="mt-3">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Tools · Live intelligence · Phoenix + Jupiter Perps
        </p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Where the whales</span>{" "}
          <span className="text-eruption">get rekt.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          SOL liquidation levels from the live whale board. Longs below the mark, shorts above it.
          All prices and sizes are estimates.
        </p>
      </header>

      {state === "loading" && (
        <div className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5" role="status" aria-label="Loading liquidation map">
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="grid grid-cols-[64px_1fr_auto] items-center gap-2 sm:gap-3">
                <span className="inline-block h-3 w-12 animate-pulse rounded bg-line" />
                <span className="inline-block h-6 animate-pulse rounded-md bg-line" style={{ width: `${70 - i * 10}%` }} />
                <span className="inline-block h-3 w-14 animate-pulse rounded bg-line" />
              </div>
            ))}
          </div>
          <p className="mt-4 font-mono text-[11px] text-dim">Loading the live whale board…</p>
        </div>
      )}

      {state === "scanning" && (
        <div className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5" role="status">
          <p className="flex items-center gap-2 text-[13px] font-bold">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-molten" aria-hidden />
            The live hunt is still running.
          </p>
          <p className="mt-1.5 font-mono text-[12px] leading-relaxed text-dim">
            The map fills in when the real board lands — no placeholder bars until then.
            This usually takes under a minute.
          </p>
          <Button size="sm" variant="secondary" onClick={() => void loadBoard()} className="mt-3">
            Check again now
          </Button>
        </div>
      )}

      {state === "empty" && (
        <div className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5" role="status">
          <p className="text-[13px] font-bold">No SOL whales on the board right now.</p>
          <p className="mt-1.5 font-mono text-[12px] leading-relaxed text-dim">
            {board?.markPrice === null
              ? "No live SOL price — the map needs a mark price to place the levels."
              : "The live hunt found no rankable SOL positions, so there is nothing to map yet."}
            {board?.huntNote ? ` ${board.huntNote}` : ""}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void loadBoard()} className="mt-3">
            Retry the hunt
          </Button>
        </div>
      )}

      {(state === "ready" || state === "demo") && board && mark !== null && (
        <section aria-label="SOL liquidation map" className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="font-mono text-[11px] text-dim">
              SOL mark ${mark.toFixed(2)} · {snapshotLabel(board.checkedAt)} · {solCount} {solCount === 1 ? "whale" : "whales"} · {levels.length} {levels.length === 1 ? "level" : "levels"}
            </p>
            {state === "demo" ? (
              <Badge tone="demo">DEMO</Badge>
            ) : (
              <Badge tone="live" dot>LIVE</Badge>
            )}
          </div>
          {state === "demo" && (
            <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-dim">
              Simulated positions — the real hunt found nothing rankable. Levels below are DEMO, priced off the live mark.
            </p>
          )}
          <div className="mt-4">
            <LiqMapChart rows={rows} maxUsd={maxUsd} />
          </div>
          <MethodNote label="How the map is built">
            Liquidation prices come from the live whale board (Phoenix trader state, Jupiter
            on-chain positions) — Phoenix&apos;s are the venue&apos;s live cross-margin
            estimates, Jupiter&apos;s are derived from entry/collateral/size (0.06% close
            fee; borrow fees excluded). Prices are bucketed to the nearest $2 and sizes
            summed per level. A level is an estimate, not an exchange-confirmed
            liquidation — the real trigger moves with mark and funding.
          </MethodNote>
        </section>
      )}

      {boardError && !board && (
        <div role="alert" className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card">
          <p className="font-mono text-[12px] text-lava">{boardError}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadBoard()} className="mt-2">
            Retry the hunt
          </Button>
        </div>
      )}
    </main>
  );
}
