"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { IconHunt } from "@/components/icons";
import { deadlineLabel, distancePct, isValidSolanaAddress, liquidationPrice, nextFriday8pmUTC, truncAddress, type Side } from "@/lib/liquidation";
import { buildPositionParams, snapshotLabel, type PositionSnapshot } from "@/lib/position";
import type { HuntWalletResult } from "@/lib/hunt";
import { closestSolWhale } from "@/lib/whales";
import TopWhalesBoard, { formatPositionSize } from "@/components/TopWhalesBoard";
import LiveFeed from "@/components/LiveFeed";
import DistanceGauge from "@/components/DistanceGauge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { RailSkeleton } from "@/components/ui/Skeleton";
import Sparkline from "@/components/Sparkline";

interface Whale {
  walletAddress: string;
  label: string;
  symbol: string;
  side: Side;
  leverage: number;
  entry: number;
  liquidation: number;
  sizeUsd: number;
  distancePct?: number;
  /** Which venue the position was read from — the rail names it. */
  venue?: "phoenix" | "jupiter";
  demo: boolean;
}

interface Board {
  source: string;
  markPrice: number | null;
  markSource: string | null;
  markNote: string;
  whales: Whale[];
  huntNote?: string;
  hunt?: { scannedFills: number; scannedTraders: number; skippedNoLiq: number };
  jupiterStatus?: "ready" | "scanning" | "unavailable";
  huntStatus?: "scanning";
  checkedAt: string;
}

const LEV_CHIPS = [5, 10, 20, 50];

export default function HunterPage() {
  const router = useRouter();
  const [addr, setAddr] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [side, setSide] = useState<Side>("long");
  const [lev, setLev] = useState(20);
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [hunting, setHunting] = useState(false);
  /** Real lookup result for the typed wallet — null until a hunt runs. */
  const [huntResult, setHuntResult] = useState<HuntWalletResult | null>(null);
  const [huntEmpty, setHuntEmpty] = useState(false);
  /** The what-if simulator is collapsed by default — it is NOT the hunt. */
  const [simOpen, setSimOpen] = useState(false);
  const [railTab, setRailTab] = useState<"market" | "stats">("market");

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
  useEffect(() => {
    if (board?.huntStatus !== "scanning" && board?.source !== "demo") return;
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
  const manualLiq = mark !== null ? liquidationPrice(mark, lev, side) : null;
  // SOL ONLY. The rail shows the SOL mark next to this whale and its
  // "Open Ratio Market" button settles on SOL — a BTC/ETH whale must never
  // be displayed here (2026-12-07: a BTC whale's $40,914 liquidation sat
  // next to a $61.40 SOL mark with a 13.7% distance computed vs the BTC
  // mark). Non-SOL whales live on the Top Whales board as a leaderboard.
  const top = board ? closestSolWhale(board.whales) : null;
  const topNonSol = board && !top ? board.whales[0] ?? null : null;
  const topDist =
    top !== null
      ? top.distancePct !== undefined
        ? top.distancePct
        : mark !== null
          ? distancePct(mark, top.liquidation, top.side)
          : null
      : null;

  const hunt = (snap: PositionSnapshot) => {
    router.push(`/hunt?${buildPositionParams(snap).toString()}`);
  };

  const huntWhale = (w: Whale) => {
    hunt({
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
    hunt({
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

  /** Explicit simulation — a made-up position, never the wallet's own.
   * Lives in the collapsed SIMULATION section only, never the Hunt path. */
  const simulateManual = () => {
    const a = addr.trim();
    if (!isValidSolanaAddress(a)) {
      setAddrError("That is not a valid Solana address — 32 bytes, base58.");
      return;
    }
    if (mark === null || manualLiq === null) {
      setAddrError("Live SOL price unavailable — cannot price a simulation right now.");
      return;
    }
    setAddrError(null);
    hunt({
      walletAddress: a,
      symbol: "SOL",
      side,
      entry: mark,
      liquidation: manualLiq,
      leverage: lev,
      live: false,
      snapshotAt: board?.checkedAt ?? new Date().toISOString(),
    });
  };

  const huntLine = board?.hunt
    ? `Hunt scanned ${board.hunt.scannedFills} fills · ${board.hunt.scannedTraders} traders · ${snapshotLabel(board.checkedAt)}`
    : board
      ? snapshotLabel(board.checkedAt)
      : null;

  return (
    <main>
      {/* Hero — Pressure Terminal. NO whale-tail graphic, no whale
          silhouette or image anywhere (Esta 2026-12-07 16:31). Drama comes
          from the type, the Pressure Mark, and a flat Eruption headline —
          not from a whale image. */}
      <header className="relative overflow-hidden pt-6">
        {/* Final logo — Pressure Mark symbol from the ChatGPT package. */}
        <img src="/ratio-symbol-dark.svg" alt="Ratio — Pressure Mark" className="relative mb-3 h-14 w-14" />
        <h1 className="relative text-[56px] font-extrabold leading-[1.02] tracking-tight sm:text-[68px] sm:leading-[0.95]">
          <span className="text-bone">Ratio</span>{" "}
          <br className="sm:hidden" aria-hidden />
          <span className="text-eruption">the Whale.</span>
        </h1>
        <p className="relative mt-3 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Don&apos;t just watch them get rekt. Bet on whether a whale&apos;s leveraged perp
          gets liquidated — on a real market.
        </p>
        <p className="relative mt-3 font-mono text-[12px]">
          <Link href="/how-it-works" className="inline-flex items-center gap-1 font-bold text-molten hover:text-bone">
            New here? How it works
            <ArrowRight className="h-3 w-3" aria-hidden />
          </Link>
        </p>
      </header>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Card aria-label="Hunt a wallet">
            <CardHeader>
              <CardTitle>
                <label htmlFor="wallet" className="flex items-center gap-2">
                  <IconHunt className="h-4 w-4 text-eruption" />
                  Enter Solana wallet address to hunt…
                </label>
              </CardTitle>
            </CardHeader>
            <CardContent>
            <div className="mt-3 flex gap-2">
              <input
                id="wallet"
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
                placeholder="ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH"
                spellCheck={false}
                autoComplete="off"
                className="h-12 min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 font-mono text-[13px] text-bone placeholder:text-dim focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
              />
              <Button size="lg" onClick={huntManual} loading={hunting} className="shrink-0">
                {hunting ? "Hunting…" : "Hunt"}
              </Button>
            </div>
            {addrError && (
              <p role="alert" className="mt-2 font-mono text-[12px] text-lava">
                {addrError}
              </p>
            )}
            {/* Real lookup results — several positions: pick one, closest first.
                Each result shows entry / mark / liquidation / size, with the
                distance-to-liquidation gauge as the centerpiece. */}
            {huntResult !== null && !huntEmpty && huntResult.positions.length > 1 && (
              <div className="mt-4" role="status" aria-label="Positions found for this wallet">
                <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
                  {huntResult.positions.length} levered positions found — pick one
                </p>
                <ul className="mt-2 space-y-2">
                  {huntResult.positions.map((p) => {
                    const pMark = huntResult.marks[p.symbol] ?? null;
                    const bettable = p.symbol === "SOL";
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
                            <span className="font-mono text-[11px] text-dim">Leaderboard only — market settles on SOL</span>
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
                <Button size="sm" variant="secondary" onClick={() => router.push("/top-whales")} className="mt-2">
                  Pick from Top Whales
                </Button>
              </div>
            )}
            {/* Simulation — explicitly labelled, collapsed by default, never
                the Hunt path and never presented as the wallet's position. */}
            <div className="mt-3 border-t border-line pt-3">
              <button
                onClick={() => setSimOpen((v) => !v)}
                aria-expanded={simOpen}
                className="font-mono text-[11px] uppercase tracking-wider text-dim hover:text-bone"
              >
                {simOpen ? "▾" : "▸"} Simulate a position{" "}
                <span className="text-molten">· SIMULATION</span>
              </button>
              {simOpen && (
                <div className="mt-3">
                  <p className="font-mono text-[11px] leading-relaxed text-dim">
                    Not this wallet&apos;s real position — Hunt above looks it up for real.
                  </p>
                  <div className="mt-3 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-dim">Position:</span>
                      <div className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Simulated position side">
                        {(["long", "short"] as Side[]).map((s) => (
                          <button
                            key={s}
                            onClick={() => setSide(s)}
                            aria-pressed={side === s}
                            className={`px-4 py-2 font-mono text-[12px] font-bold uppercase ${side === s ? (s === "long" ? "bg-molten text-black" : "bg-lava text-white") : "text-ash hover:bg-panel2"}`}
                          >
                            {s === "long" ? "Long" : "Short"}
                          </button>
                        ))}
                      </div>
                      <span className="font-mono text-[11px] text-dim">
                        {mark !== null && manualLiq !== null
                          ? `entry $${mark.toFixed(2)} → liq $${manualLiq.toFixed(2)} (est.)`
                          : "waiting on live SOL price…"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label htmlFor="sim-lev" className="font-mono text-[11px] uppercase tracking-wider text-dim">
                        Leverage
                      </label>
                      <input
                        id="sim-lev"
                        type="range"
                        min={1}
                        max={100}
                        value={lev}
                        onChange={(e) => setLev(Number(e.target.value))}
                        className="h-2 w-48 min-w-0 accent-[#F05228]"
                        aria-label="Simulated leverage slider"
                      />
                      <span className="flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={lev}
                          onChange={(e) => setLev(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                          className="h-8 w-16 rounded-lg border border-line bg-ink px-2 font-mono text-[12px] text-bone"
                          aria-label="Simulated leverage"
                        />
                        <span className="font-mono text-[12px] text-dim">x</span>
                      </span>
                      <span className="flex gap-1" role="group" aria-label="Leverage presets">
                        {LEV_CHIPS.map((c) => (
                          <button
                            key={c}
                            onClick={() => setLev(c)}
                            aria-pressed={lev === c}
                            className={`rounded-md border px-2 py-1 font-mono text-[11px] ${lev === c ? "border-molten bg-panel2 font-bold text-molten" : "border-line text-dim hover:text-bone"}`}
                          >
                            {c}x
                          </button>
                        ))}
                      </span>
                    </div>
                    <div>
                      <Button size="sm" variant="secondary" onClick={simulateManual}>
                        Simulate
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            </CardContent>
          </Card>

          {/* Top Whales preview — top 3 only, same board data as /top-whales
              (Esta 2026-12-07 18:09: the left column had a big dead gap
              between the hunt card and the Live Feed). Full board stays on
              /top-whales; Hunter gets the preview + "View all →". */}
          <TopWhalesBoard
            board={board}
            boardError={boardError}
            mark={mark}
            onRetry={() => void loadBoard()}
            onHuntWhale={huntWhale}
            limit={3}
            viewAllHref="/top-whales"
          />

          <LiveFeed huntLine={huntLine} />
        </div>

        {/* Right rail — the closest whale at a glance. Real data only. */}
        <aside aria-label="Closest whale" className="min-w-0">
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="px-4 pt-4 sm:px-4">
              <TabsList label="Closest whale view">
                {(["market", "stats"] as const).map((t) => (
                  <TabsTrigger key={t} active={railTab === t} onClick={() => setRailTab(t)}>
                    {t === "market" ? "Market" : "Stats"}
                  </TabsTrigger>
                ))}
              </TabsList>
            </CardHeader>
            <CardContent className="px-4 sm:px-4">
              {!board && !boardError && <RailSkeleton />}
              {boardError && !board && (
                <div role="alert">
                  <p className="font-mono text-[12px] text-lava">{boardError}</p>
                  <Button size="sm" variant="secondary" onClick={() => void loadBoard()} className="mt-2">
                    Retry the hunt
                  </Button>
                </div>
              )}
              {board && !top && !topNonSol && <p className="font-mono text-[12px] leading-relaxed text-dim">No whale on the board right now — the hunt found nothing rankable.</p>}
              {board && !top && topNonSol && (
                <div role="status">
                  <p className="font-mono text-[12px] leading-relaxed text-dim">
                    No SOL whale right now — closest is {topNonSol.symbol} {truncAddress(topNonSol.walletAddress)} on Top Whales.
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => router.push("/top-whales")} className="mt-2">
                    See Top Whales
                  </Button>
                </div>
              )}
              {board && top && railTab === "market" && (
                <>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
                    Closest to rekt · SOL · {top.demo ? "DEMO" : top.venue === "jupiter" ? "LIVE · JUPITER" : "LIVE · PHOENIX"}
                  </p>
                  <p className="mt-2 font-mono text-[13px] font-bold text-bone">{truncAddress(top.walletAddress, 6, 6)}</p>
                  <p className="mt-1 font-mono text-[34px] font-bold leading-none">
                    {mark !== null ? `$${mark.toFixed(2)}` : "—"}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-dim">SOL mark · {snapshotLabel(board.checkedAt)}</p>
                  <Sparkline />
                  <div className="mt-4">
                    <DistanceGauge distancePct={topDist} mark={mark} liquidation={top.liquidation} side={top.side} size="sm" />
                  </div>
                  <p className="mt-2.5 flex justify-between font-mono text-[11px] text-dim">
                    <span>
                      Mark <span className="text-bone">{mark !== null ? `$${mark.toFixed(2)}` : "—"}</span>
                    </span>
                    <span>
                      Liq <span className="text-lava">${top.liquidation.toFixed(2)}</span>
                    </span>
                  </p>
                  <div className="mt-4 rounded-xl border border-line bg-ink p-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Market deadline</p>
                    <p className="mt-1 text-[13px] font-bold">{deadlineLabel(nextFriday8pmUTC())}</p>
                  </div>
                  <Button size="lg" onClick={() => huntWhale(top)} className="mt-3 w-full">
                    Open Ratio Market <ArrowRight className="h-4 w-4" aria-hidden />
                  </Button>
                  <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
                    Opens the Rekt Card for {truncAddress(top.walletAddress)} — {top.leverage}x {top.side} (est.), liq ${top.liquidation.toFixed(2)}.
                  </p>
                </>
              )}
              {board && top && railTab === "stats" && (
                <dl className="space-y-2.5 font-mono text-[12px]">
                  <div className="flex justify-between"><dt className="text-dim">Wallet</dt><dd className="text-bone">{truncAddress(top.walletAddress)}</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Side / leverage</dt><dd className="text-bone">{top.side.toUpperCase()} · {top.leverage}x est.</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Entry</dt><dd className="text-bone">${top.entry.toFixed(2)}</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Liquidation</dt><dd className="text-lava">${top.liquidation.toFixed(2)}</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Position size</dt><dd className="text-bone">{formatPositionSize(top.sizeUsd)}</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Distance to liq</dt><dd className="text-bone">{topDist !== null ? `${topDist.toFixed(1)}%` : "—"}</dd></div>
                  <div className="flex justify-between"><dt className="text-dim">Snapshot</dt><dd className="text-bone">{snapshotLabel(board.checkedAt)}</dd></div>
                  {board.hunt && (
                    <div className="flex justify-between"><dt className="text-dim">Hunt scanned</dt><dd className="text-bone">{board.hunt.scannedFills} fills · {board.hunt.scannedTraders} traders</dd></div>
                  )}
                </dl>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </main>
  );
}
