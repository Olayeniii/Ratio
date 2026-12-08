import { PublicKey } from "@solana/web3.js";

export const PROGRAM_ID = new PublicKey(
  process.env.PREDICT_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"); // devnet mUSDC, 6 dp
export const RPC_URL = process.env.HELIUS_RPC_URL || "https://api.devnet.solana.com";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const EXPLORER_TX = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const EXPLORER_ACCOUNT = (addr: string) => `https://solscan.io/account/${addr}?cluster=devnet`;

/** Default market seed: 50 mUSDC of liquidity at 50/50 (per the pm-AMM quickstart). */
export const DEFAULT_DEPOSIT_USDC = 50;
export const DEFAULT_INITIAL_PRICE_BPS = 5000;
/** Demo trade size: 5 mUSDC. Trades are mUSDC-denominated, never SOL. */
export const DEMO_TRADE_USDC = 5;
/**
 * Connected-wallet faucet claim: 10 mUSDC, raw (6 dp). One claim per
 * wallet per 24 h, 100 mUSDC/day total (see lib/faucet-claims.ts).
 */
export const FAUCET_CLAIM_USDC_RAW = 10_000_000;
/**
 * The labelled demo whale used as the example address wherever a wallet is
 * needed but no real wallet is available (the what-if simulator's stand-in
 * subject). It is a valid 32-byte base58 address (Whale 01 in the demo
 * board, lib/whales.ts) — it holds no live positions, so hunting it returns
 * the honest empty, never a fabricated position.
 */
export const DEMO_EXAMPLE_WALLET = "ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH";
/** pm-AMM enforces duration >= 300s. */
export const MIN_DURATION_SECS = 300;
/** Demo deadline option: a market that resolves inside a demo session. */
export const DEMO_DURATION_SECS = 360;

/** Pyth push PriceUpdateV2 account for SOL/USD on Solana devnet. Verified fresh 2026-12-07. */
export const SOL_USD_PUSH_ACCOUNT = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const SOL_USD_FEED_ID =
  "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

/**
 * Bettable symbols. A market settles on its own symbol's Pyth feed —
 * SOL markets on SOL/USD, BTC on BTC/USD, ETH on ETH/USD. Nothing else
 * is bettable.
 */
export type BettableSymbol = "SOL" | "BTC" | "ETH";
export const BETTABLE_SYMBOLS: readonly BettableSymbol[] = ["SOL", "BTC", "ETH"];
export function isBettableSymbol(s: string): s is BettableSymbol {
  return (BETTABLE_SYMBOLS as readonly string[]).includes(s);
}

export interface SymbolFeed {
  /** 32-byte Pyth feed id (same on every chain). */
  feedId: string;
  /** On-chain Pyth push PriceUpdateV2 account (devnet, shard 0). */
  pushAccount: string;
  /** Pyth Pro History symbol, e.g. "Crypto.SOL/USD". */
  proSymbol: string;
  /** Display label, e.g. "SOL/USD". */
  label: "SOL/USD" | "BTC/USD" | "ETH/USD";
}

/**
 * Per-symbol Pyth feeds. Feed ids from Pyth's own docs
 * (docs.pyth.network/llms-price-feeds-core.txt, "Popular Feed IDs").
 * Push accounts are the shard-0 PDAs for each feed id against the Pyth
 * Push Oracle program pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT
 * (seeds [0, 0] + feed id) — verified live on devnet 2026-12-08:
 * the SOL derivation reproduces the known 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE
 * exactly, and the BTC/ETH accounts decode to the right feed ids with
 * 0s-old publishes (BTC $47,581.89, ETH $1,441.90 at check time).
 */
export const SYMBOL_FEEDS: Record<BettableSymbol, SymbolFeed> = {
  SOL: {
    feedId: SOL_USD_FEED_ID,
    pushAccount: SOL_USD_PUSH_ACCOUNT,
    proSymbol: "Crypto.SOL/USD",
    label: "SOL/USD",
  },
  BTC: {
    feedId: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    pushAccount: "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo",
    proSymbol: "Crypto.BTC/USD",
    label: "BTC/USD",
  },
  ETH: {
    feedId: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    pushAccount: "42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC",
    proSymbol: "Crypto.ETH/USD",
    label: "ETH/USD",
  },
};

/** Pyth Pro History symbol for a market symbol ("SOL" -> "Crypto.SOL/USD"). Unknown symbols fall back to SOL. */
export function proSymbolFor(symbol: string): string {
  return SYMBOL_FEEDS[isBettableSymbol(symbol) ? symbol : "SOL"].proSymbol;
}

/** Display label for a market symbol ("BTC" -> "BTC/USD"). Unknown symbols fall back to SOL/USD. */
export function feedLabelFor(symbol: string): "SOL/USD" | "BTC/USD" | "ETH/USD" {
  return SYMBOL_FEEDS[isBettableSymbol(symbol) ? symbol : "SOL"].label;
}
