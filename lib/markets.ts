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
 * Open markets whose `markets:open` set membership was lost (KV writes fail
 * silently via kvSafe, so a set write can drop while the market hash survives).
 * listMarkets() re-fetches these by hash and re-adds them to the set, so the
 * Floor never loses an open market. Keep this list to live open markets only;
 * remove an id once its market resolves or expires.
 */
const KNOWN_OPEN_MARKET_IDS = [
  "71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC", // CPNB SOL short, ends Dec 11 20:00 UTC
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
  store.set(meta.marketId, meta);
  saveToFile();
  await kvSafe(async (client) => {
    await client.set(kvKey(meta.marketId), JSON.stringify(meta));
    await client.sadd(KV_OPEN_SET, meta.marketId);
  });
  return meta;
}

export async function getMarket(marketId: string): Promise<MarketMeta | null> {
  loadFromFile();
  if (store.has(marketId)) return store.get(marketId)!;
  const stored = await kvSafe((client) => client.get(kvKey(marketId)));
  const fromKv = parseStored(stored);
  if (fromKv) {
    store.set(fromKv.marketId, fromKv);
    return fromKv;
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

export async function recordTrade(marketId: string, amountUsdc: number): Promise<void> {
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
