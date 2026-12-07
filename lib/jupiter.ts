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
 * (~44s for SOL's 586k rows on Helius mainnet, ~60s on public RPC), so it
 * runs in the background behind a 5-minute stale-while-revalidate cache and
 * NEVER blocks /api/whales — the route returns Phoenix immediately and the
 * board reports `jupiterStatus: "scanning"` until the first refresh lands.
 * Deploy note: set MAINNET_RPC_URL to a keyed Helius mainnet endpoint; the
 * public RPC 429s under burst load and is too slow for the scan.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import {
  MAINNET_RPC_URL,
  rankPositions,
  type RealPosition,
} from "./phoenix";
import type { Side } from "./liquidation";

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
/** Per-symbol scan budget; a slow symbol must not stall the refresh. */
const JUP_SCAN_TIMEOUT_MS = 180_000;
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
  checkedAt: string;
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
 * largest open ones, decode those fully. Sequential per symbol — the raw
 * row list for SOL alone is ~120MB transient, so symbols are never held
 * in memory at once.
 */
async function scanSymbol(
  conn: Connection,
  symbol: JupiterSymbol,
): Promise<{
  top: Array<{ pubkey: string; sizeUsd: number }>;
  scanned: number;
  open: number;
}> {
  const rows = await withTimeout(
    conn.getProgramAccounts(JUP_PERPS_PROGRAM_ID, {
      dataSlice: { offset: 161, length: 8 },
      filters: [
        { memcmp: { offset: 0, bytes: JUP_POSITION_DISCRIMINATOR_B58 } },
        { memcmp: { offset: 72, bytes: JUP_CUSTODIES[symbol] } },
      ],
    }),
    JUP_SCAN_TIMEOUT_MS,
    `Jupiter ${symbol} scan`,
  );
  const open: Array<{ pubkey: string; sizeUsd: number }> = [];
  for (const row of rows) {
    const raw = row.account.data as Buffer;
    if (raw.length < 8) continue;
    const sizeUsd = Number(raw.readBigUInt64LE(0)) / 1e6;
    if (sizeUsd > 0) open.push({ pubkey: row.pubkey.toBase58(), sizeUsd });
  }
  open.sort((a, b) => b.sizeUsd - a.sizeUsd);
  return { top: open.slice(0, JUP_TOP_PER_SYMBOL), scanned: rows.length, open: open.length };
}

async function runJupiterHunt(
  marks: Record<string, number>,
): Promise<JupiterHuntResult> {
  const conn = new Connection(MAINNET_RPC_URL, "confirmed");
  const checkedAt = new Date().toISOString();
  const perSymbol: Partial<Record<JupiterSymbol, JupiterPerSymbolStats>> = {};
  let scannedPositions = 0;
  let openPositions = 0;
  let skippedClosed = 0;
  let skippedBadDecode = 0;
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

  for (const symbol of JUP_SYMBOLS) {
    const mark = marks[symbol];
    if (!mark || !isFinite(mark) || mark <= 0) {
      perSymbol[symbol] = { scanned: 0, open: 0, topSizeUsd: 0, error: `no live ${symbol} mark` };
      continue;
    }
    let scan: Awaited<ReturnType<typeof scanSymbol>>;
    try {
      scan = await scanSymbol(conn, symbol);
      scannedPositions += scan.scanned;
      openPositions += scan.open;
      skippedClosed += scan.scanned - scan.open;
      perSymbol[symbol] = {
        scanned: scan.scanned,
        open: scan.open,
        topSizeUsd: scan.top[0]?.sizeUsd ?? 0,
      };
      // Decode the largest open positions, in small batches. A failed
      // batch must not kill the whole hunt — record it and move on.
      // Each batch gets ONE retry after 1s: getMultipleAccountsInfo
      // fails intermittently ("fetch failed") on the egress path, and the
      // retry usually lands. A short pause between batches keeps the
      // keyed endpoint from rate-limiting the burst.
      for (let i = 0; i < scan.top.length; i += JUP_DECODE_BATCH) {
        const batch = scan.top.slice(i, i + JUP_DECODE_BATCH);
        let infos: Awaited<ReturnType<typeof conn.getMultipleAccountsInfo>> | null = null;
        let batchError: string | null = null;
        for (let attempt = 0; attempt < 2 && !infos; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
          try {
            infos = await withTimeout(
              conn.getMultipleAccountsInfo(batch.map((b) => new PublicKey(b.pubkey))),
              JUP_SCAN_TIMEOUT_MS,
              `Jupiter ${symbol} decode batch`,
            );
          } catch (e) {
            batchError = e instanceof Error ? e.message : "unknown";
          }
        }
        if (!infos) {
          perSymbol[symbol]!.error = `decode batch failed: ${batchError ?? "unknown"}`;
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
    } catch (e) {
      perSymbol[symbol] = {
        scanned: 0,
        open: 0,
        topSizeUsd: 0,
        error: e instanceof Error ? e.message : "scan failed",
      };
      continue;
    }
  }

  const ranked = rankPositions(candidates);
  const sol = ranked.filter((r) => r.symbol === "SOL").slice(0, JUP_WANT_SOL);
  const other = ranked.filter((r) => r.symbol !== "SOL").slice(0, JUP_WANT_OTHER);
  // rankPositions spreads the candidates through, so venue / risk fields
  // survive; the slices are RealPosition[] already.
  const whales: RealPosition[] = [...sol, ...other];
  const status = whales.length > 0 || openPositions > 0 ? "ready" : "unavailable";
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
  };
}

// Stale-while-revalidate: the scan is slow (~44s/symbol on Helius), so the
// route never awaits it — first call returns "scanning" and starts the
// refresh in the background; later calls return the cached result.
let jupCache: { at: number; result: JupiterHuntResult } | null = null;
let jupRefresh: Promise<JupiterHuntResult> | null = null;

export function getJupiterHunt(
  marks: Record<string, number>,
): JupiterHuntResult {
  const now = Date.now();
  if (jupCache && now - jupCache.at < JUP_CACHE_MS) {
    // Preserve the cached result's own status — a failed scan cached as
    // "unavailable" must NOT be re-reported as "ready" with 0 positions.
    // (Bug found live 2026-12-07: a 429-failed scan showed as ready/0.)
    return { ...jupCache.result };
  }
  if (!jupRefresh) {
    jupRefresh = runJupiterHunt(marks)
      .then((r) => {
        jupCache = { at: Date.now(), result: r };
        jupRefresh = null;
        return r;
      })
      .catch((e) => {
        jupRefresh = null;
        const failed: JupiterHuntResult = {
          status: "unavailable",
          whales: [],
          scannedPositions: 0,
          openPositions: 0,
          skippedClosed: 0,
          skippedBadDecode: 0,
          perSymbol: {},
          error: e instanceof Error ? e.message : "Jupiter scan failed",
          checkedAt: new Date().toISOString(),
        };
        // Log the refresh failure server-side — the route never blocks on
        // the scan, so without this the failure is invisible.
        console.error("[jupiter] background scan failed:", failed.error);
        jupCache = { at: Date.now(), result: failed };
        return failed;
      });
  }
  if (jupCache) return { ...jupCache.result };
  return {
    status: "scanning",
    whales: [],
    scannedPositions: 0,
    openPositions: 0,
    skippedClosed: 0,
    skippedBadDecode: 0,
    perSymbol: {},
    checkedAt: new Date().toISOString(),
  };
}
