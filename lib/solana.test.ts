import { afterEach, describe, expect, it } from "vitest";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemInstruction,
  SystemProgram,
  Transaction,
  type Signer,
} from "@solana/web3.js";
import {
  BURNER_MIN_SOL_LAMPORTS,
  BURNER_TOPUP_LAMPORTS,
  topUpBurnerSol,
} from "./solana";

/**
 * Demo-burner SOL top-up (faucet stopped dripping SOL 2026-12-08:
 * sol 0, solSkipped "reserve" — a faucet-funded burner has mUSDC but
 * 0 SOL, so the swap simulation fails with "This account may not be
 * used to pay transaction fees"). The helper only transfers when the
 * burner is below the floor; the route then proceeds to the swap.
 *
 * The connection is faked: sendAndConfirmTransaction only calls
 * connection.sendTransaction + connection.confirmTransaction, so the
 * fake records the transfer transaction instead of hitting devnet.
 * No network, no payer key, no faucet call in any test.
 */

const FAKE_SIG = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";

interface FakeCalls {
  sendTransaction: Array<{ tx: Transaction; signers: Signer[] }>;
}

function makeFakeConnection(balanceLamports: number, sendError?: Error) {
  const calls: FakeCalls = { sendTransaction: [] };
  const connection = {
    getBalance: async (_pubkey: PublicKey) => balanceLamports,
    sendTransaction: async (tx: Transaction, signers: Signer[]) => {
      calls.sendTransaction.push({ tx, signers });
      if (sendError) throw sendError;
      return FAKE_SIG;
    },
    confirmTransaction: async () => ({ value: { err: null } }),
  };
  return { connection: connection as unknown as Connection, calls };
}

describe("topUpBurnerSol", () => {
  const burner = Keypair.generate().publicKey;
  const payer = Keypair.generate();

  afterEach(() => {
    delete process.env.PAYER_SECRET_KEY;
  });

  it("tops up the burner with 0.005 SOL from the payer when SOL is below the floor", async () => {
    const { connection, calls } = makeFakeConnection(0);
    const result = await topUpBurnerSol(connection, burner, payer);

    expect(result).toEqual({ status: "topped-up", signature: FAKE_SIG });
    expect(calls.sendTransaction).toHaveLength(1);
    const { tx, signers } = calls.sendTransaction[0];
    expect(signers).toEqual([payer]);
    expect(tx.instructions).toHaveLength(1);
    const decoded = SystemInstruction.decodeTransfer(tx.instructions[0]);
    expect(decoded.fromPubkey.equals(payer.publicKey)).toBe(true);
    expect(decoded.toPubkey.equals(burner)).toBe(true);
    expect(decoded.lamports).toBe(BigInt(BURNER_TOPUP_LAMPORTS));
    expect(BURNER_TOPUP_LAMPORTS).toBe(Math.round(0.005 * LAMPORTS_PER_SOL));
  });

  it("tops up when the burner has some SOL but still below the floor", async () => {
    const { connection, calls } = makeFakeConnection(Math.round(0.001 * LAMPORTS_PER_SOL));
    const result = await topUpBurnerSol(connection, burner, payer);

    expect(result.status).toBe("topped-up");
    expect(calls.sendTransaction).toHaveLength(1);
  });

  it("skips the transfer when the burner already has enough SOL", async () => {
    const { connection, calls } = makeFakeConnection(Math.round(0.01 * LAMPORTS_PER_SOL));
    const result = await topUpBurnerSol(connection, burner, payer);

    expect(result).toEqual({ status: "skipped" });
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("skips at exactly the floor", async () => {
    const { connection, calls } = makeFakeConnection(BURNER_MIN_SOL_LAMPORTS);
    const result = await topUpBurnerSol(connection, burner, payer);

    expect(result).toEqual({ status: "skipped" });
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("returns PAYER_NOT_CONFIGURED when SOL is low and no payer exists", async () => {
    const { connection, calls } = makeFakeConnection(0);
    const result = await topUpBurnerSol(connection, burner, null);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("PAYER_NOT_CONFIGURED");
      expect(result.error).toContain("PAYER_SECRET_KEY");
    }
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("loads the payer from PAYER_SECRET_KEY when none is passed", async () => {
    const envPayer = Keypair.generate();
    process.env.PAYER_SECRET_KEY = JSON.stringify(Array.from(envPayer.secretKey));
    const { connection, calls } = makeFakeConnection(0);
    const result = await topUpBurnerSol(connection, burner);

    expect(result.status).toBe("topped-up");
    expect(calls.sendTransaction).toHaveLength(1);
    const decoded = SystemInstruction.decodeTransfer(calls.sendTransaction[0].tx.instructions[0]);
    expect(decoded.fromPubkey.equals(envPayer.publicKey)).toBe(true);
  });

  it("returns an error when the transfer itself fails", async () => {
    const { connection, calls } = makeFakeConnection(0, new Error("insufficient funds"));
    const result = await topUpBurnerSol(connection, burner, payer);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("insufficient funds");
      expect(result.code).toBeUndefined();
    }
    expect(calls.sendTransaction).toHaveLength(1);
  });
});
