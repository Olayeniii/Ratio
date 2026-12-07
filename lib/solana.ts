/**
 * Server-side pm-AMM client helpers (API routes only — never in browser code).
 *
 * The payer keypair comes from PAYER_SECRET_KEY (base58 secret key or a JSON
 * array of bytes). DEVNET ONLY. If unset, callers return 503 — never a fake
 * market.
 */
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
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

export async function fundViaFaucet(pubkey: string): Promise<{ ok: boolean; signature?: string; error?: string }> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: body?.error || `Faucet returned ${res.status}` };
  return { ok: true, signature: body.signature as string | undefined };
}

export function isValidPubkey(s: string): boolean {
  try {
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
}
