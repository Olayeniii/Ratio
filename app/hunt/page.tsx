"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { IconDistance, IconHunt } from "@/components/icons";
import Button from "@/components/ui/Button";
import { RektCardSkeleton } from "@/components/ui/Skeleton";
import {
  deadlineLabel,
  distancePct,
  distanceText,
  distanceToLiquidation,
  nextFriday8pmUTC,
  truncAddress,
} from "@/lib/liquidation";
import { parsePositionParams, snapshotLabel } from "@/lib/position";
import { DEMO_DURATION_SECS } from "@/lib/constants";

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
        const res = await fetch("/api/price");
        if (!res.ok) throw new Error("price unavailable");
        const j = await res.json();
        if (alive) {
          setMark(j.price);
          setMarkAge(j.ageSecs ?? null);
          setMarkError(null);
          setLastTick(new Date());
        }
      } catch {
        if (alive) setMarkError("Live SOL price unavailable.");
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
  }, []);

  const dist = mark !== null && valid ? distanceToLiquidation(mark, liq, side) : null;
  const distPct = mark !== null && valid ? distancePct(mark, liq, side) : null;
  const distText = distanceText(dist, side);
  const danger = distPct !== null && distPct < 5;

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

  if (!valid) {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
        </button>
        <div className="mt-6 border border-line bg-panel p-4" role="alert">
          <p className="flex items-center gap-2 text-[15px] font-bold text-lava">
            <IconHunt className="h-5 w-5" />
            Bad hunt link.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
            This Rekt Card needs a valid wallet, side, entry, liquidation and leverage in the URL.
            Go back and hunt again.
          </p>
          <Button size="md" variant="secondary" onClick={() => router.push("/")} className="mt-3">
            Back to Hunter
          </Button>
        </div>
      </main>
    );
  }

  // Defense in depth: this card prices off the live SOL mark (Pyth SOL/USD)
  // and the market settles on SOL. A non-SOL position must never be priced
  // against the SOL mark here (2026-12-07 rail bug: a BTC whale's $40,914
  // liquidation shown next to a $61.40 SOL mark). No UI path sends a
  // non-SOL whale here — BTC/ETH rows are leaderboard-only — but a crafted
  // link must not produce a nonsense card either.
  if (symbol !== "SOL") {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
        </button>
        <div className="mt-6 border border-line bg-panel p-4" role="alert">
          <p className="flex items-center gap-2 text-[15px] font-bold text-lava">
            <IconHunt className="h-5 w-5" />
            This Rekt Card only prices SOL.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
            {truncAddress(wallet)} holds a {symbol} position — {symbol} whales are live leaderboard
            entries on Top Whales, not bettable. The market settles on SOL only, so a {symbol}{" "}
            liquidation can never be priced against the SOL mark.
          </p>
          <Button size="md" variant="secondary" onClick={() => router.push("/top-whales")} className="mt-3">
            See Top Whales
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[720px] pt-6">
      <button onClick={() => router.push("/")} className="flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to Hunter
      </button>

      <header className="mt-4">
        <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-dim">
          <img src="/ratio-symbol-dark.svg" alt="" className="h-4 w-4" />
          Rekt Card · {symbol}/USD perp · {live ? "LIVE · PHOENIX" : "DEMO"}
        </p>
        <h1 className="mt-2 font-mono text-[22px] font-bold leading-none">{truncAddress(wallet, 6, 6)}</h1>
        <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-dim">{wallet}</p>
        <p className="mt-1 font-mono text-[11px] text-dim">
          {snapshotLabel(snap.snapshotAt)} · entry, liquidation and leverage are from that snapshot —
          they do not change while you look at this card. Only the mark price below ticks live.
        </p>
      </header>

      {/* One cohesive position report — not a collection of bordered boxes. */}
      <section aria-label="Position report" className="mt-5 border border-line bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Position</p>
            <p className={`mt-1 text-[24px] font-extrabold leading-none ${side === "long" ? "text-molten" : "text-lava"}`}>
              {side === "long" ? "LONG" : "SHORT"} · {lev}x <span className="text-[12px] font-medium text-dim">est.</span>
            </p>
            <p className="mt-1 font-mono text-[11px] text-dim">
              Leverage is derived from entry/liquidation (est.) — Phoenix reports entry + liquidation, not leverage.
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-[10px] uppercase tracking-wider text-dim">
              Mark price · <span className="text-molten">● LIVE</span>
            </p>
            <p key={lastTick?.toISOString() ?? "none"} className="tick-fade mt-1 font-mono text-[24px] font-bold leading-none">
              {mark !== null ? (
                `$${mark.toFixed(2)}`
              ) : markError ? (
                <span className="text-[13px] font-medium text-lava">{markError}</span>
              ) : (
                <span className="inline-block h-6 w-24 animate-pulse rounded-lg bg-line align-middle" role="status" aria-label="Loading mark price" />
              )}
            </p>
            <p className="mt-1 font-mono text-[11px] text-dim">
              {lastTick !== null
                ? `tick ${lastTick.toLocaleTimeString("en-GB")} · Pyth push${markAge !== null ? ` · ${markAge}s old` : ""}`
                : "waiting for first tick…"}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Entry</p>
            <p className="mt-1 font-mono text-[26px] font-bold leading-none">${entry.toFixed(2)}</p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Liquidation</p>
            <p className="mt-1 font-mono text-[26px] font-bold leading-none text-lava">${liq.toFixed(2)}</p>
            <p className="mt-1 font-mono text-[11px] text-dim">Cross-margin estimate — moves with price.</p>
          </div>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <div className="flex items-baseline justify-between">
            <p className="flex items-center gap-1.5 text-[13px] font-bold">
              <IconDistance className="h-4 w-4 text-lava" />
              Distance to Liquidation
            </p>
            <p className="font-mono text-[20px] font-bold leading-none text-lava">
              {distPct !== null ? (
                `${distPct.toFixed(1)}%`
              ) : markError ? (
                <span className="text-[13px] font-medium">unavailable</span>
              ) : (
                <span className="inline-block h-5 w-12 animate-pulse rounded-lg bg-line align-middle" role="status" aria-label="Loading distance" />
              )}
            </p>
          </div>
          <div className="relative mt-2.5 h-3 w-full overflow-hidden bg-line" role="progressbar" aria-valuenow={distPct ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Distance to liquidation">
            <div
              className={`h-full volcanic-heat ${danger ? "liq-danger" : ""}`}
              style={{ width: `${distPct !== null ? 100 - distPct : 0}%` }}
            />
          </div>
          <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">{distText}</p>
          <p className="mt-1 font-mono text-[11px] text-dim">
            {danger
              ? "Under 5% — this whale is nearly rekt."
              : "Distance recomputes live on every price tick — never a static number."}
          </p>
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-dim">Market deadline — pick one</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Deadline">
            <button
              onClick={() => setChoice("friday")}
              aria-pressed={choice === "friday"}
              className={`flex items-start gap-2 border px-3 py-2.5 text-left ${choice === "friday" ? "border-molten bg-magma" : "border-line hover:bg-panel2"}`}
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
              className={`flex items-start gap-2 border px-3 py-2.5 text-left ${choice === "demo" ? "border-molten bg-magma" : "border-line hover:bg-panel2"}`}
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
        </div>

        <Button size="lg" onClick={openMarket} loading={creating} className="mt-5 w-full">
          {creating ? "Deploying to Solana…" : "Open Ratio Market"}
        </Button>
        <p className="mt-2 text-center font-mono text-[11px] leading-relaxed text-dim">
          Opens a real pm-AMM market on Solana devnet (50 mUSDC seed). The keeper — not a human —
          resolves it after the deadline from the Pyth push price.
        </p>
        {createError && (
          <p role="alert" className="mt-3 border border-lava/50 bg-panel p-3 font-mono text-[12px] leading-relaxed text-lava">
            Market not created: {createError}
          </p>
        )}
      </section>
    </main>
  );
}
