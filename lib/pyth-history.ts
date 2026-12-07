/**
 * Pyth price PATH over a market window — off-chain Pyth Benchmarks
 * (TradingView shim, 1-minute candles, public, no key).
 *
 * Why: the market rule is "REKT if SOL HITS the liquidation price BEFORE the
 * deadline". A single price read at resolve time cannot answer that — a long
 * wicked to its liq on Wednesday and recovered by Friday must still be REKT,
 * and the outcome must not depend on WHEN someone calls /api/resolve.
 * The window low/high answers it, and is identical no matter who resolves
 * or when.
 */
export const PYTH_BENCHMARKS_HISTORY =
  "https://benchmarks.pyth.network/v1/shims/tradingview/history";
export const PYTH_SOL_SYMBOL = "Crypto.SOL/USD";
/** A window counts as fully covered if candles start/end within this slack. */
export const COVERAGE_SLACK_SECS = 120;

export interface WindowPath {
  low: number;
  high: number;
  firstBar: number; // unix secs, start of first candle
  lastBar: number; // unix secs, start of last candle
  bars: number;
  /** true iff candles cover the whole [from, to] window (within slack). */
  complete: boolean;
  source: "pyth-benchmarks-1m";
}

interface TvHistory {
  s?: string;
  t?: number[];
  h?: number[];
  l?: number[];
}

/** Pure: reduce TradingView-shim candles to the window's low/high + coverage. */
export function reduceCandles(j: TvHistory, fromSec: number, toSec: number): WindowPath | null {
  if (j?.s !== "ok" || !Array.isArray(j.t) || !Array.isArray(j.h) || !Array.isArray(j.l)) return null;
  let low = Infinity;
  let high = -Infinity;
  let first = Infinity;
  let last = -Infinity;
  let bars = 0;
  for (let i = 0; i < j.t.length; i++) {
    const t = j.t[i];
    // Keep only candles that overlap the window (a 1m bar starting <= to).
    if (!isFinite(t) || t < fromSec - 60 || t > toSec) continue;
    const h = Number(j.h[i]);
    const l = Number(j.l[i]);
    if (!isFinite(h) || !isFinite(l) || h <= 0 || l <= 0) continue;
    low = Math.min(low, l);
    high = Math.max(high, h);
    first = Math.min(first, t);
    last = Math.max(last, t);
    bars++;
  }
  if (bars === 0) return null;
  const complete = first <= fromSec + COVERAGE_SLACK_SECS && last + 60 >= toSec - COVERAGE_SLACK_SECS;
  return { low, high, firstBar: first, lastBar: last, bars, complete, source: "pyth-benchmarks-1m" };
}

export async function windowPath(from: Date, to: Date): Promise<WindowPath | null> {
  const fromSec = Math.floor(from.getTime() / 1000);
  const toSec = Math.floor(to.getTime() / 1000);
  const url =
    `${PYTH_BENCHMARKS_HISTORY}?symbol=${encodeURIComponent(PYTH_SOL_SYMBOL)}` +
    `&resolution=1&from=${fromSec - 60}&to=${toSec}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    return reduceCandles((await res.json()) as TvHistory, fromSec, toSec);
  } catch {
    return null;
  }
}
