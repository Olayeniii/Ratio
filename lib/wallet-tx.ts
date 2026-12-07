import { PublicKey, Transaction } from "@solana/web3.js";

/**
 * Client-side guard for a transaction the server prepared for a connected
 * wallet (see /api/trade/prepare and /api/claim/prepare).
 *
 * The server builds the transaction — quote, ATAs, swap/claim instruction
 * — but NEVER signs it. The only signer is the user's wallet, via the
 * wallet adapter. Before handing a prepared tx to the wallet, decode it
 * and refuse anything that does not look exactly like an unsigned tx for
 * this wallet:
 *   - feePayer must be exactly the connected wallet,
 *   - no signature may already be present,
 *   - at least one instruction must be present.
 * A tx that fails any of these is never shown to the wallet for signing.
 */
export function decodeUnsignedTx(txBase64: string, expectedFeePayer: PublicKey): Transaction {
  let tx: Transaction;
  try {
    tx = Transaction.from(Buffer.from(txBase64, "base64"));
  } catch {
    throw new Error("Prepared transaction is not valid base64");
  }
  if (!tx.feePayer?.equals(expectedFeePayer)) {
    throw new Error("Prepared transaction feePayer does not match your wallet");
  }
  if (tx.signatures.some((s) => s.signature !== null)) {
    throw new Error("Prepared transaction is already signed — refusing to sign");
  }
  if (tx.instructions.length === 0) {
    throw new Error("Prepared transaction has no instructions");
  }
  return tx;
}
