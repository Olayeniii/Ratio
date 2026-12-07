/**
 * Server-only helpers for wallet-signed transactions (API routes only —
 * never in browser code).
 *
 * The wallet flow is: the server builds the transaction — quote, ATA
 * creates, swap/claim instruction — and returns it UNSIGNED. The user's
 * wallet (Phantom/Solflare, via the adapter) is the only signer. This
 * mirrors the @pm-amm/sdk `send.*` wrappers exactly (same ATA pre-ixs,
 * same compute budget), except `sendIxs` is replaced by serializing the
 * unsigned tx for the wallet to sign. See lib/wallet-tx.ts, which
 * re-checks the unsigned tx client-side before it reaches the wallet.
 */
import { ComputeBudgetProgram, Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountInstruction, getAssociatedTokenAddress } from "@solana/spl-token";
import { CU } from "@pm-amm/sdk";

/** Mirror of the SDK's internal ensureAtaIx: a create-ATA ix if the ATA is missing, else null. */
export async function ataPreIx(
  connection: Connection,
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  allowOwnerOffCurve = false,
): Promise<TransactionInstruction | null> {
  const ata = await getAssociatedTokenAddress(mint, owner, allowOwnerOffCurve);
  const info = await connection.getAccountInfo(ata);
  return info ? null : createAssociatedTokenAccountInstruction(payer, ata, owner, mint);
}

/** Assemble an unsigned tx: compute-budget preinstruction + ixs, feePayer + fresh blockhash. */
export async function buildUnsignedTx(
  connection: Connection,
  feePayer: PublicKey,
  ixs: TransactionInstruction[],
): Promise<{ txBase64: string; blockhash: string; lastValidBlockHeight: number }> {
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }), ...ixs);
  tx.feePayer = feePayer;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  const txBase64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  return { txBase64, blockhash, lastValidBlockHeight };
}
