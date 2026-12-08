/**
 * Server-side pm-AMM client helpers (API routes only — never in browser code).
 *
 * The payer keypair comes from PAYER_SECRET_KEY (base58 secret key or a JSON
 * array of bytes). DEVNET ONLY. If unset, callers return 503 — never a fake
 * market.
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { FAUCET_CLAIM_USDC_RAW, PROGRAM_ID, RPC_URL, USDC_MINT } from "./constants";

export { FAUCET_CLAIM_USDC_RAW };

export function getConnection(): Connection {
  return new Connection(RPC_URL, "confirmed");
}

export function loadPayer(): Keypair | null {
  const raw = process.env.PAYER_SECRET_KEY?.trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
    }
    return Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    return null;
  }
}

/**
 * Dedicated faucet wallet (FAUCET_SECRET_KEY, same format as
 * PAYER_SECRET_KEY). DEVNET ONLY. It funds demo burners with mUSDC so
 * the server payer is never drained by burner trades. Funded 2026-12-08
 * with 500 mUSDC from the backup wallet + 100 mUSDC and 0.05 SOL from
 * the payer. If unset, burner funding returns 503 — never a fake trade.
 */
export function loadFaucetWallet(): Keypair | null {
  const raw = process.env.FAUCET_SECRET_KEY?.trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
    }
    return Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    return null;
  }
}

export function payerClient(): { client: PmAmmClient; connection: Connection; payer: Keypair } | null {
  const payer = loadPayer();
  if (!payer) return null;
  const connection = getConnection();
  const provider = new AnchorProvider(connection, new Wallet(payer), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  return { client, connection, payer };
}

/** A read-only client (no signing key needed) for fetching market state. */
export function readClient(): { client: PmAmmClient; connection: Connection } {
  const connection = getConnection();
  const provider = new AnchorProvider(connection, new Wallet(Keypair.generate()), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  return { client, connection };
}

/**
 * Demo-burner SOL floor. The pm-AMM faucet stopped dripping SOL
 * (2026-12-08 it returns sol: 0, solSkipped: "reserve") — it still
 * supplies the 1,000 mUSDC, but a burner with 0 SOL cannot pay swap
 * fees and the simulation fails with "This account may not be used to
 * pay transaction fees". Top the burner up from the server payer when
 * it is below this floor; skip when it already has enough (e.g. the
 * faucet resumes dripping SOL). The payer holds ~0.09 SOL on devnet —
 * enough for thousands of 0.005 SOL top-ups.
 */
export const BURNER_MIN_SOL_LAMPORTS = Math.round(0.002 * LAMPORTS_PER_SOL);
export const BURNER_TOPUP_LAMPORTS = Math.round(0.005 * LAMPORTS_PER_SOL);

export type BurnerTopUpResult =
  | { status: "skipped" }
  | { status: "topped-up"; signature: string }
  | { status: "error"; error: string; code?: string };

/**
 * Ensure a demo burner can pay transaction fees. Checks its SOL balance
 * first and only transfers when below BURNER_MIN_SOL_LAMPORTS. When
 * `payer` is omitted it is loaded from PAYER_SECRET_KEY (same source as
 * create-market); pass an explicit Keypair in tests. Never throws — a
 * failure is returned as { status: "error" } so the caller can map it
 * to 503 (payer missing) or 502 (transfer failed).
 */
export async function topUpBurnerSol(
  connection: Connection,
  burner: PublicKey,
  payer?: Keypair | null,
): Promise<BurnerTopUpResult> {
  const balance = await connection.getBalance(burner);
  if (balance >= BURNER_MIN_SOL_LAMPORTS) return { status: "skipped" };
  const from = payer === undefined ? loadPayer() : payer;
  if (!from) {
    return {
      status: "error",
      error: "devnet payer not configured — set PAYER_SECRET_KEY in .env.local",
      code: "PAYER_NOT_CONFIGURED",
    };
  }
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: burner, lamports: BURNER_TOPUP_LAMPORTS }),
  );
  try {
    const signature = await sendAndConfirmTransaction(connection, tx, [from], { commitment: "confirmed" });
    return { status: "topped-up", signature };
  } catch (e) {
    return { status: "error", error: e instanceof Error ? e.message : String(e) };
  }
}

export function isValidPubkey(s: string): boolean {
  try {
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
}

/**
 * Demo-burner mUSDC floor. The pm-AMM faucet hit its daily cap
 * (2026-12-08), so a fresh burner can no longer get its 1,000 mUSDC
 * from the faucet and every burner trade fails with 502. Fund the
 * burner from the dedicated faucet wallet instead (FAUCET_SECRET_KEY,
 * 600 mUSDC on devnet: 500 from the backup wallet + 100 from the
 * payer): 10 mUSDC covers a 5 mUSDC demo trade with room to spare.
 * The server payer is never touched for burner mUSDC. Creates the
 * burner's associated token account first when it does not exist yet;
 * skips when the burner already holds enough. Never throws — a failure
 * is returned as { status: "error" } so the caller can map it to 503
 * (faucet wallet missing) or 502 (transfer failed).
 */
export const BURNER_USDC_RAW = 10_000_000; // 10 mUSDC, 6 dp

export type BurnerUsdcTopUpResult =
  | { status: "skipped" }
  | { status: "topped-up"; signature: string }
  | { status: "error"; error: string; code?: string };

export async function topUpBurnerUsdc(
  connection: Connection,
  burner: PublicKey,
  faucetWallet?: Keypair | null,
): Promise<BurnerUsdcTopUpResult> {
  const from = faucetWallet === undefined ? loadFaucetWallet() : faucetWallet;
  if (!from) {
    return {
      status: "error",
      error: "devnet faucet wallet not configured — set FAUCET_SECRET_KEY in .env.local",
      code: "FAUCET_NOT_CONFIGURED",
    };
  }
  const payerAta = await getAssociatedTokenAddress(USDC_MINT, from.publicKey);
  const burnerAta = await getAssociatedTokenAddress(USDC_MINT, burner);
  const existing = await connection.getTokenAccountBalance(burnerAta).catch(() => null);
  if (existing && BigInt(existing.value.amount) >= BigInt(BURNER_USDC_RAW)) {
    return { status: "skipped" };
  }
  const instructions = [];
  const burnerAccount = await connection.getAccountInfo(burnerAta).catch(() => null);
  if (!burnerAccount) {
    instructions.push(
      createAssociatedTokenAccountInstruction(from.publicKey, burnerAta, burner, USDC_MINT),
    );
  }
  instructions.push(
    createTransferInstruction(payerAta, burnerAta, from.publicKey, BURNER_USDC_RAW),
  );
  const tx = new Transaction().add(...instructions);
  try {
    const signature = await sendAndConfirmTransaction(connection, tx, [from], { commitment: "confirmed" });
    return { status: "topped-up", signature };
  } catch (e) {
    return { status: "error", error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Connected-wallet faucet claim. The shared pm-AMM faucet is down
 * (402 DEPLOYMENT_DISABLED since 2026-12-08), so /api/faucet sends
 * from Ratio's own dedicated faucet wallet instead: 10 mUSDC + a
 * 0.01 SOL fee top-up, so a tester with a fresh wallet can bet
 * without hunting for devnet SOL first. The SOL is only sent when the
 * recipient is below the 0.01 SOL floor — a wallet that already has
 * SOL does not need it, and the faucet wallet's SOL is funded by
 * Esta. The mUSDC and SOL move in one transaction, so they succeed
 * or fail together. Never throws — a failure is returned as
 * { status: "error" } so the caller can map it to 503 (faucet wallet
 * missing) or 502 (transfer failed).
 */
export const FAUCET_CLAIM_SOL_LAMPORTS = Math.round(0.01 * LAMPORTS_PER_SOL);

export type FaucetClaimTransferResult =
  | { status: "sent"; signature: string; solTopUpLamports: number }
  | { status: "error"; error: string; code?: string };

export async function sendUsdcFromFaucet(
  connection: Connection,
  recipient: PublicKey,
  amountRaw: number = FAUCET_CLAIM_USDC_RAW,
  faucetWallet?: Keypair | null,
): Promise<FaucetClaimTransferResult> {
  const from = faucetWallet === undefined ? loadFaucetWallet() : faucetWallet;
  if (!from) {
    return {
      status: "error",
      error: "devnet faucet wallet not configured — set FAUCET_SECRET_KEY in .env.local",
      code: "FAUCET_NOT_CONFIGURED",
    };
  }
  const fromAta = await getAssociatedTokenAddress(USDC_MINT, from.publicKey);
  const toAta = await getAssociatedTokenAddress(USDC_MINT, recipient);
  const instructions = [];
  const toAccount = await connection.getAccountInfo(toAta).catch(() => null);
  if (!toAccount) {
    instructions.push(
      createAssociatedTokenAccountInstruction(from.publicKey, toAta, recipient, USDC_MINT),
    );
  }
  instructions.push(createTransferInstruction(fromAta, toAta, from.publicKey, amountRaw));
  let solTopUpLamports = 0;
  const solBalance = await connection.getBalance(recipient).catch(() => 0);
  if (solBalance < FAUCET_CLAIM_SOL_LAMPORTS) {
    instructions.push(
      SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: recipient, lamports: FAUCET_CLAIM_SOL_LAMPORTS }),
    );
    solTopUpLamports = FAUCET_CLAIM_SOL_LAMPORTS;
  }
  const tx = new Transaction().add(...instructions);
  try {
    const signature = await sendAndConfirmTransaction(connection, tx, [from], { commitment: "confirmed" });
    return { status: "sent", signature, solTopUpLamports };
  } catch (e) {
    return { status: "error", error: e instanceof Error ? e.message : String(e) };
  }
}
