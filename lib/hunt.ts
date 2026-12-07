/**
 * Per-wallet hunt — the Hunter's real lookup.
 *
 * Esta 2026-12-07 ("Why have search when it don't work"): the old
 * huntManual() never fetched the entered wallet. It built a what-if from
 * the live SOL mark + the form's side/leverage and opened a DEMO card.
 * This module looks the wallet up for real, on both live venues:
 *
 *  - Phoenix: GET /v1/trader/state/{authority} (lib/phoenix.ts
 *    traderPositions) — one call, open positions + liquidationPrice.
 *    A wallet with no account still answers 200 with no positions.
 *  - Jupiter Perps: on-chain Position accounts filtered by owner —
 *    getProgramAccounts with the discriminator memcmp (offset 0) + an
 *    owner memcmp (offset 8, the wallet's base58 address). One indexed
 *    query per wallet, NOT the full-board scan (lib/jupiter.ts scans
 *    ~897k accounts; this returns only that owner's handful). Decode +
 *    liquidation derivation are reused from lib/jupiter.ts verbatim.
 *
 * Ranking is the board's ranking: SOL first (only bettable market —
 * settlement is Pyth SOL/USD), each group closest to rekt first
 * (lib/phoenix.ts orderBoardWhales). No $1,000 minimum here — the board
 * filter keeps the leaderboard whale-only, but a judge hunting their own
 * wallet must see a real $300 position, not an honest-looking "none".
 * Any open position with a computable liquidation price qualifies.
 *
 * Each venue fails independently and says so — a Phoenix outage must not
 * hide a Jupiter position, and vice versa. A wallet with no positions on
 * either venue is an honest empty result, never a fabricated what-if.
 */
import { Connection } from "@solana/web3.js";
import { isValidSolanaAddress } from "./liquidation";
import {
  HUNT_SYMBOLS,
  MAINNET_RPC_URL,
  orderBoardWhales,
  phoenixMarkPrice,
  rankPositions,
  traderPositions,
  type RealPosition,
} from "./phoenix";
import {
  decodeJupiterPosition,
  JUP_CUSTODIES,
  JUP_PERPS_PROGRAM_ID,
  JUP_POSITION_DISCRIMINATOR_B58,
  jupiterLiquidationPrice,
  type JupiterSymbol,
} from "./jupiter";

export interface HuntWalletResult {
  wallet: string;
  /** Ranked: SOL first, each group closest to rekt first. */
  positions: RealPosition[];
  /** Live marks used for ranking, per symbol that resolved. */
  marks: Record<string, number>;
  phoenix: { positions: number; error?: string };
  jupiter: { positions: number; error?: string };
  checkedAt: string;
  /** Wall-clock ms the lookup took — the Hunter shows "Hunting…" for it. */
  tookMs: number;
}

/** Owner-filtered Jupiter scan budget — one indexed query, normally < 2s. */
const JUPITER_OWNER_TIMEOUT_MS = 30_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
    ),
  ]);
}

/** Custody pubkey → symbol (inverse of lib/jupiter.ts JUP_CUSTODIES). */
const CUSTODY_TO_SYMBOL: Record<string, JupiterSymbol> = Object.fromEntries(
  Object.entries(JUP_CUSTODIES).map(([symbol, custody]) => [custody, symbol as JupiterSymbol]),
) as Record<string, JupiterSymbol>;

/** Marks for the hunt symbols; a symbol whose mark fails is skipped. */
async function fetchMarks(): Promise<Record<string, number>> {
  const entries = await Promise.all(
    HUNT_SYMBOLS.map(async (symbol) => {
      try {
        return [symbol, await phoenixMarkPrice(symbol)] as const;
      } catch {
        return [symbol, NaN] as const;
      }
    }),
  );
  return Object.fromEntries(entries.filter(([, m]) => isFinite(m)));
}

async function phoenixPositionsForWallet(
  wallet: string,
  marks: Record<string, number>,
): Promise<{ positions: Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark: number }>; error?: string }> {
  try {
    const raw = await traderPositions(wallet);
    const positions = raw
      .filter((p) => isFinite(p.liquidation) && p.liquidation > 0)
      .filter((p) => isFinite(p.entry) && p.entry > 0)
      .filter((p) => isFinite(p.positionValueUsd) && p.positionValueUsd !== 0)
      .filter((p) => isFinite(marks[p.symbol]))
      .map((p) => ({ ...p, mark: marks[p.symbol] }));
    return { positions };
  } catch (e) {
    return { positions: [], error: e instanceof Error ? e.message : String(e) };
  }
}

async function jupiterPositionsForWallet(
  wallet: string,
  marks: Record<string, number>,
): Promise<{ positions: Array<Omit<RealPosition, "distancePct" | "leverage"> & { mark: number }>; error?: string }> {
  try {
    const conn = new Connection(MAINNET_RPC_URL, "confirmed");
    const rows = await withTimeout(
      conn.getProgramAccounts(JUP_PERPS_PROGRAM_ID, {
        filters: [
          { memcmp: { offset: 0, bytes: JUP_POSITION_DISCRIMINATOR_B58 } },
          { memcmp: { offset: 8, bytes: wallet } },
        ],
      }),
      JUPITER_OWNER_TIMEOUT_MS,
      "Jupiter owner scan",
    );
    const positions = [];
    for (const row of rows) {
      const raw = decodeJupiterPosition(row.pubkey.toBase58(), row.account.data as Buffer);
      if (!raw) continue;
      const symbol = CUSTODY_TO_SYMBOL[raw.custody];
      if (!symbol) continue;
      if (!isFinite(marks[symbol])) continue;
      positions.push({
        authority: raw.owner,
        symbol,
        side: raw.side,
        entry: raw.price,
        liquidation: jupiterLiquidationPrice(raw.price, raw.collateralUsd, raw.sizeUsd, raw.side),
        positionValueUsd: raw.sizeUsd,
        riskState: null,
        riskTier: null,
        venue: "jupiter" as const,
        mark: marks[symbol],
      });
    }
    return { positions };
  } catch (e) {
    return { positions: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Look up one wallet's real levered perp positions on Phoenix + Jupiter.
 * Throws on an invalid address. Never throws for a wallet with no
 * positions — that is an honest empty result (positions: []).
 */
export async function huntWalletPositions(wallet: string): Promise<HuntWalletResult> {
  if (!isValidSolanaAddress(wallet)) {
    throw new Error("Provide a valid Solana wallet address — 32 bytes, base58.");
  }
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const marks = await fetchMarks();
  const [phoenix, jupiter] = await Promise.all([
    phoenixPositionsForWallet(wallet, marks),
    jupiterPositionsForWallet(wallet, marks),
  ]);
  // rankPositions' $1,000 board minimum does NOT apply here (see header):
  // any open position with a computable liquidation qualifies.
  const ranked = rankPositions([...phoenix.positions, ...jupiter.positions], 0);
  return {
    wallet,
    positions: orderBoardWhales(ranked),
    marks,
    phoenix: { positions: phoenix.positions.length, error: phoenix.error },
    jupiter: { positions: jupiter.positions.length, error: jupiter.error },
    checkedAt,
    tookMs: Date.now() - started,
  };
}
