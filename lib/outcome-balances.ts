/**
 * On-chain outcome-token balances — the source of truth for "my bets".
 *
 * A bet mints REKT (YES) and SURVIVE (NO) SPL tokens into the trader's
 * wallet. The app never stored per-wallet positions (recordTrade only
 * counts aggregate volume), so the only honest way to show a user their
 * bets is to read those tokens back from chain. No new storage, no
 * invented positions: a wallet holds what its token accounts say.
 *
 * Mint derivation is pure PDA math, mirroring @pm-amm/sdk exactly
 * (deriveYesMint / deriveNoMint: ["yes_mint" | "no_mint", market] under
 * the pm-AMM program). The lib pins the derivation against the SDK in
 * lib/outcome-balances.test.ts — if the SDK ever changes its seeds,
 * the test fails instead of the UI silently reading the wrong mints.
 *
 * Balance reads go through the wallet-adapter connection (the devnet
 * RPC the app already uses). A missing token account means the wallet
 * never bought that side — 0 shares. An RPC failure is NOT 0: it
 * throws, and the UI says the balances could not be loaded.
 */
import { useCallback, useEffect, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { PROGRAM_ID } from "./constants";
import { claimIfWins } from "./liquidation";
import type { MarketMeta } from "./markets";

/** Outcome-token shares, raw 6-dp units (1 share = 1,000,000 raw). */
export interface OutcomeBalances {
  yesRaw: number;
  noRaw: number;
}

export const YES_MINT_SEED = "yes_mint";
export const NO_MINT_SEED = "no_mint";

/** REKT (YES) mint for a market — PDA ["yes_mint", market] under the pm-AMM program. */
export function yesMintForMarket(marketId: string): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(YES_MINT_SEED), new PublicKey(marketId).toBuffer()],
    PROGRAM_ID,
  )[0];
}

/** SURVIVE (NO) mint for a market — PDA ["no_mint", market] under the pm-AMM program. */
export function noMintForMarket(marketId: string): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(NO_MINT_SEED), new PublicKey(marketId).toBuffer()],
    PROGRAM_ID,
  )[0];
}

/**
 * Raw outcome-token balance of one token account. A missing account is
 * 0 — the wallet never bought that side. Any other RPC failure throws
 * so the caller can say the read failed instead of showing a false 0.
 */
async function ataBalanceRaw(connection: Connection, mint: PublicKey, wallet: PublicKey): Promise<number> {
  const accounts = await connection.getParsedTokenAccountsByOwner(wallet, { mint });
  let total = 0;
  for (const { account } of accounts.value) {
    const parsed = account.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } };
    const amount = parsed?.parsed?.info?.tokenAmount?.amount;
    if (amount) total += Number(amount);
  }
  return total;
}

/** YES/NO shares (raw 6-dp units) a wallet holds in one market. Throws on RPC failure. */
export async function getOutcomeBalances(
  connection: Connection,
  wallet: PublicKey,
  marketId: string,
): Promise<OutcomeBalances> {
  const [yesRaw, noRaw] = await Promise.all([
    ataBalanceRaw(connection, yesMintForMarket(marketId), wallet),
    ataBalanceRaw(connection, noMintForMarket(marketId), wallet),
  ]);
  return { yesRaw, noRaw };
}

/** Human shares (1 share = 1 mUSDC at claim). */
export function rawToShares(raw: number): number {
  return raw / 1_000_000;
}

export function hasAnyBalance(b: OutcomeBalances): boolean {
  return b.yesRaw > 0 || b.noRaw > 0;
}

export type OutcomeBalancesState =
  | { status: "idle"; balances: null; error: null }
  | { status: "loading"; balances: null; error: null }
  | { status: "ready"; balances: OutcomeBalances; error: null }
  | { status: "error"; balances: null; error: string };

/**
 * Hook: read one market's outcome balances for a wallet. Idle with no
 * wallet; loading while the chain read runs; error when the RPC read
 * fails (never a silent 0). Refresh re-reads on demand.
 */
export function useOutcomeBalances(
  connection: Connection | null,
  wallet: PublicKey | null,
  marketId: string,
): OutcomeBalancesState & { refresh: () => void } {
  const [state, setState] = useState<OutcomeBalancesState>({ status: "idle", balances: null, error: null });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!connection || !wallet || !marketId) {
      setState({ status: "idle", balances: null, error: null });
      return;
    }
    let alive = true;
    setState({ status: "loading", balances: null, error: null });
    void getOutcomeBalances(connection, wallet, marketId)
      .then((balances) => {
        if (alive) setState({ status: "ready", balances, error: null });
      })
      .catch((e) => {
        if (alive) {
          setState({ status: "error", balances: null, error: e instanceof Error ? e.message : String(e) });
        }
      });
    return () => {
      alive = false;
    };
  }, [connection, wallet, marketId, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, refresh };
}

/* ------------------------------------------------------------------ */
/* My Bets row model — pure, unit-tested.                              */
/* ------------------------------------------------------------------ */

export type BetStatus = "live" | "ended" | "won" | "lost";

export interface BetSummary {
  marketId: string;
  question: string;
  walletAddress: string;
  symbol: string;
  side: "long" | "short";
  deadline: string;
  resolved: MarketMeta["resolved"];
  yesShares: number;
  noShares: number;
  /** Shares on the winning side once resolved — 0 while open or lost. */
  winningShares: number;
  /** mUSDC the winning shares pay at claim (1 mUSDC per winning share). */
  claimUsdc: number;
  /** mUSDC the open position is worth if its best side wins — 0 once resolved. */
  potentialUsdc: number;
  status: BetStatus;
  hasHoldings: boolean;
}

/**
 * One market + the wallet's on-chain shares in it → the My Bets row.
 * Claim math reuses claimIfWins (winning shares pay 1 mUSDC each);
 * nothing is invented — a resolved market with no winning shares is
 * "lost", an unresolved market past its deadline is "ended" (claim
 * pending the keeper), anything else open is "live".
 */
export function betSummary(meta: MarketMeta, balances: OutcomeBalances): BetSummary {
  const yesShares = rawToShares(balances.yesRaw);
  const noShares = rawToShares(balances.noRaw);
  const resolved = meta.resolved ?? null;
  const winningRaw = resolved ? (resolved.winner === "yes" ? balances.yesRaw : balances.noRaw) : 0;
  const winningShares = rawToShares(winningRaw);
  // claimIfWins on the raw winning-side balance: winning shares pay
  // 1 mUSDC each, losing shares pay 0. Raw integers, no float round-trip.
  const claimUsdc = resolved ? claimIfWins(winningRaw, resolved.winner, resolved.winner) : 0;
  const ended = new Date(meta.deadline).getTime() <= Date.now();
  const status: BetStatus = resolved ? (claimUsdc > 0 ? "won" : "lost") : ended ? "ended" : "live";
  return {
    marketId: meta.marketId,
    question: meta.question,
    walletAddress: meta.walletAddress,
    symbol: meta.symbol,
    side: meta.side,
    deadline: meta.deadline,
    resolved,
    yesShares,
    noShares,
    winningShares,
    claimUsdc,
    potentialUsdc: resolved ? 0 : Math.max(yesShares, noShares),
    status,
    hasHoldings: hasAnyBalance(balances),
  };
}

/** Associated token address for an outcome mint — exported for tests and the claim path. */
export async function outcomeAta(mint: PublicKey, wallet: PublicKey): Promise<PublicKey> {
  return getAssociatedTokenAddress(mint, wallet);
}
