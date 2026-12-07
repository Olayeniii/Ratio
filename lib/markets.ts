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
  leverage: number;
  deadline: string; // ISO
  feed: "SOL/USD";
  createdAt: string;
  txSignature?: string;
  volumeUsdc: number;
  trades: number;
  resolved?: { winner: "yes" | "no"; txSignature: string; price: number; priceSource: string } | null;
}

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
  return store.get(marketId) ?? null;
}

export function listMarkets(): MarketMeta[] {
  loadFromFile();
  return [...store.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
