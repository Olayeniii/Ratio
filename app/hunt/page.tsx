"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { IconHunt } from "@/components/icons";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import DistanceGauge from "@/components/DistanceGauge";
import TopWhalesBoard, { formatPositionSize, type Board, type Whale } from "@/components/TopWhalesBoard";
import { RektCardSkeleton } from "@/components/ui/Skeleton";
import type { HuntWalletResult } from "@/lib/hunt";
import {
  deadlineLabel,
  distancePct,
  isValidSolanaAddress,
  nextFriday8pmUTC,
  truncAddress,
} from "@/lib/liquidation";
import { buildPositionParams, isBoardStale, parsePositionParams, snapshotLabel } from "@/lib/position";
import { DEMO_DURATION_SECS, isBettableSymbol } from "@/lib/constants";

type DeadlineChoice = "friday" | "demo";

export default function HuntPage() {
  return (
    <Suspense fallback={<RektCardSkeleton />}>
      <HuntInner />
    </Suspense>
  );
}

function HuntInner() {
  const router = useRouter();
  const params = useSearchParams();
  // Single source of truth: the position object the Hunter passed verbatim.
  // Entry / liquidation / leverage are NEVER re-derived here — only the live
  // mark price ticks. Leverage is a derived estimate, liquidation a
  // cross-margin estimate; both are labelled as such.
  const snap = useMemo(() => parsePositionParams(params), [params]);
  const wallet = snap?.walletAddress ?? "";
  const symbol = snap?.symbol ?? "SOL";
  const side = snap?.side ?? "long";
  const entry = snap?.entry ?? NaN;
  const liq = snap?.liquidation ?? NaN;
  const lev = snap?.leverage ?? NaN;
  const live = snap?.live ?? false;
  const venue = snap?.venue ?? "phoenix";

  const [mark, setMark] = useState<number | null>(null);
  const [markAge, setMarkAge] = useState<number | null>(null);
  const [markError, setMarkError] = useState<string | null>(null);
  const [lastTick, setLastTick] = useState<Date | null>(null);
  const [choice, setChoice] = useState<DeadlineChoice>("friday");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const valid = snap !== null;
  // NOTE: no long-below / short-above check: Phoenix's liquidation price is
  // a cross-margin estimate and can sit on either side of entry.

  const deadline = useMemo(() => {
    if (choice === "demo") return new Date(Date.now() + DEMO_DURATION_SECS * 1000);
    return nextFriday8pmUTC();
  }, [choice]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/price?symbol=${encodeURIComponent(symbol)}`);
        if (!res.ok) throw new Error("price unavailable");
        const j = await res.json();
        if (alive) {
          setMark(j.price);
          setMarkAge(j.ageSecs ?? null);
          setMarkError(null);
          setLastTick(new Date());
        }
      } catch {
        if (alive) setMarkError(`Live ${symbol} price unavailable.`);
      }
    };
    load();
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [symbol]);

  const distPct = mark !== null && valid ? distancePct(mark, liq, side) : null;

  const openMarket = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/create-market", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          walletAddress: wallet,
          deadline: deadline.toISOString(),
          symbol,
          side,
          entry,
          liquidation: liq,
          leverage: lev,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `create-market failed (${res.status})`);
      router.push(`/market?marketId=${encodeURIComponent(j.marketId)}`);
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  };

  // No snapshot — e.g. landed here from the Position Reports nav item.
  // Reports is a landing, not a dead end: the live whale board plus a
  // hunt-a-wallet input, so a report is one tap away (Esta 2026-12-08:
  // tapping Reports and landing on an empty page felt broken).
  if (!valid) {
    return <HuntLanding />;
  }

  // Defense in depth: this card prices off the live mark for the
  // position's own symbol (Pyth {symbol}/USD push feed) and the market
  // settles on that same feed. A position must never be priced against
  // another symbol's mark (2026-12-07 rail bug: a BTC whale's $40,914
  // liquidation shown next to a $61.40 SOL mark). A crafted link with an
  // unknown symbol must not produce a nonsense card either.
  if (!isBettableSymbol(symbol)) {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
        </button>
        <div className="mt-6 border border-line bg-panel p-4" role="alert">
          <p className="flex items-center gap-2 text-[15px] font-bold text-lava">
            <IconHunt className="h-5 w-5" />
            This Rekt Card only prices SOL, BTC, and ETH.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
            {truncAddress(wallet)} holds a {symbol} position — only SOL, BTC, and ETH
            positions are bettable. Each market settles on its own Pyth feed.
          </p>
          <Button size="md" variant="secondary" onClick={() => router.push("/top-whales")} className="mt-3">
            See Top Whales
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[880px] pt-6">
      <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
      </button>

      <header className="mt-4">
        <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-dim">
          <img src="/ratio-symbol-dark.svg" alt="" className="h-4 w-4" />
          Rekt Card · {symbol}/USD perp · {live ? `LIVE · ${venue === "jupiter" ? "JUPITER" : "PHOENIX"}` : "DEMO"}
        </p>
        <h1 className="mt-2 font-mono text-[22px] font-bold leading-none">{truncAddress(wallet, 6, 6)}</h1>
        <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-dim">{wallet}</p>
        <p className="mt-1 font-mono text-[11px] text-dim">
          {snapshotLabel(snap.snapshotAt)} · entry, liquidation, leverage frozen at snapshot — mark ticks live.
        </p>
      </header>

      {/* Proposal B — split report: position information LEFT, liquidation
          distance DRAMATICALLY emphasized RIGHT. One report, not a
          collection of bordered boxes. */}
      <section aria-label="Position report" className="mt-5 border border-line bg-panel">
        <div className="grid md:grid-cols-2">
          {/* LEFT — the position. */}
          <div className="border-b border-line p-4 sm:p-5 md:border-b-0 md:border-r">
            <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Position</p>
            <p className={`mt-1.5 text-[28px] font-extrabold leading-none ${side === "long" ? "text-molten" : "text-lava"}`}>
              {side === "long" ? "LONG" : "SHORT"} · {lev}x{" "}
              <span
                className="text-[12px] font-medium text-dim"
                title={
                  venue === "jupiter"
                    ? "Liquidation derived from entry/collateral/size (0.06% close fee; borrow fees excluded — estimate). Leverage derived from entry/liquidation."
                    : "Phoenix reports entry + liquidation, not leverage — leverage is derived."
                }
              >
                est.
              </span>
            </p>
            <dl className="mt-4 space-y-0">
              <div className="flex items-baseline justify-between gap-3 border-t border-line py-3">
                <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Entry</dt>
                <dd className="font-mono text-[24px] font-bold leading-none">${entry.toFixed(2)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-line py-3">
                <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">
                  Mark · <span className="text-molten">● LIVE</span>
                </dt>
                <dd key={lastTick?.toISOString() ?? "none"} className="tick-fade text-right font-mono text-[24px] font-bold leading-none">
                  {mark !== null ? (
                    `$${mark.toFixed(2)}`
                  ) : markError ? (
                    <span className="text-[13px] font-medium text-lava">{markError}</span>
                  ) : (
                    <span className="inline-block h-6 w-24 animate-pulse rounded-lg bg-line align-middle" role="status" aria-label="Loading mark price" />
                  )}
                </dd>
              </div>
              <p className="-mt-1 text-right font-mono text-[11px] text-dim">
                {lastTick !== null
                  ? `tick ${lastTick.toLocaleTimeString("en-GB")} · Pyth push${markAge !== null ? ` · ${markAge}s old` : ""}`
                  : "waiting for first tick…"}
              </p>
              <div className="flex items-baseline justify-between gap-3 border-t border-line py-3">
                <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Liquidation</dt>
                <dd className="text-right font-mono text-[24px] font-bold leading-none text-lava">
                  ${liq.toFixed(2)}{" "}
                  <span className="text-[12px] font-medium text-dim" title="Cross-margin estimate — moves with price.">
                    est.
                  </span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-b border-line py-3">
                <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Leverage</dt>
                <dd className="font-mono text-[24px] font-bold leading-none">
                  {lev}x <span className="text-[12px] font-medium text-dim">est.</span>
                </dd>
              </div>
            </dl>
          </div>

          {/* RIGHT — the distance, dramatically emphasized, then the market. */}
          <div className="p-4 sm:p-5">
            <DistanceGauge distancePct={distPct} mark={mark} liquidation={liq} side={side} size="lg" />
            {markError && distPct === null && (
              <p role="alert" className="mt-2 font-mono text-[11px] text-lava">{markError}</p>
            )}

            {/* The resolve rule in one line. */}
            <p className="mt-5 border border-line bg-ink px-3 py-2.5 font-mono text-[12px] leading-relaxed">
              <span className="font-bold text-lava">REKT</span> if {symbol} hits{" "}
              <span className="font-bold text-bone">${liq.toFixed(2)}</span>{" "}
              {choice === "demo" ? "in the next 6 minutes" : `before ${deadlineLabel(deadline)}`},{" "}
              otherwise <span className="font-bold text-molten">SURVIVE</span>.
            </p>

            <p className="mt-5 font-mono text-[10px] uppercase tracking-wider text-dim">Market deadline — pick one</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Deadline">
              <button
                onClick={() => setChoice("friday")}
                aria-pressed={choice === "friday"}
                className={`flex items-start gap-2 border px-3 py-2.5 text-left ${choice === "friday" ? "border-molten bg-panel2" : "border-line hover:bg-panel2"}`}
              >
                <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border ${choice === "friday" ? "border-molten bg-molten text-black" : "border-dim"}`}>
                  {choice === "friday" && <Check className="h-3 w-3" aria-hidden />}
                </span>
                <span>
                  <span className="block text-[13px] font-bold">{deadlineLabel(nextFriday8pmUTC())}</span>
                  <span className="block font-mono text-[11px] text-dim">The real question — resolves after Friday 8pm UTC.</span>
                </span>
              </button>
              <button
                onClick={() => setChoice("demo")}
                aria-pressed={choice === "demo"}
                className={`flex items-start gap-2 border px-3 py-2.5 text-left ${choice === "demo" ? "border-molten bg-panel2" : "border-line hover:bg-panel2"}`}
              >
                <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border ${choice === "demo" ? "border-molten bg-molten text-black" : "border-dim"}`}>
                  {choice === "demo" && <Check className="h-3 w-3" aria-hidden />}
                </span>
                <span>
                  <span className="block text-[13px] font-bold">Demo: 6 minutes</span>
                  <span className="block font-mono text-[11px] text-dim">Short market — the keeper can resolve it inside this demo.</span>
                </span>
              </button>
            </div>

            <Button size="lg" onClick={openMarket} loading={creating} className="mt-4 w-full">
              {creating ? "Deploying to Solana…" : "Open Ratio Market"}
            </Button>
            <p className="mt-2 text-center font-mono text-[11px] leading-relaxed text-dim">
              Real pm-AMM market on devnet · 50 mUSDC seed · keeper auto-resolves.
            </p>
            <p className="mt-1 text-center font-mono text-[11px] leading-relaxed text-dim">
              Creating the market re-verifies the position live — the locked entry and liquidation
              may differ slightly from this snapshot, because the venue&apos;s estimate moves.
            </p>
            {createError && (
              <p role="alert" className="mt-3 border border-lava/50 bg-panel p-3 font-mono text-[12px] leading-relaxed text-lava">
                Market not created: {createError}
              </p>
            )}
          </div>
        </div>
        {/* Estimate honesty — the liquidation price and distance are
            derived/venue figures, not guarantees. Sits under both numbers
            it qualifies (liquidation left, distance right). */}
        <p className="border-t border-line px-4 py-2.5 font-mono text-[11px] leading-relaxed text-dim sm:px-5">
          {venue === "jupiter"
            ? "Liquidation price and distance are estimates — derived from entry/collateral/size; borrow fees excluded."
            : "Liquidation price and distance are estimates — the venue's figure, not a guarantee."}
        </p>
      </section>
    </main>
  );
}

/**
 * Reports landing — shown when /hunt has no position snapshot (e.g.
 * opened straight from the Reports nav item). Same live whale board as
 * /top-whales plus the hunt-a-wallet input, so a position report is one
 * tap away instead of an empty page. Tapping a whale navigates to
 * /hunt with that whale's snapshot params — the same route, so the
 * report view above renders for it. Nothing is invented: a wallet with
 * no positions gets the honest empty, never a fabricated what-if.
 */
function HuntLanding() {
  const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [addr, setAddr] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [hunting, setHunting] = useState(false);
  const [huntResult, setHuntResult] = useState<HuntWalletResult | null>(null);
  const [huntEmpty, setHuntEmpty] = useState(false);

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

  // Same polling as /top-whales: cold start answers DEMO + "scanning"
  // while the live hunt runs — poll every 15s until a real board lands.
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

  // The Jupiter scan runs in the background — re-fetch once after 45s so
  // the merged board appears without a manual refresh.
  useEffect(() => {
    if (board?.jupiterStatus !== "scanning") return;
    const t = setTimeout(() => void loadBoard(), 45_000);
    return () => clearTimeout(t);
  }, [board?.jupiterStatus, loadBoard]);

  const mark = board?.markPrice ?? null;

  const openReport = (snap: {
    walletAddress: string;
    symbol: string;
    side: "long" | "short";
    entry: number;
    liquidation: number;
    leverage: number;
    live: boolean;
    venue?: "phoenix" | "jupiter";
    snapshotAt: string;
  }) => {
    router.push(`/hunt?${buildPositionParams(snap).toString()}`);
  };

  const huntWhale = (w: Whale) => {
    openReport({
      walletAddress: w.walletAddress,
      symbol: w.symbol,
      side: w.side,
      entry: w.entry,
      liquidation: w.liquidation,
      leverage: w.leverage,
      live: !w.demo,
      venue: w.venue,
      snapshotAt: board?.checkedAt ?? new Date().toISOString(),
    });
  };

  /** Open a LIVE Rekt Card for one real looked-up position. */
  const huntFound = (p: HuntWalletResult["positions"][number], checkedAt: string) => {
    openReport({
      walletAddress: p.authority,
      symbol: p.symbol,
      side: p.side,
      entry: p.entry,
      liquidation: p.liquidation,
      leverage: p.leverage,
      live: true,
      venue: p.venue,
      snapshotAt: checkedAt,
    });
  };

  /** The real hunt: look the wallet up on Phoenix + Jupiter Perps. */
  const huntManual = async () => {
    const a = addr.trim();
    if (!isValidSolanaAddress(a)) {
      setAddrError("That is not a valid Solana address — 32 bytes, base58.");
      return;
    }
    setAddrError(null);
    setHuntResult(null);
    setHuntEmpty(false);
    setHunting(true);
    try {
      const res = await fetch(`/api/hunt?wallet=${encodeURIComponent(a)}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Wallet lookup failed (${res.status})`);
      const result = j as HuntWalletResult;
      if (result.positions.length === 0) {
        // Honest empty — never a fabricated what-if.
        setHuntResult(result);
        setHuntEmpty(true);
        return;
      }
      if (result.positions.length === 1) {
        huntFound(result.positions[0], result.checkedAt);
        return;
      }
      // Several positions: let the judge pick, closest to rekt first.
      setHuntResult(result);
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : String(e));
    } finally {
      setHunting(false);
    }
  };

  return (
    <main>
      <header className="mt-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Live intelligence · Phoenix + Jupiter Perps
        </p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Position</span>{" "}
          <span className="text-eruption">Reports.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Pick a whale below, or hunt a wallet — the report loads right here.
        </p>
      </header>

      <Card aria-label="Hunt a wallet" className="mt-6">
        <CardHeader>
          <CardTitle>
            <label htmlFor="report-wallet" className="flex items-center gap-2">
              <IconHunt className="h-4 w-4 text-eruption" />
              Enter Solana wallet address to hunt…
            </label>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mt-3 flex gap-2">
            <input
              id="report-wallet"
              value={addr}
              onChange={(e) => {
                setAddr(e.target.value);
                setAddrError(null);
                setHuntResult(null);
                setHuntEmpty(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") huntManual();
              }}
              placeholder="Paste a Solana wallet address…"
              spellCheck={false}
              autoComplete="off"
              className="h-12 min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 font-mono text-[13px] text-bone placeholder:text-dim focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
            />
            <Button size="lg" onClick={huntManual} loading={hunting} className="shrink-0">
              {hunting ? "Hunting…" : "Hunt"}
            </Button>
          </div>
          {/* Same fix as the Hunter (see app/page.tsx): the old placeholder
              was an address that looked prefilled, so Hunt on an empty box
              errored. The example is a button that fills a live whale. */}
          <div className="mt-2">
            <button
              type="button"
              disabled={!board || !board.whales.some((w) => !w.demo)}
              onClick={() => {
                const ex = board?.whales.find((w) => !w.demo);
                if (!ex) return;
                setAddr(ex.walletAddress);
                setAddrError(null);
                setHuntResult(null);
                setHuntEmpty(false);
              }}
              className="font-mono text-[11px] text-molten underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-dim disabled:no-underline"
            >
              Try an example — closest live whale
            </button>
          </div>
          {addrError && (
            <p role="alert" className="mt-2 font-mono text-[12px] text-lava">
              {addrError}
            </p>
          )}
          {/* Real lookup results — several positions: pick one, closest first. */}
          {huntResult !== null && !huntEmpty && huntResult.positions.length > 1 && (
            <div className="mt-4" role="status" aria-label="Positions found for this wallet">
              <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
                {huntResult.positions.length} levered positions found — pick one
              </p>
              <ul className="mt-2 space-y-2">
                {huntResult.positions.map((p) => {
                  const pMark = huntResult.marks[p.symbol] ?? null;
                  const bettable = isBettableSymbol(p.symbol);
                  return (
                    <li key={`${p.venue}-${p.symbol}-${p.entry}`} className="border border-line bg-ink p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-mono text-[13px] font-bold ${p.side === "long" ? "text-molten" : "text-lava"}`}>
                          {p.symbol} · {p.side.toUpperCase()} · {p.leverage}x est.
                        </span>
                        <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-dim">
                          LIVE · {p.venue === "jupiter" ? "JUPITER" : "PHOENIX"}
                        </span>
                        <span className="ml-auto font-mono text-[13px] font-bold text-bone">
                          {formatPositionSize(Math.abs(p.positionValueUsd))} <span className="text-[11px] font-normal text-dim">position</span>
                        </span>
                      </div>
                      <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px] sm:items-start">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Entry</dt>
                            <dd className="mt-0.5 font-mono text-[15px] font-bold text-bone">${p.entry.toFixed(2)}</dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Mark · live</dt>
                            <dd className="mt-0.5 font-mono text-[15px] font-bold text-bone">{pMark !== null ? `$${pMark.toFixed(2)}` : "—"}</dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Liquidation</dt>
                            <dd className="mt-0.5 font-mono text-[15px] font-bold text-lava">${p.liquidation.toFixed(2)}</dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-wider text-dim">Leverage</dt>
                            <dd className="mt-0.5 font-mono text-[15px] font-bold text-bone">{p.leverage}x <span className="text-[11px] font-normal text-dim">est.</span></dd>
                          </div>
                        </dl>
                        <DistanceGauge distancePct={p.distancePct} mark={pMark} liquidation={p.liquidation} side={p.side} size="md" />
                      </div>
                      <div className="mt-3 flex justify-end border-t border-line pt-3">
                        {bettable ? (
                          <Button size="sm" onClick={() => huntFound(p, huntResult.checkedAt)}>
                            Open Rekt Card
                          </Button>
                        ) : (
                          <span className="font-mono text-[11px] text-dim">Leaderboard only</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {/* Honest empty — the wallet holds no levered perps anywhere. */}
          {huntEmpty && huntResult !== null && (
            <div className="mt-3 border border-line bg-ink p-3" role="status">
              <p className="font-mono text-[12px] leading-relaxed text-bone">
                No levered perp positions found for this wallet on Phoenix or Jupiter Perps.
              </p>
              <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
                Checked {snapshotLabel(huntResult.checkedAt)}
                {huntResult.phoenix.error ? ` · Phoenix: ${huntResult.phoenix.error}` : ""}
                {huntResult.jupiter.error ? ` · Jupiter: ${huntResult.jupiter.error}` : ""}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <TopWhalesBoard board={board} boardError={boardError} mark={mark} onRetry={() => void loadBoard()} onHuntWhale={huntWhale} />
    </main>
  );
}
