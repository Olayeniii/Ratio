"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { MarketSkeleton } from "@/components/ui/Skeleton";
import { truncAddress } from "@/lib/liquidation";

interface MarketRow {
  marketId: string;
  question: string;
  walletAddress: string;
  side: "long" | "short";
  volumeUsdc: number;
  trades: number;
  resolved: { winner: "yes" | "no"; txSignature: string; price: number; priceSource: string } | null;
  provenRecord?: boolean;
}

interface BoardWhale {
  walletAddress: string;
  label: string;
  symbol: string;
  side: "long" | "short";
  leverage: number;
  entry: number;
  liquidation: number;
  sizeUsd: number;
  distancePct?: number;
  venue?: "phoenix" | "jupiter";
  demo?: boolean;
}

interface Board {
  source: string;
  markPrice: number | null;
  whales: BoardWhale[];
  checkedAt: string;
  huntNote?: string;
}

function solscanTx(sig: string) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <Card className="p-4">
      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-dim">{label}</p>
      <p className="mt-2 font-mono text-[28px] font-bold leading-none text-bone">{value}</p>
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">{sub}</p>
    </Card>
  );
}

function SoonCard({ label, note }: { label: string; note: string }) {
  return (
    <Card className="p-4">
      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-dim">{label}</p>
      <p className="mt-2 text-[16px] font-extrabold text-bone">SOON</p>
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">{note}</p>
    </Card>
  );
}

export default function StatsPage() {
  const router = useRouter();
  const [markets, setMarkets] = useState<MarketRow[] | null>(null);
  const [marketsError, setMarketsError] = useState<string | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/markets");
        const j = await res.json();
        if (!res.ok) throw new Error(j.error ?? `markets ${res.status}`);
        if (alive) setMarkets(j.markets as MarketRow[]);
      } catch (e) {
        if (alive) setMarketsError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/whales");
        const j = await res.json();
        if (!res.ok) throw new Error(j.error ?? `whales ${res.status}`);
        if (alive) setBoard(j as Board);
      } catch (e) {
        if (alive) setBoardError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const total = markets?.length ?? null;
  const liveCount = markets?.filter((m) => !m.resolved && !m.provenRecord).length ?? null;
  const resolvedCount = markets?.filter((m) => m.resolved).length ?? null;
  const totalVolume = markets?.reduce((s, m) => s + m.volumeUsdc, 0) ?? null;
  const totalTrades = markets?.reduce((s, m) => s + m.trades, 0) ?? null;
  const proven = markets?.find((m) => m.provenRecord) ?? null;

  const isDemoBoard = board?.source === "demo";
  const liveWhales = board && !isDemoBoard ? board.whales : [];
  const closestSol = liveWhales.find((w) => w.symbol === "SOL") ?? null;

  return (
    <main className="mx-auto w-full max-w-[880px] pt-6">
      <header>
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Pressure Terminal · Stats
        </p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Stats</h1>
          <span className="rounded-md border border-line bg-panel px-2 py-1 font-mono text-[10px] font-bold tracking-wider text-molten">
            SOLANA DEVNET · mUSDC STAKES
          </span>
        </div>
        <p className="mt-2 max-w-[640px] font-mono text-[12px] leading-relaxed text-dim">
          Only real numbers, or marked soon.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => router.push("/market")}>
            ← Betting Floor
          </Button>
          <Button size="sm" variant="secondary" onClick={() => router.push("/")}>
            Hunt a whale →
          </Button>
        </div>
      </header>

      {/* Markets — real counts from /api/markets */}
      <section aria-label="Markets" className="mt-6">
        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-dim">
          Markets · real numbers
        </p>
        {marketsError && !markets ? (
          <Card className="mt-3 p-5" role="alert">
            <p className="text-[15px] font-bold text-lava">Couldn&apos;t load market counts.</p>
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">{marketsError}</p>
          </Card>
        ) : !markets ? (
          <div className="mt-3">
            <MarketSkeleton />
          </div>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatCard
                label="Markets created"
                value={String(total ?? 0)}
                sub={`${resolvedCount ?? 0} resolved · ${liveCount ?? 0} live`}
              />
              <StatCard
                label="Total volume"
                value={`${(totalVolume ?? 0).toFixed(1)} mUSDC`}
                sub="All markets, all trades"
              />
              <StatCard
                label="Total trades"
                value={String(totalTrades ?? 0)}
                sub="On-chain swaps across every market"
              />
            </div>
            {proven && (
              <Card className="mt-3 p-4 sm:p-5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-dim">
                  The proven cycle · 7 Dec 2026
                </p>
                <p className="mt-2 text-[15px] font-extrabold leading-snug">
                  Market 276309651525111 — SURVIVE won.
                </p>
                <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
                  Whale {truncAddress(proven.walletAddress)} · SOL short · entry $60.56 · liquidation
                  $143.95 · settled $60.98 Pyth SOL/USD · 8 on-chain signatures (create, 2 swaps,
                  resolve, claim, 3 faucet).
                </p>
                <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                  <a className="text-bone underline" href="/market?marketId=G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV">
                    Market page
                  </a>
                  {proven.resolved && (
                    <a className="text-bone underline" href={solscanTx(proven.resolved.txSignature)} target="_blank" rel="noreferrer">
                      resolve tx
                    </a>
                  )}
                  <a
                    className="text-bone underline"
                    href={solscanTx("o1wTtQrnKvkPF3DKgzCLdrvP5eSD2HucJP22b79SZEcuN9Up8chrM32mxPvbMUPaCquekEbrTqNA4uMrKvbavhb")}
                    target="_blank"
                    rel="noreferrer"
                  >
                    claim tx
                  </a>
                </p>
              </Card>
            )}
          </>
        )}
      </section>

      {/* Live board — real, current, from /api/whales */}
      <section aria-label="Live board" className="mt-8">
        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-dim">
          Live board · right now
        </p>
        {boardError && !board ? (
          <Card className="mt-3 p-5" role="alert">
            <p className="text-[15px] font-bold text-lava">Couldn&apos;t load the live board.</p>
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">{boardError}</p>
          </Card>
        ) : !board ? (
          <div className="mt-3">
            <MarketSkeleton />
          </div>
        ) : isDemoBoard ? (
          <Card className="mt-3 p-5" role="status">
            <p className="text-[15px] font-bold">No live whales on the board right now.</p>
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
              The real hunt found 0 rankable positions — no live count to show.
              {board.markPrice !== null && <> Live SOL mark: ${board.markPrice.toFixed(2)}.</>}
            </p>
            <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
              Checked {new Date(board.checkedAt).toLocaleString()} · source: {board.source}
            </p>
          </Card>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatCard
                label="Whales on the board"
                value={String(liveWhales.length)}
                sub={`Live open perp positions · ${board.source}`}
              />
              <StatCard
                label="Closest to rekt"
                value={closestSol && closestSol.distancePct !== undefined ? `${closestSol.distancePct.toFixed(1)}%` : "—"}
                sub={
                  closestSol
                    ? `${closestSol.label} · ${truncAddress(closestSol.walletAddress)} · ${closestSol.side} · liq $${closestSol.liquidation.toFixed(2)}`
                    : "No SOL whale on the board"
                }
              />
              <StatCard
                label="SOL mark"
                value={board.markPrice !== null ? `$${board.markPrice.toFixed(2)}` : "—"}
                sub="Settlement uses Pyth, not this mark"
              />
            </div>
            <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
              Checked {new Date(board.checkedAt).toLocaleString()} ·{" "}
              <a className="text-bone underline" href="/top-whales">
                full board →
              </a>
            </p>
          </>
        )}
      </section>

      {/* Soon — never invented */}
      <section aria-label="Coming soon" className="mt-8">
        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-dim">
          Soon · not invented yet
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <SoonCard
            label="Volume history"
            note="A chart appears once markets run longer."
          />
          <SoonCard
            label="Win rates"
            note="Needs resolved markets — one is not a rate."
          />
          <SoonCard
            label="Historical performance"
            note="Past cycles land here as they resolve."
          />
        </div>
      </section>
    </main>
  );
}
