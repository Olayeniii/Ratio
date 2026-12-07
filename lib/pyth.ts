/**
 * Settlement price for SOL/USD — on-chain Pyth push ONLY.
 *
 * Source: the PriceUpdateV2 account 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE
 * (feed id 0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d,
 * SOL/USD). Verified live 2026-12-07 14:35 UTC: publish time 13s old, price
 * $60.30 — the account is fresh on devnet.
 *
 * Do NOT confuse it with the old v1 price account
 * J83w4HKfqxwcq3BEMMkPFSppX3gqekLyLJBexebFVkix, which is stale since
 * 2024-08-30. That account is never read here.
 *
 * Hermes REST is 403 with Esta's trial key and 401 with no key — it is not
 * used and not presented as working. There is NO Jupiter fallback for
 * settlement: if the push price is stale (>60s) or unavailable, callers get
 * null and must refuse to resolve. Jupiter may be used for DISPLAY ONLY
 * (labelled as such in the whales route) — never as the settlement story.
 *
 * PriceUpdateV2 layout (134 bytes): discriminator 8, write_authority 32,
 * verification_level 1, then PriceMessage: feed_id 32, price i64, conf u64,
 * exponent i32, publish_time i64, prev_price i64, prev_conf u64,
 * ema_price i64, ema_conf u64, posted_slot u64.
 *
 * RPC FALLBACK (added 2026-12-07, live /api/price 503s): the configured
 * endpoint (HELIUS_RPC_URL) can fail to answer while the feed itself is
 * fresh — read through the same URL from the sandbox returned $59.6 at
 * 6–13s old while the deployed route 503'd. pushPrice therefore tries the
 * configured connection first and, on null/error, re-reads the SAME
 * account through the public devnet RPC with the SAME 60s freshness gate.
 * Still Pyth push only — it only changes which RPC answers. No Jupiter
 * fallback for settlement, ever.
 *
 * Root-cause note: the devnet Pyth publisher pushes irregularly
 * (measured 2026-12-07: 16–45s between publishes), so the 60s gate is
 * marginal by design — a single delayed publish can trip it, and when it
 * trips the route 503s honestly. The fallback covers RPC failure; a
 * genuinely stale publish still returns null on both RPCs.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { getConnection } from "./solana";
import { SOL_USD_FEED_ID, SOL_USD_PUSH_ACCOUNT } from "./constants";

export type PriceSource = "pyth-push-devnet";

export interface SettlementPrice {
  price: number;
  source: PriceSource;
  publishTime: number; // unix seconds
  ageSecs: number;
}

/** Max age of a push publish before the keeper refuses it. */
export const PUSH_MAX_AGE_SECS = 60;

export const SOL_USD_PUSH_PUBKEY = new PublicKey(SOL_USD_PUSH_ACCOUNT);

export interface DecodedPush {
  feedId: string;
  price: number;
  publishTime: number;
}

/** Pure decoder for a PriceUpdateV2 account's data. Unit-tested. */
export function decodePriceUpdateV2(data: Buffer): DecodedPush | null {
  if (data.length < 134) return null;
  let o = 8 + 32 + 1; // discriminator + write_authority + verification_level
  const feedId = "0x" + data.subarray(o, o + 32).toString("hex");
  o += 32;
  const raw = data.readBigInt64LE(o);
  o += 8;
  o += 8; // conf
  const expo = data.readInt32LE(o);
  o += 4;
  const publishTime = Number(data.readBigInt64LE(o));
  const price = Number(raw) * Math.pow(10, expo);
  if (!isFinite(price) || price <= 0 || publishTime <= 0) return null;
  return { feedId, price, publishTime };
}

/** Pure staleness check, unit-tested. */
export function isFreshPushPrice(publishTimeUnix: number, nowUnix = Math.floor(Date.now() / 1000)): boolean {
  return publishTimeUnix > 0 && nowUnix - publishTimeUnix <= PUSH_MAX_AGE_SECS;
}

/** Public devnet RPC — fallback when the configured endpoint cannot answer. */
export const PUBLIC_DEVNET_RPC_URL = "https://api.devnet.solana.com";

/**
 * Single read attempt of the on-chain Pyth push SOL/USD price from one
 * connection. Returns null when the account is missing, the feed id does
 * not match SOL/USD, or the publish is stale (>60s).
 */
export async function readPushPrice(connection: Connection): Promise<SettlementPrice | null> {
  try {
    const info = await connection.getAccountInfo(SOL_USD_PUSH_PUBKEY, "confirmed");
    if (!info) return null;
    const decoded = decodePriceUpdateV2(Buffer.from(info.data));
    if (!decoded || decoded.feedId.toLowerCase() !== SOL_USD_FEED_ID.toLowerCase()) return null;
    const now = Math.floor(Date.now() / 1000);
    const ageSecs = now - decoded.publishTime;
    if (!isFreshPushPrice(decoded.publishTime, now)) return null;
    return { price: decoded.price, source: "pyth-push-devnet", publishTime: decoded.publishTime, ageSecs };
  } catch {
    return null;
  }
}

/**
 * Read the on-chain Pyth push SOL/USD price. Tries the given (or
 * configured) connection first; on null/error, re-reads the SAME account
 * through the public devnet RPC with the SAME 60s freshness gate, so one
 * bad RPC never takes the price down. Still Pyth push only — no Jupiter
 * fallback for settlement. Returns null when the publish is stale or
 * unavailable on both endpoints, and callers must refuse to resolve.
 *
 * `fallbackConnection` is a test seam only: production callers leave it
 * unset and the public devnet RPC is used.
 */
export async function pushPrice(
  connection: Connection = getConnection(),
  fallbackConnection?: Connection,
): Promise<SettlementPrice | null> {
  const primary = await readPushPrice(connection);
  if (primary) return primary;
  const fallback = fallbackConnection ?? new Connection(PUBLIC_DEVNET_RPC_URL, "confirmed");
  return readPushPrice(fallback);
}

/** Settlement price: push only. Null means "refuse to resolve". */
export async function getSettlementPrice(): Promise<SettlementPrice | null> {
  return pushPrice();
}
