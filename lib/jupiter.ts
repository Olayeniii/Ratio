/**
 * Jupiter Perps — second whale source for the Top Whales board.
 *
 * VERIFIED LIVE 2026-12-07 (do not re-derive from memory; see evidence):
 * - Drift is DEAD and must NOT be used. Evidence: ~$285M exploit 2026-04-01,
 *   deposits/withdrawals suspended, full operational pause (Drift's own X
 *   post 2026-04-01); as of 2026-09-15 "Drift has not reopened to the public
 *   since its April 1, 2026 exploit" (evedex); DefiLlama 2026-12-07: Drift
 *   Trade TVL $540,213 (was $304.7M 2026-03-28); Drift data API unreachable
 *   (HTTP 000), DLOB `l2` empty; on-chain, decisive: Drift v2 program
 *   `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH` state PDA exists but the
 *   SOL perp market PDA (index 0) and markets 1, 2, 3 are ALL NULL. No perp
 *   markets exist on the program any more. Jupiter Perps is the second
 *   source instead.
 * - Jupiter Perps program `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`,
 *   no REST API, positions on chain only. Live 2026-12-07: 897,110 Position
 *   accounts on the program; SOL positions 586,834; open SOL positions
 *   (sizeUsd > 0) 2,788; largest open SOL position $3,559,185.72.
 * - Position account layout VERIFIED against the Solnet C# SDK source
 *   (`Solnet.JupiterPerps/accounts/Position.cs`, discriminator
 *   `VZMoMoKgZQb` — matches the sha256-derived discriminator below):
 *   discriminator 8B, owner 32B (8..40), pool 32B (40..72), custody 32B
 *   (72..104), collateralCustody 32B (104..136), openTime i64 (136..144),
 *   updateTime i64 (144..152), side u8 (152; Side enum None=0, Long=1,
 *   Short=2 — verified in `types/Enums.cs`; a 20-position live sample gave
 *   15× side 1, 5× side 2, no 0s), price u64 (153..161), sizeUsd u64
 *   (161..169), collateralUsd u64 (169..177), realisedPnlUsd i64 (177..185),
 *   cumulativeInterestSnapshot u128 (185..201), lockedAmount u64 (201..209),
 *   bump u8 (209). On-chain accounts are 216 bytes, not 210 — 6 extra
 *   trailing bytes after bump in the current program version; all fields we
 *   read sit before offset 210, so the tail is ignored. Full decode of the
 *   top 3 SOL positions validated the layout (entries $127.09 / $60.68 /
 *   $57.65 sane vs market on open dates, custody bytes match SOL custody).
 * - Custody → symbol mapping confirmed on-chain by decoding each custody
 *   account's mint (offset 40): SOL `7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz`
 *   → wSOL `So111…1112`; ETH `AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn`
 *   → wETH `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs`; BTC
 *   `5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm` → wBTC
 *   `3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh`.
 * - Liquidation formula (Jupiter docs `docs.jup.ag/user-docs/trade/perps/
 *   liquidation`, variables confirmed; explicit formula text is images on
 *   that page, shape confirmed from the Olive docs for the same program
 *   lineage): long  P_liq = price − ((collateral − closeFee − borrowFee −
 *   size/maxLev) × price) / size; short the same bracket ADDED. maxLev =
 *   500. Close fee = base 0.06% of size (linear impact excluded).
 *   Borrow fee accrues continuously and drifts liquidation toward the mark
 *   — we EXCLUDE it and label the result an estimate (same treatment as
 *   Phoenix's cross-margin estimate). The formula can yield a liquidation
 *   past the entry when collateral is thin; rankPositions filters liq ≤ 0
 *   and the board sorts by |mark − liq| / mark, so a passed liquidation
 *   still ranks closest to rekt.
 *
 * Read-only. No key, no signing, no market creation. The scan is slow
 * (~44s for SOL's 586k rows on Helius mainnet, ~60s on public RPC) and
 * Vercel freezes a serverless function after the HTTP response, so a
 * background full-board scan NEVER completes — /api/whales reported
 * jupiterStatus "scanning" for ~1 hour on 2026-12-08. The scan is
 * therefore RESUMABLE and KV-backed (fix 2026-12-08): each symbol's
 * result lives in KV (jupiter:SOL / :BTC / :ETH), each /api/whales
 * invocation advances at most ONE stale symbol — scheduled with
 * waitUntil so the response returns promptly and the scan continues
 * after it — and the board is built from whatever symbols are cached.
 * A KV lease (jupiter:lock:SOL, SET NX EX) stops two instances
 * scanning the same symbol at once. A failed symbol is cached with its
 * error and retried after a 60s cooldown, so a failing RPC is not
 * hammered every 15s poll. Without KV the same logic runs on the
 * in-memory mirror only — a request is never crashed by KV being
 * unavailable. The 5-minute stale-while-revalidate window is unchanged.
 * Deploy note: set MAINNET_RPC_URL to a keyed Helius mainnet endpoint; the
 * public RPC 429s under burst load and is too slow for the scan.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { waitUntil } from "@vercel/functions";
import {
  MAINNET_RPC_URL,
  rankPositions,
  type RealPosition,
} from "./phoenix";
import type { Side } from "./liquidation";
import { getKvStore, type KvStore } from "./kv";

export const JUP_PERPS_PROGRAM_ID = new PublicKey(
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu",
);

/** sha256("account:Position")[0..8], base58 — matches the Solnet SDK. */
export const JUP_POSITION_DISCRIMINATOR_B58 = "VZMoMoKgZQb";

export const JUP_MAX_LEV = 500;
/** Base close fee, 0.06% of position size (linear impact excluded). */
export const JUP_CLOSE_FEE_RATE = 0.0006;

export type JupiterSymbol = "SOL" | "BTC" | "ETH";

/** Custody pubkeys, verified on-chain by their mint (see header). */
export const JUP_CUSTODIES: Record<JupiterSymbol, string> = {
  SOL: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
  BTC: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm",
  ETH: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn",
};

const JUP_SYMBOLS: JupiterSymbol[] = ["SOL", "BTC", "ETH"];
/** Top positions decoded per symbol per scan. */
const JUP_TOP_PER_SYMBOL = 100;
/** Selection caps mirror Phoenix (SOL first, up to 6; others up to 4). */
const JUP_WANT_SOL = 6;
const JUP_WANT_OTHER = 4;
/** Stale-while-revalidate cache window. */
const JUP_CACHE_MS = 5 * 60 * 1000;
/** Per-symbol GPA budget inside one invocation. SOL's custody now holds
 * ~588k Position accounts; its getProgramAccounts measured ~120s
 * (2026-12-14), so the old 50s budget timed every SOL scan out before
 * it could save and the board sat on a 4-day-old snapshot. 180s fits
 * the whales route's 300s maxDuration with decode headroom. */
const JUP_SYMBOL_BUDGET_MS = 180_000;
/** Per decode batch — the top-100 decode is quick; this only bounds a hung fetch. */
const JUP_DECODE_BUDGET_MS = 30_000;
/** Failed-symbol retry cooldown — a failing RPC is not hammered every 15s poll. */
const JUP_FAIL_RETRY_MS = 60_000;
/** Lease TTL (seconds): longer than the worst symbol scan, so a crashed
 * scan stops blocking the symbol; the lease is released on completion. */
const JUP_LEASE_TTL_S = 300;
/** How long a request awaits one symbol scan before handing it to
 * waitUntil and answering with the current caches. Paginated scans run
 * ~9s, so the await normally wins and the response is fresh; the bound
 * keeps a slow scan from holding the response hostage. */
const AWAIT_SCAN_MS = 20_000;
/** Per-symbol KV keys. */
const jupCacheKey = (symbol: JupiterSymbol) => `jupiter:${symbol}`;
const jupLeaseKey = (symbol: JupiterSymbol) => `jupiter:lock:${symbol}`;
/** Top ranked positions kept per symbol — the board needs SOL 6 and
 * BTC+ETH 4 combined, so 10 per symbol is headroom. */
const JUP_STORE_PER_SYMBOL = 10;
/** Decode batch size — Helius is happier with smaller batches. */
const JUP_DECODE_BATCH = 50;

function readU64LE(data: Buffer, offset: number): number {
  return Number(data.readBigUInt64LE(offset));
}

export interface JupiterRawPosition {
  pubkey: string;
  owner: string;
  custody: string;
  side: Side;
  /** Entry price, USD. */
  price: number;
  sizeUsd: number;
  collateralUsd: number;
  openTime: number;
  updateTime: number;
}

/**
 * Decode one Jupiter Perps Position account. Returns null for a bad
 * discriminator (checked by the memcmp filter, defence in depth), a
 * truncated account, side byte 0 (None) or anything outside 1/2, or
 * non-positive size/entry.
 */
export function decodeJupiterPosition(
  pubkey: string,
  data: Buffer,
): JupiterRawPosition | null {
  if (data.length < 210) return null;
  const sideByte = data[152];
  if (sideByte !== 1 && sideByte !== 2) return null;
  const side: Side = sideByte === 1 ? "long" : "short";
  const price = readU64LE(data, 153) / 1e6;
  const sizeUsd = readU64LE(data, 161) / 1e6;
  const collateralUsd = readU64LE(data, 169) / 1e6;
  if (
    !isFinite(price) ||
    price <= 0 ||
    !isFinite(sizeUsd) ||
    sizeUsd <= 0 ||
    !isFinite(collateralUsd) ||
    collateralUsd < 0
  ) {
    return null;
  }
  return {
    pubkey,
    owner: new PublicKey(data.subarray(8, 40)).toBase58(),
    custody: new PublicKey(data.subarray(72, 104)).toBase58(),
    side,
    price,
    sizeUsd,
    collateralUsd,
    openTime: Number(data.readBigInt64LE(136)),
    updateTime: Number(data.readBigInt64LE(144)),
  };
}

/**
 * Derived liquidation price from entry, collateral and size. Borrow fees
 * are EXCLUDED (they accrue continuously and would drift the liquidation
 * toward the mark) — the result is an estimate, labelled as such on the
 * board and the Rekt Card. Close fee is the 0.06% base rate; linear impact
 * is excluded, same direction as the borrow-fee exclusion.
 */
export function jupiterLiquidationPrice(
  entry: number,
  collateralUsd: number,
  sizeUsd: number,
  side: Side,
): number {
  const closeFee = JUP_CLOSE_FEE_RATE * sizeUsd;
  const bracket = collateralUsd - closeFee - sizeUsd / JUP_MAX_LEV;
  const delta = (bracket * entry) / sizeUsd;
  return side === "long" ? entry - delta : entry + delta;
}

export interface JupiterPerSymbolStats {
  scanned: number;
  open: number;
  topSizeUsd: number;
  /** Present when this symbol's scan failed and contributed nothing. */
  error?: string;
}

export interface JupiterHuntResult {
  status: "ready" | "scanning" | "unavailable";
  whales: RealPosition[];
  scannedPositions: number;
  openPositions: number;
  skippedClosed: number;
  skippedBadDecode: number;
  perSymbol: Partial<Record<JupiterSymbol, JupiterPerSymbolStats>>;
  error?: string;
  /** Newest symbol cache time (when the freshest leg was scanned). */
  checkedAt: string;
  /**
   * Oldest symbol cache time — the board's honest age. A board is only as
   * fresh as its stalest leg; the route uses this (not `checkedAt`) for the
   * board timestamp so a 4-minute-old Jupiter leg never reads as "just now".
   */
  checkedAtOldest: string;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
    ),
  ]);
}

/**
 * Scan one symbol's custody: fetch sizeUsd for every Position account in
 * the custody (dataSlice keeps the payload to 8 bytes per row), keep the
 * largest open ones, decode those fully. Sequential per symbol.
 *
 * Paginated via Helius getProgramAccountsV2 (10k rows/page, closed rows
 * discarded per page): the monolithic getProgramAccounts response for
 * SOL's ~588k positions peaked at ~1.8GB RSS and OOM-killed the
 * serverless function before it could save (measured 2026-12-14:
 * paginated peak ~220MB, same 125s wall time, identical results).
 * Falls back to the legacy monolithic call when the RPC does not
 * support V2. Throws on failure — the caller records it.
 */
const JUP_GPA_PAGE_SIZE = 10_000;

interface GpaV2Account {
  pubkey: string;
  account: { data: [string, string] };
}

async function scanSymbol(
  conn: Connection,
  symbol: JupiterSymbol,
  timeoutMs: number,
): Promise<{
  top: Array<{ pubkey: string; sizeUsd: number }>;
  scanned: number;
  open: number;
}> {
  const deadline = Date.now() + timeoutMs;
  const open: Array<{ pubkey: string; sizeUsd: number }> = [];
  let scanned = 0;
  const keepRow = (pubkey: string, raw: Buffer) => {
    scanned++;
    if (raw.length < 8) return;
    const sizeUsd = Number(raw.readBigUInt64LE(0)) / 1e6;
    if (sizeUsd > 0) open.push({ pubkey, sizeUsd });
  };

  let paginationKey: string | null = null;
  let firstPage = true;
  for (;;) {
    if (Date.now() > deadline) {
      throw new Error(`Jupiter ${symbol} scan timed out after ${timeoutMs}ms`);
    }
    let result: { accounts?: GpaV2Account[]; paginationKey?: string | null };
    try {
      const res = await fetch(MAINNET_RPC_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getProgramAccountsV2",
          params: [
            JUP_PERPS_PROGRAM_ID.toBase58(),
            {
              encoding: "base64",
              dataSlice: { offset: 161, length: 8 },
              filters: [
                { memcmp: { offset: 0, bytes: JUP_POSITION_DISCRIMINATOR_B58 } },
                { memcmp: { offset: 72, bytes: JUP_CUSTODIES[symbol] } },
              ],
              limit: JUP_GPA_PAGE_SIZE,
              ...(paginationKey ? { paginationKey } : {}),
            },
          ],
        }),
      });
      const json = (await res.json()) as {
        result?: { accounts?: GpaV2Account[]; paginationKey?: string | null };
        error?: { code?: number; message?: string };
      };
      if (json.error) {
        // RPC without V2 support: fall back to the legacy monolithic
        // call (correct, just memory-heavy) rather than fail the scan.
        if (firstPage && (json.error.code === -32601 || /method not found/i.test(json.error.message ?? ""))) {
          const rows = await withTimeout(
            conn.getProgramAccounts(JUP_PERPS_PROGRAM_ID, {
              dataSlice: { offset: 161, length: 8 },
              filters: [
                { memcmp: { offset: 0, bytes: JUP_POSITION_DISCRIMINATOR_B58 } },
                { memcmp: { offset: 72, bytes: JUP_CUSTODIES[symbol] } },
              ],
            }),
            Math.max(deadline - Date.now(), 1),
            `Jupiter ${symbol} scan`,
          );
          for (const row of rows) keepRow(row.pubkey.toBase58(), row.account.data as Buffer);
          break;
        }
        throw new Error(`Jupiter ${symbol} scan RPC error: ${json.error.message ?? json.error.code ?? "unknown"}`);
      }
      result = json.result ?? {};
    } catch (e) {
      if (e instanceof Error && /scan RPC error|timed out/.test(e.message)) throw e;
      throw new Error(`Jupiter ${symbol} scan failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    firstPage = false;
    for (const a of result.accounts ?? []) {
      keepRow(a.pubkey, Buffer.from(a.account.data[0], "base64"));
    }
    paginationKey = result.paginationKey ?? null;
    if (!paginationKey) break;
  }
  open.sort((a, b) => b.sizeUsd - a.sizeUsd);
  return { top: open.slice(0, JUP_TOP_PER_SYMBOL), scanned, open: open.length };
}

/**
 * One symbol's scan result, as stored in KV (jupiter:SOL etc.) and in the
 * in-memory mirror. `whales` are the symbol's positions ranked by distance
 * to liquidation, capped at JUP_STORE_PER_SYMBOL — the board takes SOL 6
 * and BTC+ETH 4 combined from these, exactly as the old full-board hunt
 * did. A failure is stored the same way, with `error` set and no whales,
 * so the symbol is retried after JUP_FAIL_RETRY_MS instead of hammering
 * a failing RPC every 15s poll.
 */
export interface JupiterSymbolCache {
  symbol: JupiterSymbol;
  checkedAt: string; // ISO
  whales: RealPosition[];
  scanned: number;
  open: number;
  skippedClosed: number;
  skippedBadDecode: number;
  topSizeUsd: number;
  error?: string;
}

/** In-memory mirror of the per-symbol KV cache — the fallback when KV is
 * absent, and the read-through for the sync paths. Never the source of
 * truth on Vercel; KV is. */
const mirror = new Map<JupiterSymbol, JupiterSymbolCache>();
/** Symbols with a scan scheduled by this instance and not yet finished —
 * stops a second schedule of the same symbol where there is no KV lease
 * (local dev, single long-lived instance). */
const inflight = new Set<JupiterSymbol>();

/** Test seam: clear the in-memory mirror between tests. */
export function __resetJupiterStateForTests(): void {
  mirror.clear();
  inflight.clear();
  jupWarned = false;
}

let jupWarned = false;
/** One-line warning on the first KV fallback only — never on every call. */
function warnJupOnce(reason: string) {
  if (jupWarned) return;
  jupWarned = true;
  console.warn(`[jupiter] KV unavailable (${reason}) — using in-memory mirror only`);
}

/** Fresh = a successful scan inside the 5-minute SWR window. */
export function isJupiterSymbolFresh(c: JupiterSymbolCache | null | undefined, now: number = Date.now()): boolean {
  if (!c || c.error) return false;
  const t = Date.parse(c.checkedAt);
  return isFinite(t) && now - t < JUP_CACHE_MS;
}

/** A failed scan is retried only after the cooldown. */
export function isJupiterSymbolCoolingDown(c: JupiterSymbolCache | null | undefined, now: number = Date.now()): boolean {
  if (!c?.error) return false;
  const t = Date.parse(c.checkedAt);
  return isFinite(t) && now - t < JUP_FAIL_RETRY_MS;
}

function parseSymbolCache(value: unknown): JupiterSymbolCache | null {
  if (!value) return null;
  let obj: unknown = value;
  if (typeof value === "string") {
    try {
      obj = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof obj !== "object" || obj === null) return null;
  const o = obj as Partial<JupiterSymbolCache>;
  if (typeof o.symbol !== "string" || typeof o.checkedAt !== "string" || !Array.isArray(o.whales)) return null;
  return o as JupiterSymbolCache;
}

/**
 * Pure: merge per-symbol caches into the board's JupiterHuntResult.
 * Status: "ready" only when all three symbols are fresh; "unavailable"
 * only when the scan failed and nothing is cached (no whales at all and
 * a recorded error, with no scan in flight); "scanning" otherwise.
 * The SOL 6 / other 4 caps mirror the old full-board hunt exactly.
 */
export function buildJupiterResult(
  caches: Partial<Record<JupiterSymbol, JupiterSymbolCache>>,
  scanRunning: boolean,
  now: number = Date.now(),
): JupiterHuntResult {
  let scannedPositions = 0;
  let openPositions = 0;
  let skippedClosed = 0;
  let skippedBadDecode = 0;
  const perSymbol: Partial<Record<JupiterSymbol, JupiterPerSymbolStats>> = {};
  let checkedAt = new Date(now).toISOString();
  let newest = 0;
  let oldest = Infinity;
  const solRanked: RealPosition[] = [];
  const otherRanked: RealPosition[] = [];
  for (const symbol of JUP_SYMBOLS) {
    const c = caches[symbol];
    if (!c) continue;
    const t = Date.parse(c.checkedAt);
    if (isFinite(t) && t > newest) {
      newest = t;
      checkedAt = c.checkedAt;
    }
    if (isFinite(t) && t < oldest) oldest = t;
    if (!c.error) {
      if (symbol === "SOL") solRanked.push(...c.whales);
      else otherRanked.push(...c.whales);
    }
    scannedPositions += c.scanned;
    openPositions += c.open;
    skippedClosed += c.skippedClosed;
    skippedBadDecode += c.skippedBadDecode;
    perSymbol[symbol] = {
      scanned: c.scanned,
      open: c.open,
      topSizeUsd: c.topSizeUsd,
      ...(c.error ? { error: c.error } : {}),
    };
  }
  // Same selection as the old full-board hunt: SOL top 6, other markets
  // top 4 combined, each by distance to liquidation.
  const byDistance = (a: RealPosition, b: RealPosition) => a.distancePct - b.distancePct;
  const whales: RealPosition[] = [
    ...solRanked.sort(byDistance).slice(0, JUP_WANT_SOL),
    ...otherRanked.sort(byDistance).slice(0, JUP_WANT_OTHER),
  ];
  const freshCount = JUP_SYMBOLS.filter((s) => isJupiterSymbolFresh(caches[s], now)).length;
  const anyError = JUP_SYMBOLS.some((s) => !!caches[s]?.error);
  let status: JupiterHuntResult["status"];
  if (freshCount === JUP_SYMBOLS.length) status = "ready";
  else if (whales.length === 0 && anyError && !scanRunning) status = "unavailable";
  else status = "scanning";
  return {
    status,
    whales,
    scannedPositions,
    openPositions,
    skippedClosed,
    skippedBadDecode,
    perSymbol,
    error:
      status === "unavailable"
        ? "Jupiter scan found no usable positions (all symbol scans failed or returned nothing open)"
        : undefined,
    checkedAt,
    checkedAtOldest: isFinite(oldest) ? new Date(oldest).toISOString() : checkedAt,
  };
}

/**
 * Scan one symbol end to end: fetch sizeUsd for every Position account in
 * the custody, decode the largest open ones, rank by distance to
 * liquidation. Throws on failure — the caller records the failure.
 * Decoding and ranking are unchanged from the old full-board hunt.
 */
async function scanOneSymbol(
  conn: Connection,
  symbol: JupiterSymbol,
  mark: number,
  budgetMs: number,
): Promise<JupiterSymbolCache> {
  const checkedAt = new Date().toISOString();
  const scan = await scanSymbol(conn, symbol, budgetMs);
  const candidates: Array<{
    authority: string;
    symbol: JupiterSymbol;
    side: Side;
    entry: number;
    liquidation: number;
    positionValueUsd: number;
    riskState: null;
    riskTier: null;
    venue: "jupiter";
    mark: number;
  }> = [];
  let skippedBadDecode = 0;
  // Decode the largest open positions, in small batches. A failed batch
  // must not kill the symbol scan — record it and move on. Each batch
  // gets ONE retry after 1s: getMultipleAccountsInfo fails intermittently
  // ("fetch failed") on the egress path, and the retry usually lands.
  // A short pause between batches keeps the keyed endpoint from
  // rate-limiting the burst.
  for (let i = 0; i < scan.top.length; i += JUP_DECODE_BATCH) {
    const batch = scan.top.slice(i, i + JUP_DECODE_BATCH);
    let infos: Awaited<ReturnType<typeof conn.getMultipleAccountsInfo>> | null = null;
    for (let attempt = 0; attempt < 2 && !infos; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
      try {
        infos = await withTimeout(
          conn.getMultipleAccountsInfo(batch.map((b) => new PublicKey(b.pubkey))),
          JUP_DECODE_BUDGET_MS,
          `Jupiter ${symbol} decode batch`,
        );
      } catch {
        // A failed batch must not kill the symbol scan — counted below.
      }
    }
    if (!infos) {
      skippedBadDecode += batch.length;
      continue;
    }
    if (i + JUP_DECODE_BATCH < scan.top.length) {
      await new Promise((r) => setTimeout(r, 250));
    }
    for (let j = 0; j < batch.length; j++) {
      const info = infos[j];
      if (!info) {
        skippedBadDecode++;
        continue;
      }
      const raw = decodeJupiterPosition(batch[j].pubkey, info.data as Buffer);
      if (!raw) {
        skippedBadDecode++;
        continue;
      }
      if (raw.custody !== JUP_CUSTODIES[symbol]) {
        skippedBadDecode++;
        continue;
      }
      candidates.push({
        authority: raw.owner,
        symbol,
        side: raw.side,
        entry: raw.price,
        liquidation: jupiterLiquidationPrice(raw.price, raw.collateralUsd, raw.sizeUsd, raw.side),
        positionValueUsd: raw.sizeUsd,
        riskState: null,
        riskTier: null,
        venue: "jupiter",
        mark,
      });
    }
  }
  const ranked = rankPositions(candidates);
  return {
    symbol,
    checkedAt,
    whales: ranked.slice(0, JUP_STORE_PER_SYMBOL),
    scanned: scan.scanned,
    open: scan.open,
    skippedClosed: scan.scanned - scan.open,
    skippedBadDecode,
    topSizeUsd: scan.top[0]?.sizeUsd ?? 0,
  };
}

/** Live scan for one symbol (the default `scan` implementation). */
async function defaultScan(symbol: JupiterSymbol, mark: number): Promise<JupiterSymbolCache> {
  const conn = new Connection(MAINNET_RPC_URL, "confirmed");
  return scanOneSymbol(conn, symbol, mark, JUP_SYMBOL_BUDGET_MS);
}

/**
 * Schedule post-response work. On Vercel, waitUntil keeps the function
 * alive for the scan after the response is sent (the old floating promise
 * was frozen at that point). Off Vercel it is a no-op and the promise
 * runs detached in the long-lived process. Never throws.
 */
function defaultSchedule(task: () => Promise<void>): void {
  const p = task();
  p.catch(() => {});
  try {
    waitUntil(p);
  } catch {
    // No request context — the promise already runs detached.
  }
}

async function saveSymbolCache(store: KvStore | null, record: JupiterSymbolCache): Promise<void> {
  mirror.set(record.symbol, record);
  if (!store) return;
  try {
    const res = await store.set(jupCacheKey(record.symbol), JSON.stringify(record));
    const host = (() => { try { return new URL(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").host; } catch { return "?"; } })();
    const back = parseSymbolCache(await store.get(jupCacheKey(record.symbol)));
    console.log(`[jupiter] kv set ${record.symbol} -> ${JSON.stringify(res)} host=${host} readback=${back ? `scanned=${back.scanned}` : "null"}`);
  } catch (e) {
    console.log(`[jupiter] kv set ${record.symbol} FAILED: ${e instanceof Error ? e.message : String(e)}`);
    warnJupOnce(e instanceof Error ? e.message : String(e));
  }
}

export type JupiterScanFn = (symbol: JupiterSymbol, mark: number) => Promise<JupiterSymbolCache>;

export interface JupiterHuntOptions {
  /** KV store override (tests). Default: getKvStore(); null = KV absent. */
  store?: KvStore | null;
  /** Scan implementation override (tests). Default: live on-chain scan. */
  scan?: JupiterScanFn;
  /** Post-response scheduler override (tests). Default: waitUntil. */
  schedule?: (task: () => Promise<void>) => void;
  /** Clock override (tests). Default: Date.now(). */
  now?: number;
}

/**
 * Resumable Jupiter hunt. Loads each symbol's cached result (the newer
 * of KV and the in-memory mirror), and advances at most ONE stale
 * symbol: the first stale symbol with a live mark, guarded by a KV
 * lease so two instances never scan the same symbol at once. The scan
 * is awaited (bounded by AWAIT_SCAN_MS) so the response itself carries
 * the fresh record; a scan that outruns the bound is handed to
 * waitUntil and the next poll picks it up. The board completes over a
 * few polls instead of freezing mid-scan. Never throws; without KV it
 * runs on the mirror only.
 *
 * Why await instead of purely post-response: on 2026-12-14 the KV
 * store's reads served a snapshot frozen at Dec 10 while writes landed
 * on the primary (same-invocation readback proved the write; reads
 * from new invocations kept returning the old record in every region
 * for hours). A purely post-response scan then never became visible.
 * Awaiting one symbol per request makes freshness independent of
 * cross-invocation KV read consistency; KV remains the shared cache
 * for when its reads are healthy.
 */
export async function getJupiterHunt(
  marks: Record<string, number>,
  opts: JupiterHuntOptions = {},
): Promise<JupiterHuntResult> {
  const now = opts.now ?? Date.now();
  const store = opts.store === undefined ? getKvStore() : opts.store;
  const caches: Partial<Record<JupiterSymbol, JupiterSymbolCache>> = {};
  for (const symbol of JUP_SYMBOLS) {
    let cached: JupiterSymbolCache | null = null;
    if (store) {
      try {
        const raw = await store.get(jupCacheKey(symbol));
        cached = parseSymbolCache(raw);
        console.log(`[jupiter] kv get ${symbol} -> ${cached ? `scanned=${cached.scanned} at=${cached.checkedAt}` : `null (raw=${raw === null ? "null" : typeof raw})`}`);
      } catch (e) {
        console.log(`[jupiter] kv get ${symbol} FAILED: ${e instanceof Error ? e.message : String(e)}`);
        warnJupOnce(e instanceof Error ? e.message : String(e));
        cached = null;
      }
    }
    // Newer of KV / mirror wins: a KV read can serve a stale replica
    // snapshot (2026-12-14) while this instance's mirror holds a scan
    // it just ran — the fresher record must not lose to the stale read.
    const fromMirror = mirror.get(symbol) ?? null;
    if (cached && fromMirror) {
      const kvT = Date.parse(cached.checkedAt);
      const mirT = Date.parse(fromMirror.checkedAt);
      if (isFinite(mirT) && (!isFinite(kvT) || mirT > kvT)) cached = fromMirror;
    } else if (!cached) {
      cached = fromMirror;
    }
    if (cached) {
      caches[symbol] = cached;
      mirror.set(symbol, cached);
    }
  }
  // Advance at most ONE stale symbol: iterate SOL -> BTC -> ETH, skipping
  // fresh symbols, failures in cooldown, symbols this instance is already
  // scanning, and symbols whose KV lease another instance holds. The
  // cooldown rotates past a repeatedly-failing symbol so the other
  // symbols still complete instead of blocking behind it.
  let scanRunning = inflight.size > 0;
  for (const symbol of JUP_SYMBOLS) {
    const mark = marks[symbol];
    if (inflight.has(symbol)) {
      scanRunning = true; // this instance is already scanning it
      continue;
    }
    if (isJupiterSymbolFresh(caches[symbol], now) || isJupiterSymbolCoolingDown(caches[symbol], now)) continue;
    if (!mark || !isFinite(mark) || mark <= 0) continue;
    // Mark in-flight synchronously, before the lease await — the check +
    // add run in one synchronous block, so a concurrent call in this
    // instance sees it and picks the next symbol instead of duplicating.
    inflight.add(symbol);
    // Lease: SET NX EX — only the instance that wins scans this symbol.
    let leased = false;
    if (store) {
      try {
        leased = (await store.set(jupLeaseKey(symbol), String(now), { nx: true, ex: JUP_LEASE_TTL_S })) === "OK";
      } catch (e) {
        // KV unreachable — fall back to the in-flight set as the guard
        // and still run the scan; the mirror keeps the board working.
        warnJupOnce(e instanceof Error ? e.message : String(e));
        leased = true;
      }
    } else {
      leased = true; // No KV (local dev): the in-flight set is the guard.
    }
    if (!leased) {
      // Another instance holds the lease — try the next symbol.
      inflight.delete(symbol);
      scanRunning = true;
      continue;
    }
    // Won the lease: run this symbol's scan and await it (bounded), so
    // this response carries the fresh record even when KV reads serve a
    // stale snapshot. A scan that outruns the bound is handed to the
    // scheduler and completes after the response.
    scanRunning = true;
    const scan = opts.scan ?? defaultScan;
    const task = async (): Promise<void> => {
      console.log(`[jupiter] scan start ${symbol}`);
      try {
        const record = await scan(symbol, mark);
        caches[symbol] = record;
        await saveSymbolCache(store, record);
        console.log(`[jupiter] scan saved ${symbol} scanned=${record.scanned} open=${record.open} whales=${record.whales.length}`);
      } catch (e) {
        console.log(`[jupiter] scan failed ${symbol}: ${e instanceof Error ? e.message : String(e)}`);
        const failed: JupiterSymbolCache = {
          symbol,
          checkedAt: new Date(now).toISOString(),
          whales: [],
          scanned: 0,
          open: 0,
          skippedClosed: 0,
          skippedBadDecode: 0,
          topSizeUsd: 0,
          error: e instanceof Error ? e.message : "scan failed",
        };
        caches[symbol] = failed;
        await saveSymbolCache(store, failed);
      } finally {
        inflight.delete(symbol);
        // Best-effort lease release; the TTL covers a killed task.
        if (store) {
          try {
            await store.del(jupLeaseKey(symbol));
          } catch {
            // ignore — the lease expires on its own
          }
        }
      }
    };
    const running = task();
    const finished = await Promise.race([
      running.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => {
        const t = setTimeout(() => resolve(false), AWAIT_SCAN_MS);
        (t as { unref?: () => void }).unref?.();
      }),
    ]);
    if (!finished) {
      const schedule = opts.schedule ?? defaultSchedule;
      try {
        schedule(() => running);
      } catch {
        // Scheduler unavailable — the scan keeps running detached.
        void running.catch(() => {});
      }
    }
    break; // at most one symbol per invocation
  }
  return buildJupiterResult(caches, scanRunning, now);
}
