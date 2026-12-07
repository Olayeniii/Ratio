/**
 * Market metadata store for Ratio whale markets.
 *
 * The pm-AMM market name is 1..64 bytes, so the full question, wallet,
 * position and liquidation price live here — keyed by market PDA — not
 * on-chain. In-memory map with a JSON file fallback (data/markets.json) so
 * a restart keeps the questions. On Vercel the file is ephemeral; the
 * in-memory map is the source of truth per instance and the API returns
 * 404 for unknown ids.
 */
import fs from "fs";
import path from "path";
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
  feed: "SOL/USD";
  createdAt: string;
  txSignature?: string;
  volumeUsdc: number;
  trades: number;
  resolved?: { winner: "yes" | "no"; txSignature: string; price: number; priceSource: string } | null;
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
    txSignature: "2Mfewm7LRrTjKyVwk7EmcDAPBuCPqGUQXcCFT3y82zCrbgUKRwZ5hAMFrkMWAR2gh7mM57Eh5Ehy51hrL14MC7NQ",
    price: 60.982798,
    priceSource: "Pyth push SOL/USD",
  },
  claimTxSignature: "o1wTtQrnKvkPF3DKgzCLdrvP5eSD2HucJP22b79SZEcuN9Up8chrM32mxPvbMUPaCquekEbrTqNA4uMrKvbavhb",
  provenRecord: true,
};

const store = new Map<string, MarketMeta>();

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

export function saveMarket(meta: MarketMeta): MarketMeta {
  loadFromFile();
  store.set(meta.marketId, meta);
  saveToFile();
  return meta;
}

export function getMarket(marketId: string): MarketMeta | null {
  loadFromFile();
  if (store.has(marketId)) return store.get(marketId)!;
  // The verified historical record is addressable even on a fresh server
  // that never saw the cycle in its store.
  return marketId === PROVEN_MARKET_RECORD.marketId ? PROVEN_MARKET_RECORD : null;
}

export function listMarkets(): MarketMeta[] {
  loadFromFile();
  return [...store.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Everything listMarkets() returns, plus the verified historical record
 * when the store does not already hold it — newest first, never duplicated.
 * The floor and stats read this; the store itself stays live-only.
 */
export function listMarketsWithProven(): MarketMeta[] {
  const live = listMarkets();
  if (live.some((m) => m.marketId === PROVEN_MARKET_RECORD.marketId)) return live;
  return [...live, PROVEN_MARKET_RECORD].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function recordTrade(marketId: string, amountUsdc: number) {
  const m = getMarket(marketId);
  if (!m) return;
  m.volumeUsdc += amountUsdc;
  m.trades += 1;
  saveMarket(m);
}

export function markResolved(marketId: string, r: NonNullable<MarketMeta["resolved"]>) {
  const m = getMarket(marketId);
  if (!m) return;
  m.resolved = r;
  saveMarket(m);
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
