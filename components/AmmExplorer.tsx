"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { formatCents, type AmmSide, type CurvePoint } from "@/lib/amm";
import type { MarketMeta } from "@/lib/markets";
import { DEFAULT_DEPOSIT_USDC } from "@/lib/constants";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import MethodNote from "@/components/MethodNote";

/**
 * Market Maker View — the pm-AMM behind every Ratio market.
 *
 * Live on-chain reserves (via /api/market/[id]/amm), the price curve,
 * and a slippage simulator. Every simulated number is labelled an
 * estimate: the curve is quoted from the live reserves with the exact
 * program math (quoteSwap / priceAfterSwap), but a real bet also pays
 * the 2% fee and moves against other traders.
 *
 * Honest states only: a resolved market shows its closed curve, a
 * failed live read says so, and no market at all is a designed empty
 * state — never a blank hole, never invented prices.
 */

interface AmmQuote {
  amountUsdc: number;
  side: AmmSide;
  outTokens: number;
  feeUsdc: number;
  priceBefore: number;
  priceAfter: number;
}

interface AmmData {
  marketId: string;
  question: string;
  symbol: string;
  deadline: string;
  volumeUsdc: number;
  trades: number;
  resolved: MarketMeta["resolved"];
  provenRecord: boolean;
  live: boolean;
  liveError?: string;
  tradable: boolean;
  yesPrice: number;
  noPrice: number;
  reserveYesUsdc: number;
  reserveNoUsdc: number;
  poolUsdc: number;
  secondsLeft: number;
  expired: boolean;
  winnerOnChain: "yes" | "no" | null;
  curve: CurvePoint[] | null;
  quote: AmmQuote | null;
}

function shortWallet(addr: string): string {
  return addr.length > 9 ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : addr;
}

function shortDeadline(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function fmtUsdc(n: number): string {
  return n % 1 === 0 ? `${n}` : n.toFixed(2);
}

/** Price curve — REKT (eruption) and SURVIVE (gold) lines over bet size. Flat colours, no gradients. */
function CurveChart({ curve, currentPrice }: { curve: CurvePoint[]; currentPrice: number }) {
  const W = 640;
  const H = 240;
  const padL = 40;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const xAt = (i: number) => padL + (i / (curve.length - 1)) * (W - padL - padR);
  const yAt = (p: number) => padT + (1 - p) * (H - padT - padB);
  const line = (pick: (c: CurvePoint) => number) =>
    curve.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(pick(c)).toFixed(1)}`).join(" ");
  const grid = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-eruption" aria-hidden />
          REKT bet — price after
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-molten" aria-hidden />
          SURVIVE bet — REKT price after
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded-full bg-dim" aria-hidden />
          Price now
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-3 w-full"
        role="img"
        aria-label={`Price curve: a bet on REKT pushes the REKT price up, a bet on SURVIVE pushes it down. Current REKT price ${formatCents(currentPrice)}.`}
      >
        {grid.map((p) => (
          <g key={p}>
            <line x1={padL} x2={W - padR} y1={yAt(p)} y2={yAt(p)} stroke="#3A1B17" strokeWidth="1" />
            <text x={padL - 6} y={yAt(p) + 4} textAnchor="end" fontSize="11" fill="#93827B" fontFamily="monospace">
              {Math.round(p * 100)}¢
            </text>
          </g>
        ))}
        <line
          x1={padL}
          x2={W - padR}
          y1={yAt(currentPrice)}
          y2={yAt(currentPrice)}
          stroke="#93827B"
          strokeWidth="1"
          strokeDasharray="5 4"
        />
        <path d={line((c) => c.rektPrice)} fill="none" stroke="#F04D2B" strokeWidth="2.5" strokeLinejoin="round" />
        <path d={line((c) => c.survivePrice)} fill="none" stroke="#FFAD45" strokeWidth="2.5" strokeLinejoin="round" />
        {curve.map((c, i) => (
          <g key={c.sizeUsdc}>
            <circle cx={xAt(i)} cy={yAt(c.rektPrice)} r="3.5" fill="#F04D2B" />
            <circle cx={xAt(i)} cy={yAt(c.survivePrice)} r="3.5" fill="#FFAD45" />
            <text x={xAt(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="#93827B" fontFamily="monospace">
              {c.sizeUsdc === 0 ? "now" : `${c.sizeUsdc}`}
            </text>
          </g>
        ))}
      </svg>
      <p className="mt-1 font-mono text-[11px] text-dim">
        Bet size in mUSDC. Each point is a single bet of that size placed now — not a sequence.
        Prices are estimates from the live pm-AMM curve.
      </p>
    </div>
  );
}

export default function AmmExplorer({
  markets,
  defaultId,
}: {
  markets: MarketMeta[];
  defaultId: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(defaultId);
  const [amount, setAmount] = useState("100");
  const [side, setSide] = useState<AmmSide>("rekt");
  const [data, setData] = useState<AmmData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = markets.find((m) => m.marketId === selectedId) ?? null;

  const load = useCallback(async (marketId: string, amountUsdc: string, s: AmmSide) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      const n = Number(amountUsdc);
      if (Number.isFinite(n) && n > 0) {
        params.set("amount", String(n));
        params.set("side", s);
      }
      const qs = params.toString();
      const res = await fetch(`/api/market/${marketId}/amm${qs ? `?${qs}` : ""}`, {
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j: AmmData = await res.json();
      setData(j);
    } catch {
      setError("Live AMM data unavailable right now — retry.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounce the amount input so typing doesn't fire a fetch per keystroke.
  const [debouncedAmount, setDebouncedAmount] = useState(amount);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedAmount(amount), 300);
    return () => clearTimeout(t);
  }, [amount]);

  useEffect(() => {
    if (!selectedId) return;
    void load(selectedId, debouncedAmount, side);
  }, [selectedId, debouncedAmount, side, load]);

  if (markets.length === 0 || !selected) {
    return (
      <Card className="mt-6">
        <CardContent>
          <p className="text-[15px] font-bold text-bone">No markets yet.</p>
          <p className="mt-1 max-w-[520px] font-mono text-[12px] leading-relaxed text-dim">
            The AMM prices a market once it is seeded. When the next whale market opens, its curve
            and liquidity will show here.
          </p>
          <Link href="/hunt" className="mt-3 inline-block">
            <Button variant="secondary" size="sm">
              Hunt the next whale
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const live = data?.live === true;
  const tradable = data?.tradable === true;
  const quote = data?.quote ?? null;
  const amountNum = Number(amount);
  const amountValid = Number.isFinite(amountNum) && amountNum > 0 && amountNum <= 10_000;

  return (
    <div>
      {/* Market picker — one chip per market, newest first. */}
      <div
        className="mt-6 flex gap-2 overflow-x-auto pb-1"
        role="group"
        aria-label="Pick a market"
      >
        {markets.map((m) => {
          const open = !m.resolved && new Date(m.deadline).getTime() > Date.now();
          const active = m.marketId === selectedId;
          return (
            <button
              key={m.marketId}
              type="button"
              onClick={() => {
                setSelectedId(m.marketId);
                setData(null);
              }}
              aria-pressed={active}
              className={`shrink-0 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${
                active ? "border-eruption/60 bg-panel2" : "border-line bg-panel hover:bg-panel2"
              }`}
            >
              <span className="flex items-center gap-2">
                <span className="font-mono text-[12px] font-bold text-bone">
                  {m.symbol} · {shortWallet(m.walletAddress)}
                </span>
                <Badge tone={open ? "live" : "neutral"} dot={open}>
                  {open ? "Live" : "Closed"}
                </Badge>
              </span>
              <span className="mt-0.5 block font-mono text-[11px] text-dim">
                {m.side} · liq ${m.liquidation} · {shortDeadline(m.deadline)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected market question. */}
      <p className="mt-4 text-[16px] font-bold leading-snug text-bone">{selected.question}</p>

      {error && (
        <Card className="mt-4 border-lava/60">
          <CardContent>
            <p className="text-[14px] font-bold text-bone">Live AMM data unavailable.</p>
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => selectedId && void load(selectedId, debouncedAmount, side)}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {loading && !data && !error && (
        <Card className="mt-4">
          <CardContent>
            <p className="font-mono text-[12px] text-dim">Reading the market on-chain…</p>
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* Price now */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>REKT price</CardTitle>
                {live ? (
                  <Badge tone={tradable ? "live" : "neutral"} dot={tradable}>
                    {tradable ? "Live" : "Closed"}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Offline</Badge>
                )}
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[40px] font-bold leading-none tabular-nums text-eruption">
                  {live ? formatCents(data.yesPrice) : "—"}
                </p>
                <CardDescription>
                  {tradable
                    ? "What a REKT share costs right now, in cents."
                    : data.winnerOnChain === "yes"
                      ? "Market resolved REKT — REKT paid 100¢, SURVIVE 0¢."
                      : data.winnerOnChain === "no"
                        ? "Market resolved SURVIVE — SURVIVE paid 100¢, REKT 0¢."
                        : "Market closed — no live price."}
                </CardDescription>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>SURVIVE price</CardTitle>
                {live ? (
                  <Badge tone={tradable ? "live" : "neutral"} dot={tradable}>
                    {tradable ? "Live" : "Closed"}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Offline</Badge>
                )}
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[40px] font-bold leading-none tabular-nums text-molten">
                  {live ? formatCents(data.noPrice) : "—"}
                </p>
                <CardDescription>
                  {tradable
                    ? "What a SURVIVE share costs right now, in cents."
                    : "The two prices always add to 100¢."}
                </CardDescription>
              </CardContent>
            </Card>
          </div>

          {/* Liquidity */}
          <Card className="mt-3">
            <CardHeader>
              <CardTitle>Liquidity</CardTitle>
              <Badge tone="neutral">Seed + trades</Badge>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-dim">Seeded</dt>
                  <dd className="mt-1 font-mono text-[16px] font-bold tabular-nums text-bone">
                    {DEFAULT_DEPOSIT_USDC} mUSDC
                  </dd>
                  <dd className="font-mono text-[11px] text-dim">at 50/50</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-dim">Pool now</dt>
                  <dd className="mt-1 font-mono text-[16px] font-bold tabular-nums text-bone">
                    {live ? `${fmtUsdc(data.poolUsdc)} mUSDC` : "—"}
                  </dd>
                  <dd className="font-mono text-[11px] text-dim">
                    {live
                      ? `REKT ${fmtUsdc(data.reserveYesUsdc)} · SURVIVE ${fmtUsdc(data.reserveNoUsdc)}`
                      : "live reserves unavailable"}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-dim">Volume</dt>
                  <dd className="mt-1 font-mono text-[16px] font-bold tabular-nums text-bone">
                    {fmtUsdc(data.volumeUsdc)} mUSDC
                  </dd>
                  <dd className="font-mono text-[11px] text-dim">recorded trades</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-wider text-dim">Trades</dt>
                  <dd className="mt-1 font-mono text-[16px] font-bold tabular-nums text-bone">
                    {data.trades}
                  </dd>
                  <dd className="font-mono text-[11px] text-dim">
                    {data.provenRecord ? "verified 2026-12-07 cycle" : "this market"}
                  </dd>
                </div>
              </dl>
              {!live && data.liveError && (
                <p className="mt-3 font-mono text-[11px] leading-relaxed text-dim">
                  Live pool unreadable: {data.liveError} Volume and trades above are the recorded
                  figures, not live reserves.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Price curve */}
          <Card className="mt-3">
            <CardHeader>
              <CardTitle>Price curve</CardTitle>
              <Badge tone={tradable ? "live" : "neutral"} dot={tradable}>
                {tradable ? "Live curve" : "Curve closed"}
              </Badge>
            </CardHeader>
            <CardContent>
              {tradable && data.curve ? (
                <CurveChart curve={data.curve} currentPrice={data.yesPrice} />
              ) : (
                <div>
                  <p className="text-[14px] font-bold text-bone">This market&apos;s curve is closed.</p>
                  <p className="mt-1 max-w-[520px] font-mono text-[12px] leading-relaxed text-dim">
                    {data.resolved
                      ? `Resolved ${data.resolved.winner === "yes" ? "REKT" : "SURVIVE"} — the AMM no longer takes bets, so there is no live curve to draw.`
                      : "The market has expired — the AMM no longer takes bets, so there is no live curve to draw."}{" "}
                    Pick an open market above to see a live curve.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Slippage simulator */}
          <Card className="mt-3">
            <CardHeader>
              <CardTitle>Slippage simulator</CardTitle>
              <Badge tone="demo">Estimate</Badge>
            </CardHeader>
            <CardContent>
              {tradable ? (
                <>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-dim">
                        Bet size (mUSDC)
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={1}
                        max={10_000}
                        step="any"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        aria-label="Bet size in mUSDC"
                        className="mt-1 block h-10 w-[160px] rounded-lg border border-line bg-ink px-3 font-mono text-[14px] font-bold tabular-nums text-bone focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
                      />
                    </label>
                    <div role="group" aria-label="Bet side" className="flex gap-2">
                      {(["rekt", "survive"] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSide(s)}
                          aria-pressed={side === s}
                          className={`h-10 rounded-lg border px-4 font-mono text-[12px] font-bold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${
                            side === s
                              ? s === "rekt"
                                ? "border-eruption bg-eruption text-white"
                                : "border-molten bg-molten text-ink"
                              : "border-line bg-ink text-bone hover:bg-panel2"
                          }`}
                        >
                          {s === "rekt" ? "REKT" : "SURVIVE"}
                        </button>
                      ))}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => selectedId && void load(selectedId, debouncedAmount, side)}
                      disabled={loading}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      Refresh
                    </Button>
                  </div>

                  {!amountValid ? (
                    <p className="mt-3 font-mono text-[12px] leading-relaxed text-dim">
                      Enter a bet size between 1 and 10,000 mUSDC to simulate it.
                    </p>
                  ) : quote ? (
                    <div className="mt-4 rounded-xl border border-line bg-ink px-4 py-3">
                      <p className="text-[15px] font-bold leading-snug text-bone">
                        A {fmtUsdc(quote.amountUsdc)} mUSDC {quote.side === "rekt" ? "REKT" : "SURVIVE"}{" "}
                        bet moves the price from {formatCents(quote.priceBefore)} to{" "}
                        {formatCents(quote.priceAfter)}{" "}
                        <span className="font-mono text-[12px] font-normal text-dim">(est.)</span>
                      </p>
                      <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
                        You&apos;d receive ≈ {fmtUsdc(quote.outTokens)}{" "}
                        {quote.side === "rekt" ? "REKT" : "SURVIVE"} shares · fee{" "}
                        {fmtUsdc(quote.feeUsdc)} mUSDC (2%). Estimate from the live pm-AMM curve —
                        a real bet also moves against other traders.
                      </p>
                    </div>
                  ) : (
                    <p className="mt-3 font-mono text-[12px] leading-relaxed text-dim">
                      {loading ? "Quoting…" : "Quote unavailable for this size right now."}
                    </p>
                  )}
                </>
              ) : (
                <div>
                  <p className="text-[14px] font-bold text-bone">No bets to simulate here.</p>
                  <p className="mt-1 max-w-[520px] font-mono text-[12px] leading-relaxed text-dim">
                    This market is closed, so a simulated bet has no live price to move. Pick an
                    open market above to simulate a bet.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="mt-6">
            <MethodNote label="How the AMM numbers are made">
              Every market is seeded with 50 mUSDC at 50/50. Prices come from the live on-chain
              reserves, rescaled for liquidity decay the way the program does (marketState). The
              curve and the simulator quote the same math as a real trade (quoteSwap /
              priceAfterSwap, 2% fee on the mUSDC leg) — a simulation is an estimate, not a
              trade: it never places a bet, and a real bet also moves against other traders.
              Resolved markets show 0¢/100¢ on the settled side, and the on-chain reserves can read
              0 once winnings are claimed — the seed and recorded trades are the market&apos;s history,
              not a live quote.
            </MethodNote>
          </div>
        </>
      )}
    </div>
  );
}
