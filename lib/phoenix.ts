/**
 * Real Phoenix Rise whale hunt — live per-wallet perp positions, no key.
 *
 * Proven live by the proof agent 2026-12-07 (see proof/PROOF.md §1):
 *  - GET /v1/trades/{SYMBOL}/fills — recent fills, incl. transactionSignature
 *    and quoteQty; paginates with `cursor` + `hasMore` (verified live 2026-12-07).
 *  - getTransaction (mainnet) — first signer = trader authority.
 *    (web3.js versioned txs expose staticAccountKeys as PublicKey objects;
 *    legacy exposes accountKeys as strings or {pubkey} — handled below.)
 *  - GET /v1/trader/state/{authority} — open positions + per-market
 *    margin.positions[SYMBOL].liquidationPrice ("Estimated liquidation
 *    price; -1 when no boundary can be computed").
 *  - GET /v1/market/{SYMBOL}/mark-price — live mark per symbol.
 *
 * Ranking: distance% = |mark - liq| / mark, ascending, closest to rekt first.
 * There is NO Phoenix leaderboard endpoint (checked against the 85-path
 * OpenAPI spec) — the leaderboard is Ratio-computed from fills.
 *
 * Widened 2026-12-07 (Esta: the 25-fill SOL-only scan found 2 tiny $0.20M
 * positions and called them "top whales"): the hunt now pages fills
 * (200 per symbol) across SOL, BTC and ETH, prioritises candidate txs by
 * fill size (|quoteQty|, biggest trades first), and resolves authorities +
 * trader state in parallel (bounded concurrency, polite to the public API).
 * SOL whales are selected first — the market settles on SOL only (Pyth
 * SOL/USD) — BTC/ETH whales join the board as a real leaderboard, labelled
 * by market, never bettable.
 *
 * Caveats (observed live): liquidationPrice is -1 for many positions
 * (unrankable, skipped); hunt yield is low per fill (dedupe + dust
 * market-makers); the liquidation price is a LIVE estimate that moves with
 * mark/funding — a market snapshots it at creation. Settlement is the
 * price crossing that snapshot threshold: a proxy for the liquidation
 * event, not the event itself (whale can close / add collateral).
 */
import { createHash } from "crypto";
import { Connection, PublicKey } from "@solana/web3.js";
import type { Side } from "./liquidation";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
export const MAINNET_RPC_URL =
  process.env.MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";

export interface RealPosition {
  authority: string;
  symbol: string; // SOL | BTC | ETH (hunt symbols, see HUNT_SYMBOLS)
  side: Side;
  entry: number;
  liquidation: number;
  positionValueUsd: number;
  leverage: number; // derived estimate from entry/liquidation (see below)
  distancePct: number;
  riskState: string | null;
  riskTier: string | null;
  /** Which venue the position was read from — shown as a badge per row. */
  venue: "phoenix" | "jupiter";
}

export interface PhoenixFill {
  transactionSignature: string;
  instructionType?: string;
  quoteQty?: string | number;
}

/** Markets the hunt scans. SOL is the settlement market (Pyth SOL/USD). */
export const HUNT_SYMBOLS = ["SOL", "BTC", "ETH"] as const;
export const SETTLEMENT_SYMBOL = "SOL";

/** Pure: biggest trades first — a whale's fills are big; dust is not. */
export function prioritizeFills(
  fills: PhoenixFill[],
  maxCandidates: number,
): Array<{ sig: string; absQuoteUsd: number }> {
  const bySig = new Map<string, number>();
  for (const f of fills) {
    if (f.instructionType !== "PlaceMarketOrder") continue;
    if (!f.transactionSignature) continue;
    const q = Math.abs(Number(f.quoteQty ?? 0));
    const prev = bySig.get(f.transactionSignature);
    if (prev === undefined || q > prev) bySig.set(f.transactionSignature, q);
  }
  return [...bySig.entries()]
    .map(([sig, absQuoteUsd]) => ({ sig, absQuoteUsd }))
    .sort((a, b) => b.absQuoteUsd - a.absQuoteUsd)
    .slice(0, maxCandidates);
}

/**
 * Pure: biggest trades first PER SYMBOL, then merged. A global sort by
 * |quoteQty| would crowd SOL out — one BTC fill ($176k) dwarfs every SOL
 * fill ($7k), so SOL traders would never make the candidate list. Each
 * symbol keeps its own top trades; a sig seen on several symbols keeps
 * all of them for per-symbol trader accounting.
 */
export function prioritizeFillsBySymbol(
  fillsBySymbol: PhoenixFill[][],
  symbols: string[],
  perSymbol: number,
): Array<{ sig: string; absQuoteUsd: number; symbols: string[] }> {
  const bySig = new Map<string, { absQuoteUsd: number; symbols: Set<string> }>();
  fillsBySymbol.forEach((fills, i) => {
    for (const c of prioritizeFills(fills, perSymbol)) {
      const prev = bySig.get(c.sig);
      if (prev) {
        prev.symbols.add(symbols[i]);
        if (c.absQuoteUsd > prev.absQuoteUsd) prev.absQuoteUsd = c.absQuoteUsd;
      } else {
        bySig.set(c.sig, { absQuoteUsd: c.absQuoteUsd, symbols: new Set([symbols[i]]) });
      }
    }
  });
  return [...bySig.entries()]
    .map(([sig, v]) => ({ sig, absQuoteUsd: v.absQuoteUsd, symbols: [...v.symbols] }))
    .sort((a, b) => b.absQuoteUsd - a.absQuoteUsd);
}

/**
 * Pure: board order — SOL whales first (closest to rekt), then the other
 * markets (closest to rekt). SOL is the only bettable market: the pm-AMM
 * market settles on SOL, so SOL rows lead the board.
 */
export function orderBoardWhales(whales: RealPosition[]): RealPosition[] {
  const byDistance = (a: RealPosition, b: RealPosition) => a.distancePct - b.distancePct;
  const sol = whales.filter((w) => w.symbol === SETTLEMENT_SYMBOL).sort(byDistance);
  const rest = whales.filter((w) => w.symbol !== SETTLEMENT_SYMBOL).sort(byDistance);
  return [...sol, ...rest];
}

/** Pure: re-sort an ordered board by the UI sort control. */
export function sortBoardWhales(whales: RealPosition[], sort: "distance" | "size"): RealPosition[] {
  if (sort === "size") {
    return [...whales].sort((a, b) => Math.abs(b.positionValueUsd) - Math.abs(a.positionValueUsd));
  }
  return orderBoardWhales(whales);
}

/** Pure: rank positions by distance to liquidation, closest to rekt first.
 * minPositionUsd defaults to the board's $1,000 whale minimum; the
 * per-wallet hunt (lib/hunt.ts) passes 0 — any open position qualifies. */
export function rankPositions(
  positions: Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark: number }>,
  minPositionUsd: number = MIN_POSITION_USD,
): RealPosition[] {
  return positions
    .filter((p) => isFinite(p.liquidation) && p.liquidation > 0)
    .filter((p) => isFinite(p.positionValueUsd) && Math.abs(p.positionValueUsd) >= minPositionUsd)
    .map((p) => ({
      ...p,
      leverage: deriveLeverage(p.entry, p.liquidation, p.side),
      distancePct: (Math.abs(p.mark - p.liquidation) / p.mark) * 100,
    }))
    .sort((a, b) => a.distancePct - b.distancePct);
}

/** Minimum |position value| to qualify for the board. */
export const MIN_POSITION_USD = 1000;

/**
 * Leverage implied by entry + liquidation, inverting the estimate
 * liq = entry * (1 ∓ 0.9/lev). Labelled an estimate wherever shown:
 * Phoenix reports entry and liquidation, not leverage.
 * Uses the distance magnitude: Phoenix's liquidation price is a
 * cross-margin account estimate and can sit on either side of entry
 * (e.g. a profitable short whose liq is below its entry).
 */
export function deriveLeverage(entry: number, liq: number, side: Side): number {
  if (!isFinite(entry) || entry <= 0 || !isFinite(liq) || liq <= 0) return 1;
  const f = Math.abs(liq - entry) / entry;
  if (f <= 0) return 1;
  return Math.max(1, Math.round((0.9 / f) * 10) / 10);
}

async function fetchJson(url: string, label: string, timeoutMs = 10000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${label} HTTP ${res.status}`);
  return res.json();
}

async function withRetry<T>(fn: () => Promise<T>, label: string, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw new Error(`${label} failed after ${tries} tries: ${String((last as Error)?.message ?? last)}`);
}

export async function phoenixMarkPrice(symbol = "SOL"): Promise<number> {
  const j = (await fetchJson(`${PHOENIX_API}/v1/market/${symbol}/mark-price`, `mark-price ${symbol}`)) as {
    markPrice?: { price?: number | string };
  };
  const price = Number(j?.markPrice?.price);
  if (!isFinite(price) || price <= 0) throw new Error("Phoenix mark price missing");
  return price;
}

interface TraderStatePosition {
  symbol?: string;
  basePositionLots?: number | string;
  entryPriceUsd?: number | string;
}

/** Open perp positions for one trader authority, with liquidation prices. */
export async function traderPositions(
  authority: string,
  symbols: readonly string[] = HUNT_SYMBOLS,
): Promise<Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark?: number }>> {
  const state = (await fetchJson(`${PHOENIX_API}/v1/trader/state/${authority}`, `trader-state ${authority.slice(0, 4)}`)) as {
    snapshot?: {
      subaccounts?: Array<{
        margin?: {
          positions?: Record<string, { liquidationPrice?: { ui?: number | string }; positionValue?: { ui?: number | string } }>;
          riskState?: string;
          riskTier?: string;
        };
        positions?: TraderStatePosition[];
        collateral?: number | string;
      }>;
    };
  };
  const out: Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark?: number }> = [];
  for (const sa of state?.snapshot?.subaccounts ?? []) {
    const margin = sa.margin ?? {};
    const posMargins = margin.positions ?? {};
    for (const pos of sa.positions ?? []) {
      const symbol = pos.symbol ?? "";
      if (!symbols.includes(symbol)) continue;
      const pm = posMargins[symbol];
      const liq = pm ? Number(pm.liquidationPrice?.ui) : -1;
      const posValue = pm ? Number(pm.positionValue?.ui) : null;
      out.push({
        authority,
        symbol,
        side: Number(pos.basePositionLots ?? 0) >= 0 ? "long" : "short",
        entry: Number(pos.entryPriceUsd ?? NaN),
        liquidation: liq,
        positionValueUsd: posValue ?? NaN,
        riskState: margin.riskState ?? null,
        riskTier: margin.riskTier ?? null,
        venue: "phoenix",
      });
    }
  }
  return out;
}

/** Back-compat alias: SOL positions only (the pre-widening hunt). */
export const traderSolPositions = (authority: string) =>
  traderPositions(authority, ["SOL"]);

/** First signer of a transaction, tolerating versioned + legacy shapes. */
export function extractAuthority(tx: unknown): string | null {
  const msg = (tx as { transaction?: { message?: Record<string, unknown> } })?.transaction?.message;
  if (!msg) return null;
  const keys = (msg.staticAccountKeys ?? msg.accountKeys ?? []) as Array<
    string | { pubkey?: string | PublicKey } | PublicKey
  >;
  const first = keys[0];
  if (!first) return null;
  if (typeof first === "string") return first;
  if (typeof (first as PublicKey).toBase58 === "function") return (first as PublicKey).toBase58();
  const pubkey = (first as { pubkey?: string | PublicKey }).pubkey;
  if (typeof pubkey === "string") return pubkey;
  if (pubkey && typeof pubkey.toBase58 === "function") return pubkey.toBase58();
  return null;
}

export interface HuntResult {
  whales: RealPosition[];
  markPrice: number; // SOL mark — the settlement market's price
  marks: Record<string, number>;
  scannedFills: number;
  scannedTraders: number;
  skippedNoLiq: number;
  /** Mainnet getTransaction lookups: how many ran, how many threw, how
   * many returned nothing (tx null or no parseable authority). When the
   * live board shows "0 traders", these say whether every lookup failed
   * (threw) or the venue genuinely had no resolvable traders (null). */
  txLookups: { attempted: number; threw: number; null: number };
  /** Hostname of the RPC the hunt actually hit (no key, ever) — tells a
      live zero apart: mainnet.helius-rpc.com vs the public fallback
      api.mainnet-beta.solana.com when MAINNET_RPC_URL is unset. */
  rpcHost: string;
  /** First 8 hex of SHA-256 of the RPC URL — a fingerprint, not the key.
      Proves whether the deployed value matches the local one (local
      MAINNET_RPC_URL hashes to 7c90b141…). A mismatch means Vercel holds
      a different/stale key; a match means Helius is rejecting this key
      from Vercel's servers specifically. */
  rpcKeyHash: string;
  /** First lookup error, URLs stripped (the RPC URL carries the api key)
      and truncated — names a 401 / 403 / 429 / timeout instead of just
      counting "threw". */
  txFirstError?: string;
  /** Raw Helius response probe — run only when lookups threw. A plain
      fetch getVersion against the same RPC URL, reporting the exact HTTP
      status and response body (truncated). web3.js swallows the body, so
      without this the live error is only "401 : Unauthorized" and Helius
      support cannot tell a bad key from a rate-limit/abuse response.
      The body is Helius's answer, never our key. */
  rawProbe?: string;
  perSymbol: Record<string, { fills: number; traders: number; positions: number }>;
  error?: string;
}

/** Page one symbol's fills via cursor until `target` fills are collected. */
async function fetchFills(symbol: string, target: number): Promise<PhoenixFill[]> {
  const out: PhoenixFill[] = [];
  let cursor: string | undefined;
  // limit=500 returns the full target in one call (verified live
  // 2026-12-07: 500 rows in ~0.5s vs 5 pages at limit=100 in ~2.7s).
  // The loop keeps paging if the API ever caps lower than requested.
  for (let page = 0; page < 10 && out.length < target; page++) {
    const url = `${PHOENIX_API}/v1/trades/${symbol}/fills?limit=${Math.min(500, target)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const body = (await fetchJson(url, `${symbol} fills p${page}`)) as {
      data?: PhoenixFill[];
      nextCursor?: string;
      hasMore?: boolean;
    };
    out.push(...(body.data ?? []));
    if (!body.hasMore || !body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return out.slice(0, target);
}

/** Bounded parallel map — polite to the public API and the public RPC. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Hunt real whales: paged fills (SOL + BTC + ETH) → biggest trades first →
 * distinct trader authorities (parallel tx lookups) → their live positions
 * across the hunt symbols (parallel trader-state calls) → ranked.
 *
 * Selection: SOL whales first (up to `wantSol`), then other-market whales
 * (up to `wantOther`) — the market settles on SOL only, so SOL rows lead
 * the board; BTC/ETH rows are a real leaderboard, labelled by market.
 * Display order inside each group is closest to rekt first.
 */
export async function huntWhales(opts?: {
  symbols?: string[];
  fillsPerSymbol?: number;
  candidatesPerSymbol?: number;
  wantSol?: number;
  wantOther?: number;
}): Promise<HuntResult> {
  const symbols = opts?.symbols ?? [...HUNT_SYMBOLS];
  const fillsPerSymbol = opts?.fillsPerSymbol ?? 500;
  // Fewer candidates on the public RPC: 60 lookups at concurrency 3
  // + 429 retries take 60–120s on Vercel's shared IPs, far past the
  // route's wait, so the hunt never lands and the board sits on "still
  // running". 8/symbol (24 total) is the biggest trades only — the most
  // likely whales — and finishes in ~15s. Keyed Helius keeps 20/symbol.
  const candidatesPerSymbol =
    opts?.candidatesPerSymbol ?? (MAINNET_RPC_URL.includes("helius-rpc.com") ? 20 : 8);
  const wantSol = opts?.wantSol ?? 6;
  const wantOther = opts?.wantOther ?? 4;

  // Marks + fills run concurrently — marks are only needed at ranking
  // time, so there is no reason to serialise them before the fills.
  const [marksEntries, fillsBySymbol] = await Promise.all([
    Promise.all(symbols.map(async (s) => [s, await phoenixMarkPrice(s)] as const)),
    // Page fills per symbol, in parallel (500/symbol ≈ 15–30 min of trading).
    Promise.all(symbols.map((s) => fetchFills(s, fillsPerSymbol))),
  ]);
  const marks = Object.fromEntries(marksEntries);
  const mark = marks[SETTLEMENT_SYMBOL];

  const allFills = fillsBySymbol.flat();
  // Biggest trades first PER SYMBOL — a global |quoteQty| sort would let one
  // BTC fill ($176k) crowd every SOL fill ($7k) out of the candidate list.
  const prioritized = prioritizeFillsBySymbol(fillsBySymbol, symbols, candidatesPerSymbol);

  // 2. Resolve authorities from tx signatures, bounded parallel.
  // The public mainnet RPC 429s getTransaction hard under burst load
  // (observed live 2026-12-07: 90 lookups at concurrency 6 → most failed,
  // only 11 traders found). On the public fallback endpoint, concurrency 3
  // + a 250ms pause per lookup stays under the limit; the 60s cache makes
  // repeat loads instant. On a keyed endpoint (MAINNET_RPC_URL set, e.g.
  // Helius mainnet, 50 RPS on the Developer plan), the burst budget is far
  // higher, so the hunt runs hotter — the cold-cache hunt is the route's
  // critical path (measured 2026-12-07: 27s public / 14s keyed at
  // concurrency 3; ~7s keyed at 12). 12 concurrent getTransaction is
  // ~35 req/s peak, inside the keyed budget; withRetry still caps a
  // failing lookup at 3 tries. Keyed-ness is detected from the URL
  // itself, NOT from whether the var is set — otherwise pointing the var
  // at the public endpoint (the Helius-401 stopgap) would still run hot
  // and 429.
  const keyedRpc = MAINNET_RPC_URL.includes("helius-rpc.com");
  const txConcurrency = keyedRpc ? 12 : 3;
  const txPauseMs = keyedRpc ? 50 : 250;
  const mainnet = new Connection(MAINNET_RPC_URL, "confirmed");
  // Counters for the huntNote: a failed lookup returns null either way,
  // so without these "0 traders" is indistinguishable from an empty venue.
  // `threw` = withRetry gave up (RPC error / rate limit); `null` = the
  // lookup answered but yielded no authority (tx null or unparseable).
  // The first error is kept (sanitized) so a live zero names its cause.
  let txThrew = 0;
  let txNull = 0;
  let txFirstError: string | undefined;
  const sanitizeError = (e: unknown): string => {
    const msg = e instanceof Error ? e.message : String(e);
    // The RPC URL carries the api key — never let a URL into the note.
    return msg.replace(/https?:\/\/\S+/g, "[url]").slice(0, 120);
  };
  const authorities = await mapWithConcurrency(prioritized, txConcurrency, async ({ sig }) => {
    let tx: unknown;
    let threw = false;
    try {
      tx = await withRetry(
        () => mainnet.getTransaction(sig, { maxSupportedTransactionVersion: 0 }),
        `getTx ${sig.slice(0, 8)}`,
      );
    } catch (e) {
      threw = true;
      tx = null;
      if (!txFirstError) txFirstError = sanitizeError(e);
    }
    await new Promise((r) => setTimeout(r, txPauseMs));
    if (threw) {
      txThrew++;
      return null;
    }
    if (!tx) {
      txNull++;
      return null;
    }
    const authority = extractAuthority(tx);
    if (!authority) txNull++;
    return authority;
  });
  const seen = new Set<string>();
  const traders: string[] = [];
  // Traders resolved per symbol, for the honest "scanned" line on the board.
  const tradersBySymbol = new Map<string, Set<string>>();
  for (const s of symbols) tradersBySymbol.set(s, new Set());
  prioritized.forEach((c, i) => {
    const a = authorities[i];
    if (!a) return;
    for (const s of c.symbols) tradersBySymbol.get(s)!.add(a);
    if (!seen.has(a)) {
      seen.add(a);
      traders.push(a);
    }
  });

  // 3. Trader state per authority, bounded parallel.
  const perSymbol: HuntResult["perSymbol"] = {};
  for (const s of symbols) {
    perSymbol[s] = {
      fills: fillsBySymbol[symbols.indexOf(s)].length,
      traders: tradersBySymbol.get(s)!.size,
      positions: 0,
    };
  }
  let skippedNoLiq = 0;
  const candidates: Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark: number }> = [];
  const positionLists = await mapWithConcurrency(traders, 6, async (authority) => {
    try {
      return await traderPositions(authority, symbols);
    } catch {
      return [];
    }
  });
  positionLists.forEach((positions) => {
    for (const p of positions) {
      if (!isFinite(p.liquidation) || p.liquidation <= 0) {
        skippedNoLiq++;
        continue;
      }
      if (!isFinite(p.entry) || p.entry <= 0) continue;
      const m = marks[p.symbol];
      if (!isFinite(m)) continue;
      candidates.push({ ...p, mark: m });
    }
  });
  for (const p of candidates) perSymbol[p.symbol].positions += 1;

  const ranked = rankPositions(candidates);
  const sol = ranked.filter((w) => w.symbol === SETTLEMENT_SYMBOL).slice(0, wantSol);
  const rest = ranked.filter((w) => w.symbol !== SETTLEMENT_SYMBOL).slice(0, wantOther);
  const whales = orderBoardWhales([...sol, ...rest]);
  // Raw probe, only when lookups threw: one plain fetch getVersion against
  // the same RPC URL, so the live note carries Helius's exact HTTP status
  // AND body (web3.js swallows the body — "401 : Unauthorized" alone
  // cannot tell a bad key from a rate-limit/abuse response). The body is
  // Helius's answer; it never contains our key, but any api-key-looking
  // substring is stripped anyway.
  // Plus a URL-structure check (Helius AI 2026-12-07): the key fingerprint
  // cannot catch a malformed URL — a trailing space/newline in the env var
  // or a broken ?api-key= still hashes fine but 401s. So log the URL's
  // SHAPE (never the key value): total length, leading/trailing
  // whitespace (escaped), query-param name, and the raw api-key value's
  // length + whether it contains whitespace. The key itself is read from
  // the RAW string (new URL() trims whitespace, which would hide it).
  let rawProbe: string | undefined;
  if (txThrew > 0) {
    const urlCheck = (() => {
      const u = MAINNET_RPC_URL;
      const esc = (s: string) => s.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").replace(/ /g, "·");
      const lead = u.match(/^\s+/)?.[0] ?? "";
      const trail = u.match(/\s+$/)?.[0] ?? "";
      const m = u.match(/[?&]api-key=([^&]*)/);
      const rawKey = m ? m[1] : "";
      let queryKey = "(none)";
      try {
        queryKey = [...new URL(u).searchParams.keys()].join(",") || "(none)";
      } catch {
        queryKey = "(unparseable)";
      }
      return `url len ${u.length}, leadWs ${lead ? esc(lead) : "none"}, trailWs ${trail ? esc(trail) : "none"}, query ${queryKey}, keyLen ${rawKey.length}, keyWs ${/\s/.test(rawKey)}`;
    })();
    try {
      // DIAG-ONLY (2026-12-08): log the request as constructed by our code
      // and the full response, server-side only (Vercel function logs).
      // Nothing here is exposed in the public hunt note. The logged body is
      // the serialized body as constructed by this code, NOT the exact bytes
      // transmitted over the network — the runtime may add/modify headers
      // before transmission. Remove after the investigation.
      const diagId = `diag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const diagBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getVersion", params: [] });
      const diagUrlRedacted = MAINNET_RPC_URL.replace(/api-key=[^&\s"']+/gi, "api-key=<redacted>");
      const diagHeaders = { "Content-Type": "application/json" };
      const res = await fetch(MAINNET_RPC_URL, {
        method: "POST",
        headers: diagHeaders,
        body: diagBody,
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.text()).replace(/api-key=[^&\s"']+/gi, "api-key=[redacted]").slice(0, 200);
      const resHeaders = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join("; ").replace(/api-key=[^&\s"']+/gi, "api-key=<redacted>");
      console.log(`[HELIUS-DIAG ${diagId}] OUT method=POST url=${diagUrlRedacted} explicitHeaders=${JSON.stringify(diagHeaders)} constructedBody=${diagBody} | IN status=${res.status} headers=${resHeaders} body=${body} | ${urlCheck}`);
      rawProbe = `HTTP ${res.status} ${body} | ${urlCheck}`;
    } catch (e) {
      rawProbe = `probe failed: ${sanitizeError(e)} | ${urlCheck}`;
    }
  }
  return {
    whales,
    markPrice: mark,
    marks,
    scannedFills: allFills.length,
    scannedTraders: traders.length,
    skippedNoLiq,
    txLookups: { attempted: prioritized.length, threw: txThrew, null: txNull },
    rpcHost: (() => {
      try {
        return new URL(MAINNET_RPC_URL).hostname;
      } catch {
        return "invalid-url";
      }
    })(),
    rpcKeyHash: createHash("sha256").update(MAINNET_RPC_URL).digest("hex").slice(0, 8),
    txFirstError,
    rawProbe,
    perSymbol,
  };
}

// ---- Stale-while-revalidate hunt cache — the route NEVER blocks on a cold hunt ----
//
// The cold-cache hunt takes ~8s on a keyed RPC (27s on the public fallback),
// and Vercel serverless instances start cold with an empty module cache.
// Awaiting the full hunt in the route therefore timed the route out (60s,
// empty body — the board stuck on skeletons live, 2026-12-07). So the hunt
// runs in the background behind this cache, exactly like the Jupiter scan
// (lib/jupiter.ts): the route serves whatever is cached immediately and
// the refresh fills it in. `waitPhoenixHunt` lets a caller wait briefly
// for a cold hunt to land instead of answering with the scanning board.
//
// Cache TTL 60s (same as before); a failed refresh is not retried for
// 30s so a persistently failing hunt does not retry-storm every request.
let phoenixCache: { at: number; result: HuntResult } | null = null;
let phoenixRefresh: Promise<HuntResult> | null = null;
let phoenixFailedAt = 0;
let phoenixLastError: string | null = null;
const PHOENIX_CACHE_MS = 60_000;
const PHOENIX_RETRY_MS = 30_000;

function startPhoenixRefresh(): Promise<HuntResult> {
  if (!phoenixRefresh) {
    phoenixRefresh = huntWhales()
      .then((r) => {
        phoenixCache = { at: Date.now(), result: r };
        phoenixRefresh = null;
        phoenixLastError = null;
        return r;
      })
      .catch((e) => {
        phoenixRefresh = null;
        phoenixFailedAt = Date.now();
        phoenixLastError = e instanceof Error ? e.message : String(e);
        throw e;
      });
  }
  return phoenixRefresh;
}

export type PhoenixHuntState = {
  result: HuntResult | null;
  status: "ready" | "scanning" | "unavailable";
  error?: string;
};

/**
 * Non-blocking read of the Phoenix hunt. Fresh cache → ready immediately.
 * Stale cache → served immediately while a refresh runs in the background
 * (status "scanning"). No cache yet → starts the refresh and reports
 * "scanning" (result null). A recent failed refresh with no retry due
 * reports "unavailable" with the error instead of spinning.
 */
export function getPhoenixHunt(): PhoenixHuntState {
  const now = Date.now();
  if (phoenixCache && now - phoenixCache.at < PHOENIX_CACHE_MS) {
    return { result: phoenixCache.result, status: "ready" };
  }
  if (!phoenixRefresh && now - phoenixFailedAt > PHOENIX_RETRY_MS) {
    // Fire-and-forget: the route never awaits this. Swallow the rejection
    // here — the error is recorded on phoenixLastError for the next caller.
    startPhoenixRefresh().catch(() => {});
  }
  if (phoenixCache) return { result: phoenixCache.result, status: "scanning" };
  if (phoenixRefresh) return { result: null, status: "scanning" };
  return { result: null, status: "unavailable", error: phoenixLastError ?? "Phoenix hunt failed" };
}

/**
 * Wait at most `timeoutMs` for the in-flight (or just-started) hunt to
 * land. Returns the hunt result, a stale cached result, or null on
 * timeout / failure. Never throws — callers answer with the scanning
 * board when it returns null.
 */
export async function waitPhoenixHunt(timeoutMs: number): Promise<HuntResult | null> {
  const cur = getPhoenixHunt();
  if (cur.result) return cur.result;
  if (!phoenixRefresh) return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  try {
    return await Promise.race([phoenixRefresh, timeout]);
  } catch {
    return null;
  }
}

/**
 * Back-compat: the full hunt result, awaiting the background refresh.
 * Prefer getPhoenixHunt / waitPhoenixHunt in routes — this blocks.
 */
export async function huntWhalesCached(): Promise<HuntResult> {
  const r = await waitPhoenixHunt(30_000);
  if (r) return r;
  throw new Error(phoenixLastError ?? "Phoenix hunt did not complete");
}
