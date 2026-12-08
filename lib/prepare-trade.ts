import { PublicKey } from "@solana/web3.js";
import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { claimIfWins } from "./liquidation";
import { getMarket } from "./markets";
import { minOutput, quoteSwap } from "./pm-amm-helpers";
import { getConnection, readClient } from "./solana";
import { ataPreIx, buildUnsignedTx } from "./tx-prepare";

/**
 * Shared trade-prepare core — the ONE place a bet transaction is built.
 *
 * Both the wallet flow (POST /api/trade/prepare) and the Blink flow
 * (POST /api/actions/market/[id]) call this. The server builds the swap
 * transaction — real quote from pm-amm-helpers, ATA creates, swap ix —
 * mirroring the @pm-amm/sdk `send.swap` wrapper exactly, and returns it
 * UNSIGNED for the user's wallet to sign. The server never signs and
 * never sees the user's keys. Amounts are mUSDC.
 *
 * Throws on unknown/resolved market or on-chain failure; callers map
 * the message to their HTTP status. Never sends a transaction.
 */
export interface PrepareTradeInput {
  marketId: string;
  side: "yes" | "no";
  amountUsdc: number;
  wallet: string;
}

export interface PreparedTrade {
  txBase64: string;
  blockhash: string;
  lastValidBlockHeight: number;
  side: "yes" | "no";
  sideLabel: "REKT" | "SURVIVE";
  amountUsdc: number;
  amountRaw: number;
  sharesBoughtRaw: number;
  sharesBought: number;
  claimIfSideWinsUsdc: number;
  quote: { out: number; fee: number; avgPrice: number };
  minOutput: number;
  marketId: string;
  wallet: string;
  note: string;
}

export async function prepareTradeTx({
  marketId,
  side,
  amountUsdc,
  wallet,
}: PrepareTradeInput): Promise<PreparedTrade> {
  const meta = await getMarket(marketId);
  if (!meta) {
    throw new Error("Unknown marketId — create it via /api/create-market first.");
  }
  if (meta.resolved) {
    throw new Error(`Market already resolved ${meta.resolved.winner.toUpperCase()} — no more trades.`);
  }
  const connection = getConnection();
  const { client } = readClient();
  const market = new PublicKey(marketId);
  const walletPk = new PublicKey(wallet);
  const account = await client.fetchMarket(market);
  if (!account) {
    throw new Error("Market account not found on-chain.");
  }
  const direction = side === "yes" ? "usdcToYes" : "usdcToNo";
  const amountIn = Math.round(amountUsdc * 1_000_000);
  const quote = quoteSwap(account, direction, amountIn);
  const minOut = minOutput(quote);

  // ATA pre-ixs, exactly as send.swap: user YES/NO/USDC, DAO USDC, and
  // creator USDC when the signer isn't the market creator. The signer
  // (the wallet) pays for any ATA it creates.
  const collateralMint = account.collateralMint;
  const preIxs = [];
  for (const mint of [client.yesMint(market), client.noMint(market), collateralMint]) {
    const ix = await ataPreIx(connection, walletPk, walletPk, mint);
    if (ix) preIxs.push(ix);
  }
  const daoIx = await ataPreIx(connection, walletPk, PROTOCOL_DAO, collateralMint, true);
  if (daoIx) preIxs.push(daoIx);
  if (!account.authority.equals(walletPk)) {
    const creatorIx = await ataPreIx(connection, walletPk, account.authority, collateralMint, true);
    if (creatorIx) preIxs.push(creatorIx);
  }
  const swapIx = await client.ix.swap({
    signer: walletPk,
    market,
    direction,
    amountIn,
    minOutput: minOut,
    creatorAuthority: account.authority,
    collateralMint,
  });

  const { txBase64, blockhash, lastValidBlockHeight } = await buildUnsignedTx(
    connection,
    walletPk,
    [...preIxs, swapIx],
  );
  const sharesRaw = Math.floor(quote.out);
  return {
    txBase64,
    blockhash,
    lastValidBlockHeight,
    side,
    sideLabel: side === "yes" ? "REKT" : "SURVIVE",
    amountUsdc,
    amountRaw: amountIn,
    sharesBoughtRaw: sharesRaw,
    sharesBought: sharesRaw / 1_000_000,
    claimIfSideWinsUsdc: claimIfWins(sharesRaw, side, side),
    quote: { out: quote.out, fee: quote.fee, avgPrice: quote.avgPrice },
    minOutput: minOut,
    marketId,
    wallet,
    note: "Unsigned transaction — sign it with your wallet. Nothing is recorded until the signed tx confirms on-chain; then POST /api/trade/record.",
  };
}
