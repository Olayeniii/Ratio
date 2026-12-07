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
/** pm-AMM enforces duration >= 300s. */
export const MIN_DURATION_SECS = 300;
/** Demo deadline option: a market that resolves inside a demo session. */
export const DEMO_DURATION_SECS = 360;

/** Pyth push PriceUpdateV2 account for SOL/USD on Solana devnet. Verified fresh 2026-12-07. */
export const SOL_USD_PUSH_ACCOUNT = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const SOL_USD_FEED_ID =
  "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
