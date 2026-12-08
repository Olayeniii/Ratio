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
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { FAUCET_URL, PROGRAM_ID, RPC_URL, USDC_MINT } from "./constants";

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

export async function fundViaFaucet(pubkey: string): Promise<{ ok: boolean; signature?: string; error?: string; status?: number }> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: body?.error || `Faucet returned ${res.status}`, status: res.status };
  return { ok: true, signature: body.signature as string | undefined, status: res.status };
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
