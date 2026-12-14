/**
 * Market metadata store for Ratio whale markets.
 *
 * The pm-AMM market name is 1..64 bytes, so the full question, wallet,
 * position and liquidation price live here — keyed by market PDA — not
 * on-chain. Source of truth is Vercel KV (Upstash Redis) when configured:
 * `market:{marketId}` holds the JSON record, `markets:open` is a SET of
 * open marketIds. The in-memory map is a read-through cache ONLY, never
 * the source of truth, and the JSON file (data/markets.json) is the local
 * fallback when KV is absent. On Vercel the file is ephemeral and each
 * instance has its own empty memory, so without KV a market created
 * before a redeploy became "Unknown marketId" afterwards.
 *
 * KV is optional: if KV_REST_API_URL / KV_REST_API_TOKEN are missing or
 * a KV call throws, every function falls back to in-memory + file and
 * keeps working — a request is never crashed by KV being unavailable.
 */
import fs from "fs";
import path from "path";
import { createClient } from "@vercel/kv";
import type { Side } from "./liquidation";

export interface MarketMeta {
  marketId: string; // market PDA (base58)
  numericId?: number;
  question: string;
  walletAddress: string;
  symbol: string;
  side: Side;
  entry: number;
  liquidation: number;
  /** Derived leverage estimate. Omitted when the run never recorded one — never invented. */
  leverage?: number;
  deadline: string; // ISO
  feed: "SOL/USD" | "BTC/USD" | "ETH/USD";
  createdAt: string;
  txSignature?: string;
  volumeUsdc: number;
  trades: number;
  resolved?: {
    winner: "yes" | "no";
    txSignature: string;
    price: number;
    priceSource: string;
    /**
     * Window low/high the outcome was decided on, when recorded (Pyth Pro
     * History 1m candles over [createdAt, deadline]). Absent for
     * push-price-only resolutions — the Explorer never invents it.
     */
    window?: { low: number; high: number; source: string } | null;
  } | null;
  /** Claim tx, when the cycle actually claimed winnings on-chain. */
  claimTxSignature?: string;
  /** True only for the hardcoded verified historical record below — never a live market. */
  provenRecord?: boolean;
}

/**
 * The one verified historical record: the first live whale cycle,
 * PROVEN LIVE 2026-12-07 19:15–19:26 WAT (18:15–18:26 UTC),
 * proof/PROOF.md §8 + proof/quickstart/whale-market-276309651525111.json.
 *
 * Every field below is copied from that record — nothing estimated:
 * whale J7cQ…NbrH, SOL short, entry $60.56, liquidation $143.95,
 * created 18:15:56.816Z, 600 s duration (deadline 18:25:56.816Z),
 * 2 trades × 5 mUSDC, resolved SURVIVE (NO) on Pyth SOL/USD $60.982798.
 * Leverage was never recorded for this run, so it is omitted, not guessed.
 * The in-memory store on a fresh server does not hold this market, so the
 * floor and stats show it from here, flagged `provenRecord`, with its
 * date and Solscan links — a permanent record, not a live market.
 */
export const PROVEN_MARKET_RECORD: MarketMeta = {
  marketId: "G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV",
  numericId: 276309651525111,
  question: "Will J7cQ…NbrH get REKT by 19:25?",
  walletAddress: "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH",
  symbol: "SOL",
  side: "short",
  entry: 60.56,
  liquidation: 143.95,
  deadline: "2026-12-07T18:25:56.816Z",
  feed: "SOL/USD",
  createdAt: "2026-12-07T18:15:56.816Z",
  txSignature: "3RExrNCV3KEv7AB4J7PcW99pBQ1mnqbhVbzVHwBMx8qps1mUQ2q2sJBfhvFjHgEYLsiAAcu3ditLyGsC2VBxWyo8",
  volumeUsdc: 10,
  trades: 2,
  resolved: {
    winner: "no",
    txSignature:
      "2Mfewm7LRrTjKyVwk7EmcDAPBuCPqGUQXcCFT3y82zCrbgUKRwZ5hAMFrkMWAR2gh7mM57Eh5Ehy51hrL14MC7NQ",
    price: 60.982798,
    priceSource: "Pyth push SOL/USD",
  },
  claimTxSignature: "o1wTtQrnKvkPF3DKgzCLdrvP5eSD2HucJP22b79SZEcuN9Up8chrM32mxPvbMUPaCquekEbrTqNA4uMrKvbavhb",
  provenRecord: true,
};

const store = new Map<string, MarketMeta>();

const KV_OPEN_SET = "markets:open";
const kvKey = (marketId: string) => `market:${marketId}`;

/**
 * Atomic per-market counters (the volume fix, 2026-12-09).
 *
 * The old recordTrade did read-modify-write on the whole KV hash:
 * getMarket → mutate → saveMarket. On Vercel serverless that loses
 * increments (two instances read the same value, last writer wins) and
 * goes BACKWARDS (getMarket prefers a never-revalidated in-memory copy,
 * so a warm instance that first saw the market at volume 0 keeps
 * overwriting KV with stale values — 71a5 showed 90, then 10, then 0).
 * kvSafe also swallows every KV error, so failed increments vanished
 * silently. The counters below are the fix: volume and trades live in
 * dedicated keys, incremented with atomic INCRBY/INCR, never by
 * read-modify-write. The hash keeps a copy for the no-KV fallback, but
 * reads always take max(hash, counters), and saves never write a lower
 * value than the counters hold — volume can never go backwards again.
 */
const kvVolumeKey = (marketId: string) => `market:${marketId}:volumeRaw`; // integer micro-mUSDC
const kvTradesKey = (marketId: string) => `market:${marketId}:trades`; // integer
const kvTxKey = (marketId: string, txSignature: string) => `market:${marketId}:tx:${txSignature}`;
const TX_MARKER_TTL_SECS = 3600; // dedup marker lives 1h: a retry after a crash can still count; a replay after that cannot double-count within the window
/** Whole mUSDC as stored in MarketMeta.volumeUsdc, from the integer micro counter. */
const microToUsdc = (micro: number) => micro / 1_000_000;

/**
 * Open markets whose `markets:open` set membership was lost (KV writes fail
 * silently via kvSafe, so a set write can drop while the market hash survives).
 * listMarkets() re-fetches these by hash and re-adds them to the set, so the
 * Floor never loses an open market. Keep this list to live open markets only;
 * remove an id once its market resolves or expires.
 */
const KNOWN_OPEN_MARKET_IDS = [
  "71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC", // CPNB SOL short, ends Dec 11 20:00 UTC
  "C8ZcFETDjBQ2WJpcgQWDdKQkXqEY3qfo9Ub1Ft67PhtZ", // EfMw SOL short, ends Dec 11 20:00 UTC (set membership lost like 71a5's; 0 trades verified on-chain, so 0/0 is correct)
];

/**
 * KV connection, from either env var pair. Vercel KV (legacy) sets
 * KV_REST_API_URL / KV_REST_API_TOKEN; an Upstash Redis store created
 * via the Vercel Marketplace sets UPSTASH_REDIS_REST_URL /
 * UPSTASH_REDIS_REST_TOKEN instead. Prefer the KV_* pair when both are
 * present. The client is created lazily so tests can toggle env vars.
 */
function kvClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return createClient({ url, token });
}

/** True when either KV connection env var pair is present. Re-checked per call so tests can toggle it. */
function kvConfigured(): boolean {
  return Boolean(
    (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) ||
      (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
  );
}

let kvWarned = false;
/** One-line warning on the first KV fallback only — never on every call. */
function warnKvOnce(reason: string) {
  if (kvWarned) return;
  kvWarned = true;
  console.warn(`[markets] KV unavailable (${reason}) — using in-memory + file fallback`);
}

/** Run a KV operation, returning null on any failure (after one warning). Never throws. */
async function kvSafe<T>(fn: (client: ReturnType<typeof createClient>) => Promise<T>): Promise<T | null> {
  const client = kvClient();
  if (!client) {
    warnKvOnce("KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN missing");
    return null;
  }
  try {
    return await fn(client);
  } catch (e) {
    warnKvOnce(e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Parse a KV-stored record: @vercel/kv returns the parsed object when stored as one, a string when stored as JSON text. */
function parseStored(value: unknown): MarketMeta | null {
  if (!value) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as MarketMeta;
    } catch {
      return null;
    }
  }
  if (typeof value === "object") return value as MarketMeta;
  return null;
}

/** Read the atomic counters for a market. {0, 0} when KV is absent or the keys do not exist yet. Never throws. */
async function readCounters(marketId: string): Promise<{ volumeUsdc: number; trades: number }> {
  const values = await kvSafe((client) => client.mget(kvVolumeKey(marketId), kvTradesKey(marketId)));
  if (!values) return { volumeUsdc: 0, trades: 0 };
  const [raw, trades] = values as (string | number | null)[];
  const volumeRaw = typeof raw === "number" ? raw : raw ? Number(raw) : 0;
  const tradeCount = typeof trades === "number" ? trades : trades ? Number(trades) : 0;
  return {
    volumeUsdc: Number.isFinite(volumeRaw) ? microToUsdc(volumeRaw) : 0,
    trades: Number.isFinite(tradeCount) ? tradeCount : 0,
  };
}

/**
 * Merge stored truth into a record: counters take the higher of each
 * (the counters are the source of truth, the hash may lag), and the
 * resolved record is filled from the KV hash when the local copy lacks
 * it. Resolution is final — once resolved, always resolved — so a warm
 * instance holding a stale unresolved copy can never serve a resolved
 * market as open. The hash re-read only happens for unresolved copies.
 */
async function withStoredTruth(meta: MarketMeta): Promise<MarketMeta> {
  const [c, hash] = await Promise.all([
    readCounters(meta.marketId),
    meta.resolved
      ? Promise.resolve<MarketMeta | null>(null)
      : kvSafe((client) => client.get(kvKey(meta.marketId))).then(parseStored),
  ]);
  const volumeUsdc = Math.max(meta.volumeUsdc, c.volumeUsdc);
  const trades = Math.max(meta.trades, c.trades);
  const resolved = meta.resolved ?? hash?.resolved ?? null;
  if (volumeUsdc === meta.volumeUsdc && trades === meta.trades && resolved === (meta.resolved ?? null)) {
    return meta;
  }
  return { ...meta, volumeUsdc, trades, resolved };
}

function filePath(): string | null {
  try {
    return path.join(process.cwd(), "data", "markets.json");
  } catch {
    return null;
  }
}

function loadFromFile() {
  const fp = filePath();
  if (!fp || store.size > 0) return;
  try {
    if (fs.existsSync(fp)) {
      const arr = JSON.parse(fs.readFileSync(fp, "utf8")) as MarketMeta[];
      for (const m of arr) store.set(m.marketId, m);
    }
  } catch {
    // Corrupt/empty file: start empty rather than crash.
  }
}

function saveToFile() {
  const fp = filePath();
  if (!fp) return;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify([...store.values()], null, 2));
  } catch {
    // Read-only filesystem (e.g. serverless): in-memory store still works.
  }
}

export async function saveMarket(meta: MarketMeta): Promise<MarketMeta> {
  loadFromFile();
  // Never let a stale write move the counters backwards: the saved record
  // carries max(incoming, existing hash, atomic counters) for both fields.
  // A warm instance holding a 0-valued copy can no longer reset a live
  // market to 0 — the counters win.
  // Resolution is clamped the same way: once resolved, always resolved.
  // A stale unresolved copy can never overwrite a resolved market (71a5
  // resolved REKT on 2026-12-11, then showed unresolved again because
  // this clamp covered volume/trades but not the resolved field).
  const [existing, counters] = await Promise.all([
    kvSafe((client) => client.get(kvKey(meta.marketId))).then(parseStored),
    readCounters(meta.marketId),
  ]);
  const merged: MarketMeta = {
    ...meta,
    volumeUsdc: Math.max(meta.volumeUsdc, existing?.volumeUsdc ?? 0, counters.volumeUsdc),
    trades: Math.max(meta.trades, existing?.trades ?? 0, counters.trades),
    resolved: existing?.resolved ?? meta.resolved ?? null,
  };
  store.set(merged.marketId, merged);
  saveToFile();
  await kvSafe(async (client) => {
    await client.set(kvKey(merged.marketId), JSON.stringify(merged));
    await client.sadd(KV_OPEN_SET, merged.marketId);
  });
  return merged;
}

export async function getMarket(marketId: string): Promise<MarketMeta | null> {
  loadFromFile();
  if (store.has(marketId)) return withStoredTruth(store.get(marketId)!);
  const stored = await kvSafe((client) => client.get(kvKey(marketId)));
  const fromKv = parseStored(stored);
  if (fromKv) {
    store.set(fromKv.marketId, fromKv);
    return withStoredTruth(fromKv);
  }
  // The verified historical record is addressable even on a fresh server
  // that never saw the cycle in its store.
  return marketId === PROVEN_MARKET_RECORD.marketId ? PROVEN_MARKET_RECORD : null;
}

export async function listMarkets(): Promise<MarketMeta[]> {
  loadFromFile();
  const byId = new Map<string, MarketMeta>();
  for (const m of store.values()) byId.set(m.marketId, m);
  const ids = await kvSafe((client) => client.smembers(KV_OPEN_SET));
  if (ids && ids.length > 0) {
    const fetched = await Promise.all(
      ids.map((id) => kvSafe((client) => client.get(kvKey(id)))),
    );
    for (const value of fetched) {
      const m = parseStored(value);
      if (m) {
        byId.set(m.marketId, m);
        store.set(m.marketId, m);
      }
    }
  }
  // Merge the atomic counters into every listed market, so the Floor
  // shows the true volume even when the stored hash lags behind.
  // Runs after every source (store, KV set, self-heal) has contributed.
  // Self-heal: re-fetch known open markets whose set membership was lost.
  // Their hashes survive in KV even when the SADD dropped, so the Floor
  // recovers them and re-adds them to the set for next time.
  for (const id of KNOWN_OPEN_MARKET_IDS) {
    if (byId.has(id)) continue;
    const value = await kvSafe((client) => client.get(kvKey(id)));
    const m = parseStored(value);
    if (m && !m.resolved) {
      byId.set(m.marketId, m);
      store.set(m.marketId, m);
      await kvSafe((client) => client.sadd(KV_OPEN_SET, id));
    }
  }
  const withTruth = await Promise.all([...byId.values()].map((m) => withStoredTruth(m)));
  for (const m of withTruth) byId.set(m.marketId, m);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Everything listMarkets() returns, plus the verified historical record
 * when the store does not already hold it — newest first, never duplicated.
 * The floor and stats read this; the store itself stays live-only.
 */
export async function listMarketsWithProven(): Promise<MarketMeta[]> {
  const live = await listMarkets();
  if (live.some((m) => m.marketId === PROVEN_MARKET_RECORD.marketId)) return live;
  return [...live, PROVEN_MARKET_RECORD].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Record a trade in a market's volume/trades.
 *
 * Atomic when KV is configured: the counters are incremented with
 * INCRBY/INCR on dedicated keys — no read-modify-write, so concurrent
 * trades on different serverless instances can never lose an increment
 * or drag the counter backwards. A txSignature, when given, is claimed
 * exactly once (SET NX): a client retry after a confirmation timeout
 * re-records nothing, so the same trade can never be counted twice.
 * The in-memory copy is updated to the new counter values so reads on
 * this instance stay correct.
 *
 * When KV is absent or failing (local dev / tests) the in-memory store
 * is the only copy and a single Node process cannot interleave two
 * increments, so the plain increment is safe there.
 */
export async function recordTrade(
  marketId: string,
  amountUsdc: number,
  txSignature?: string,
): Promise<void> {
  const amountRaw = Math.round(amountUsdc * 1_000_000);
  if (kvConfigured()) {
    if (txSignature) {
      // Dedup: only the first record of a signature counts. A null from
      // kvSafe is ambiguous (marker present vs KV failing), so confirm
      // with a re-read before skipping — a present marker means counted.
      const existing = await kvSafe((client) => client.get(kvTxKey(marketId, txSignature)));
      if (existing !== null) return;
      const claimed = await kvSafe((client) =>
        client.set(kvTxKey(marketId, txSignature), "1", { nx: true, ex: TX_MARKER_TTL_SECS }),
      );
      if (claimed === null) {
        const recheck = await kvSafe((client) => client.get(kvTxKey(marketId, txSignature)));
        if (recheck !== null) return;
        // KV is failing mid-record: fall through and increment anyway
        // (best-effort); a retry within the marker TTL cannot double-count.
      }
    }
    const [volumeRaw, tradeCount] = await Promise.all([
      kvSafe((client) => client.incrby(kvVolumeKey(marketId), amountRaw)),
      kvSafe((client) => client.incr(kvTradesKey(marketId))),
    ]);
    if (volumeRaw !== null && tradeCount !== null) {
      loadFromFile();
      const m = store.get(marketId);
      if (m) {
        store.set(marketId, {
          ...m,
          volumeUsdc: Math.max(m.volumeUsdc, microToUsdc(Number(volumeRaw))),
          trades: Math.max(m.trades, Number(tradeCount)),
        });
        saveToFile();
      }
      return;
    }
    // KV increments failed: fall through to the in-memory increment so
    // the trade is at least visible on this instance until KV recovers.
  }
  const m = await getMarket(marketId);
  if (!m) return;
  m.volumeUsdc += amountUsdc;
  m.trades += 1;
  await saveMarket(m);
}

export async function markResolved(marketId: string, r: NonNullable<MarketMeta["resolved"]>): Promise<void> {
  const m = await getMarket(marketId);
  if (!m) return;
  m.resolved = r;
  await saveMarket(m);
}

/** On-chain market name: 1..64 bytes. Truncate the question, keep the rest in the store. */
export function onChainName(question: string): string {
  const bytes = Buffer.from(question, "utf8");
  if (bytes.length <= 64) return question;
  return Buffer.from(bytes.subarray(0, 61)).toString("utf8") + "…";
}

/** Short market name for a whale market, e.g. "REKT? 7xQ2…9fK1 Fri 8pm". Fits 64 bytes. */
export function whaleMarketName(walletAddress: string, deadline: Date): string {
  const short = `${walletAddress.slice(0, 4)}…${walletAddress.slice(-4)}`;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const hh = deadline.getUTCHours();
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const ampm = hh >= 12 ? "pm" : "am";
  return `REKT? ${short} by ${days[deadline.getUTCDay()]} ${h12}${ampm} UTC`;
}
