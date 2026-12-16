/**
 * Pyth price PATH over a market window — Pyth Pro History
 * (https://pyth.dourolabs.app/v1/{channel}/history, 1-minute OHLC,
 * Bearer PYTH_PRO_API_KEY, server-side only).
 *
 * Why: the market rule is "REKT if SOL HITS the liquidation price BEFORE the
 * deadline". A single price read at resolve time cannot answer that — a long
 * wicked to its liq on Wednesday and recovered by Friday must still be REKT,
 * and the outcome must not depend on WHEN someone calls /api/resolve.
 * The window low/high answers it, and is identical no matter who resolves
 * or when.
 *
 * History: this used the public Pyth Benchmarks TradingView shim
 * (benchmarks.pyth.network/v1/shims/tradingview/history). That endpoint was
 * retired with the Pyth Core upgrade (sunset 2026-08-26) and now returns
 * 404 everywhere. The replacement is Pyth Pro History, same candle shape,
 * keyed. The key stays server-side — never logged, never in client code.
 */
export const PYTH_PRO_HISTORY_BASE = "https://pyth.dourolabs.app/v1";
export const PYTH_PRO_CHANNEL = "fixed_rate@200ms";
export const PYTH_PRO_HISTORY =
  `${PYTH_PRO_HISTORY_BASE}/${PYTH_PRO_CHANNEL}/history`;
export const PYTH_SOL_SYMBOL = "Crypto.SOL/USD";
export const PYTH_BTC_SYMBOL = "Crypto.BTC/USD";
export const PYTH_ETH_SYMBOL = "Crypto.ETH/USD";
/** A window counts as fully covered if candles start/end within this slack. */
export const COVERAGE_SLACK_SECS = 120;
/** History is fetched in slices of this size (6 hours of 1m candles). A
 * market window can span ~32 hours; one giant request against a degraded
 * endpoint times out whole, while slices let the healthy part of the
 * window still prove a touch. */
export const HISTORY_CHUNK_SECS = 6 * 60 * 60;
/** Per-chunk timeout. The old single fetch aborted at 10s and swallowed
 * the HTTP status, so a slow endpoint and a refused key looked identical. */
export const HISTORY_CHUNK_TIMEOUT_MS = 20_000;
/** A gap between consecutive 1m bars larger than this breaks coverage. */
export const MAX_BAR_GAP_SECS = 180;

export interface WindowPath {
  low: number;
  high: number;
  firstBar: number; // unix secs, start of first candle
  lastBar: number; // unix secs, start of last candle
  bars: number;
  /** true iff candles cover the whole [from, to] window (within slack). */
  complete: boolean;
  source: "pyth-pro-history-1m";
}

interface TvHistory {
  s?: string;
  t?: number[];
  h?: number[];
  l?: number[];
}

/** Pure: reduce TradingView-format candles to the window's low/high + coverage. */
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
  return { low, high, firstBar: first, lastBar: last, bars, complete, source: "pyth-pro-history-1m" };
}

export function buildHistoryUrl(symbol: string, fromSec: number, toSec: number): string {
  return (
    `${PYTH_PRO_HISTORY}?symbol=${encodeURIComponent(symbol)}` +
    `&resolution=1&from=${fromSec - 60}&to=${toSec}`
  );
}

/** Pure: split [fromSec, toSec] into consecutive chunk ranges. */
export function chunkRanges(
  fromSec: number,
  toSec: number,
  chunkSecs: number = HISTORY_CHUNK_SECS,
): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  for (let start = fromSec; start <= toSec; start += chunkSecs) {
    out.push({ from: start, to: Math.min(start + chunkSecs, toSec) });
  }
  return out.length > 0 ? out : [{ from: fromSec, to: toSec }];
}

/** Pure: merge per-chunk TradingView candle sets into one, deduped by bar
 * time (chunk boundaries overlap by one bar) and sorted ascending. */
export function mergeCandles(chunks: TvHistory[]): TvHistory {
  const byTime = new Map<number, { h: number; l: number }>();
  for (const j of chunks) {
    if (j?.s !== "ok" || !Array.isArray(j.t) || !Array.isArray(j.h) || !Array.isArray(j.l)) continue;
    for (let i = 0; i < j.t.length; i++) {
      const t = j.t[i];
      const h = Number(j.h[i]);
      const l = Number(j.l[i]);
      if (!isFinite(t) || !isFinite(h) || !isFinite(l) || h <= 0 || l <= 0) continue;
      const prev = byTime.get(t);
      // Overlapping boundary bar: keep the wider range, never narrow it.
      byTime.set(t, prev ? { h: Math.max(prev.h, h), l: Math.min(prev.l, l) } : { h, l });
    }
  }
  const t = [...byTime.keys()].sort((a, b) => a - b);
  return { s: "ok", t, h: t.map((x) => byTime.get(x)!.h), l: t.map((x) => byTime.get(x)!.l) };
}

/**
 * Pure: reduce merged chunks to a WindowPath. Coverage is complete only
 * when every chunk succeeded AND the merged bars cover the window ends
 * within slack AND no interior gap exceeds MAX_BAR_GAP_SECS — a missing
 * middle chunk must never read as complete, or SURVIVE could resolve on
 * a window nobody actually saw.
 */
export function reduceMergedCandles(
  chunks: TvHistory[],
  fromSec: number,
  toSec: number,
  allChunksOk: boolean,
): WindowPath | null {
  const merged = mergeCandles(chunks);
  const reduced = reduceCandles(merged, fromSec, toSec);
  if (!reduced) return null;
  let gapOk = true;
  const times = (merged.t ?? []).filter((t) => t >= fromSec - 60 && t <= toSec);
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > MAX_BAR_GAP_SECS) {
      gapOk = false;
      break;
    }
  }
  return { ...reduced, complete: reduced.complete && allChunksOk && gapOk };
}

/** One chunk fetch: candles on success, null on failure (after one retry).
 * Failures log the HTTP status (or the error) with symbol + chunk range —
 * never the key — so a refused key, a rate limit, and a slow endpoint are
 * distinguishable in the logs instead of all reading as "unavailable". */
async function fetchChunk(
  symbol: string,
  fromSec: number,
  toSec: number,
  key: string,
): Promise<TvHistory | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(buildHistoryUrl(symbol, fromSec, toSec), {
        headers: { accept: "application/json", authorization: `Bearer ${key}` },
        // Settlement evidence must never come from the Next.js Data Cache.
        cache: "no-store",
        signal: AbortSignal.timeout(HISTORY_CHUNK_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `pyth-history: HTTP ${res.status} for ${symbol} chunk ${fromSec}-${toSec} (attempt ${attempt + 1}/2)`,
        );
        continue;
      }
      return (await res.json()) as TvHistory;
    } catch (e) {
      console.warn(
        `pyth-history: fetch failed for ${symbol} chunk ${fromSec}-${toSec} (attempt ${attempt + 1}/2): ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`,
      );
    }
  }
  return null;
}

/**
 * Fetch the 1-minute window path for a symbol via Pyth Pro History, in
 * 6-hour chunks merged before reducing. Keeper semantics are unchanged:
 *  - null when the key is missing or NO chunk returned candles — the
 *    keeper refuses on null, it never resolves wrong;
 *  - a partial path (some chunks failed) still proves a touch, so REKT
 *    resolves on it, but `complete` is false, so SURVIVE still refuses
 *    until coverage is whole.
 */
export async function windowPath(
  from: Date,
  to: Date,
  symbol: string = PYTH_SOL_SYMBOL,
): Promise<WindowPath | null> {
  const key = process.env.PYTH_PRO_API_KEY;
  if (!key) return null;
  const fromSec = Math.floor(from.getTime() / 1000);
  const toSec = Math.floor(to.getTime() / 1000);
  const ranges = chunkRanges(fromSec, toSec);
  const chunks: TvHistory[] = [];
  let allChunksOk = true;
  for (const r of ranges) {
    const chunk = await fetchChunk(symbol, r.from, r.to, key);
    if (chunk === null || chunk.s !== "ok") {
      allChunksOk = false;
      continue;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return null;
  return reduceMergedCandles(chunks, fromSec, toSec, allChunksOk);
}
