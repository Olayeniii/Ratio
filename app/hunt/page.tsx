"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { IconHunt } from "@/components/icons";
import Button from "@/components/ui/Button";
import DistanceGauge from "@/components/DistanceGauge";
import { RektCardSkeleton } from "@/components/ui/Skeleton";
import {
  deadlineLabel,
  distancePct,
  nextFriday8pmUTC,
  truncAddress,
} from "@/lib/liquidation";
import { parsePositionParams, snapshotLabel } from "@/lib/position";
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
  // Honest empty state: this page shows the report for a real position,
  // so point at the two ways to get one. Never invent a position.
  if (!valid) {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
        </button>
        <div className="mt-6 border border-line bg-panel p-5" role="status">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <IconHunt className="h-5 w-5 text-eruption" />
            No position report yet.
          </p>
          <p className="mt-2 font-mono text-[12px] leading-relaxed text-dim">
            It needs a real position to report on.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="md" onClick={() => router.push("/")}>
              Hunt a wallet
            </Button>
            <Button size="md" variant="secondary" onClick={() => router.push("/top-whales")}>
              Pick from Top Whales
            </Button>
          </div>
        </div>
      </main>
    );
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
