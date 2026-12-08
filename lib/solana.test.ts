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
  ASSOCIATED_TOKEN_PROGRAM_ID,
  decodeTransferInstruction,
  getAssociatedTokenAddress,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  BURNER_MIN_SOL_LAMPORTS,
  BURNER_TOPUP_LAMPORTS,
  BURNER_USDC_RAW,
  FAUCET_CLAIM_SOL_LAMPORTS,
  FAUCET_CLAIM_USDC_RAW,
  sendUsdcFromFaucet,
  topUpBurnerSol,
  topUpBurnerUsdc,
} from "./solana";
import { USDC_MINT } from "./constants";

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

function makeFakeConnection(
  balanceLamports: number,
  sendError?: Error,
  token?: { burnerUsdcRaw?: bigint | null; burnerAtaExists?: boolean },
) {
  const calls: FakeCalls = { sendTransaction: [] };
  const connection = {
    getBalance: async (_pubkey: PublicKey) => balanceLamports,
    getTokenAccountBalance: async (_pubkey: PublicKey) => {
      if (token?.burnerUsdcRaw === null || token?.burnerUsdcRaw === undefined) {
        throw new Error("TokenAccountNotFoundError");
      }
      return { value: { amount: token.burnerUsdcRaw.toString(), decimals: 6, uiAmount: Number(token.burnerUsdcRaw) / 1e6 } };
    },
    getAccountInfo: async (_pubkey: PublicKey) => (token?.burnerAtaExists ? {} : null),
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

/**
 * Demo-burner mUSDC top-up (pm-AMM faucet hit its daily cap 2026-12-08,
 * so the trade route can no longer fund a fresh burner from the faucet
 * and every burner trade failed with 502). The helper funds the burner
 * from our own dedicated faucet wallet instead (FAUCET_SECRET_KEY) —
 * no pm-AMM faucet call anywhere in this path, so a capped faucet
 * cannot block the trade. The server payer is never touched for
 * burner mUSDC.
 *
 * The fake connection has no faucet: if the helper called one, the test
 * would fail. The transfer is a real SPL transfer instruction from the
 * faucet wallet's mUSDC ATA to the burner's ATA.
 */
describe("topUpBurnerUsdc", () => {
  const burner = Keypair.generate().publicKey;
  const faucetWallet = Keypair.generate();

  afterEach(() => {
    delete process.env.FAUCET_SECRET_KEY;
  });

  it("transfers 10 mUSDC from the faucet wallet and creates the burner ATA first", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await topUpBurnerUsdc(connection, burner, faucetWallet);

    expect(result).toEqual({ status: "topped-up", signature: FAKE_SIG });
    expect(BURNER_USDC_RAW).toBe(10_000_000);
    expect(calls.sendTransaction).toHaveLength(1);
    const { tx, signers } = calls.sendTransaction[0];
    expect(signers).toEqual([faucetWallet]);
    expect(tx.instructions).toHaveLength(2);
    // Instruction 0: create the burner's associated token account.
    const createAta = tx.instructions[0];
    expect(createAta.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)).toBe(true);
    expect(createAta.keys[0].pubkey.equals(faucetWallet.publicKey)).toBe(true);
    const burnerAta = await getAssociatedTokenAddress(USDC_MINT, burner);
    expect(createAta.keys[1].pubkey.equals(burnerAta)).toBe(true);
    expect(createAta.keys[2].pubkey.equals(burner)).toBe(true);
    expect(createAta.keys[3].pubkey.equals(USDC_MINT)).toBe(true);
    // Instruction 1: SPL transfer of 10 mUSDC from the faucet wallet's ATA.
    const transfer = decodeTransferInstruction(tx.instructions[1]);
    expect(transfer.programId.equals(TOKEN_PROGRAM_ID)).toBe(true);
    const faucetAta = await getAssociatedTokenAddress(USDC_MINT, faucetWallet.publicKey);
    expect(transfer.keys.source.pubkey.equals(faucetAta)).toBe(true);
    expect(transfer.keys.destination.pubkey.equals(burnerAta)).toBe(true);
    expect(transfer.keys.owner.pubkey.equals(faucetWallet.publicKey)).toBe(true);
    expect(transfer.data.amount).toBe(BigInt(BURNER_USDC_RAW));
  });

  it("skips the ATA creation when the burner ATA already exists", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: true,
    });
    const result = await topUpBurnerUsdc(connection, burner, faucetWallet);

    expect(result.status).toBe("topped-up");
    expect(calls.sendTransaction).toHaveLength(1);
    expect(calls.sendTransaction[0].tx.instructions).toHaveLength(1);
    const transfer = decodeTransferInstruction(calls.sendTransaction[0].tx.instructions[0]);
    expect(transfer.data.amount).toBe(BigInt(BURNER_USDC_RAW));
  });

  it("skips the transfer when the burner already holds 10 mUSDC", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: BigInt(BURNER_USDC_RAW),
      burnerAtaExists: true,
    });
    const result = await topUpBurnerUsdc(connection, burner, faucetWallet);

    expect(result).toEqual({ status: "skipped" });
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("skips when the burner holds more than 10 mUSDC", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: BigInt(1_000_000_000),
      burnerAtaExists: true,
    });
    const result = await topUpBurnerUsdc(connection, burner, faucetWallet);

    expect(result).toEqual({ status: "skipped" });
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("returns FAUCET_NOT_CONFIGURED when no faucet wallet exists", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await topUpBurnerUsdc(connection, burner, null);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("FAUCET_NOT_CONFIGURED");
      expect(result.error).toContain("FAUCET_SECRET_KEY");
    }
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("loads the faucet wallet from FAUCET_SECRET_KEY when none is passed", async () => {
    const envFaucet = Keypair.generate();
    process.env.FAUCET_SECRET_KEY = JSON.stringify(Array.from(envFaucet.secretKey));
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await topUpBurnerUsdc(connection, burner);

    expect(result.status).toBe("topped-up");
    expect(calls.sendTransaction).toHaveLength(1);
    const transfer = decodeTransferInstruction(calls.sendTransaction[0].tx.instructions[1]);
    expect(transfer.keys.owner.pubkey.equals(envFaucet.publicKey)).toBe(true);
  });

  it("returns an error when the transfer itself fails", async () => {
    const { connection, calls } = makeFakeConnection(0, new Error("insufficient funds"), {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await topUpBurnerUsdc(connection, burner, faucetWallet);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("insufficient funds");
      expect(result.code).toBeUndefined();
    }
    expect(calls.sendTransaction).toHaveLength(1);
  });
});

/**
 * Connected-wallet faucet claim (2026-12-09): the shared pm-AMM faucet
 * is down (402 DEPLOYMENT_DISABLED), so /api/faucet sends from Ratio's
 * own faucet wallet instead — 10 mUSDC + a 0.01 SOL fee top-up, so a
 * tester with a fresh wallet can bet without hunting for devnet SOL
 * first. The SOL is only sent when the recipient is below the 0.01 SOL
 * floor. Same fake-connection pattern as topUpBurnerUsdc: no network,
 * no faucet call in any test.
 */
describe("sendUsdcFromFaucet", () => {
  const recipient = Keypair.generate().publicKey;
  const faucetWallet = Keypair.generate();

  afterEach(() => {
    delete process.env.FAUCET_SECRET_KEY;
  });

  it("sends 10 mUSDC + 0.01 SOL and creates the recipient ATA first", async () => {
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await sendUsdcFromFaucet(connection, recipient, FAUCET_CLAIM_USDC_RAW, faucetWallet);

    expect(result).toEqual({ status: "sent", signature: FAKE_SIG, solTopUpLamports: FAUCET_CLAIM_SOL_LAMPORTS });
    expect(FAUCET_CLAIM_USDC_RAW).toBe(10_000_000);
    expect(FAUCET_CLAIM_SOL_LAMPORTS).toBe(Math.round(0.01 * LAMPORTS_PER_SOL));
    expect(calls.sendTransaction).toHaveLength(1);
    const { tx, signers } = calls.sendTransaction[0];
    expect(signers).toEqual([faucetWallet]);
    expect(tx.instructions).toHaveLength(3);
    // Instruction 0: create the recipient's associated token account.
    const createAta = tx.instructions[0];
    expect(createAta.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)).toBe(true);
    // Instruction 1: SPL transfer of 10 mUSDC from the faucet wallet's ATA.
    const transfer = decodeTransferInstruction(tx.instructions[1]);
    expect(transfer.programId.equals(TOKEN_PROGRAM_ID)).toBe(true);
    const faucetAta = await getAssociatedTokenAddress(USDC_MINT, faucetWallet.publicKey);
    const recipientAta = await getAssociatedTokenAddress(USDC_MINT, recipient);
    expect(transfer.keys.source.pubkey.equals(faucetAta)).toBe(true);
    expect(transfer.keys.destination.pubkey.equals(recipientAta)).toBe(true);
    expect(transfer.data.amount).toBe(BigInt(FAUCET_CLAIM_USDC_RAW));
    // Instruction 2: 0.01 SOL fee top-up from the faucet wallet.
    const solTransfer = SystemInstruction.decodeTransfer(tx.instructions[2]);
    expect(solTransfer.fromPubkey.equals(faucetWallet.publicKey)).toBe(true);
    expect(solTransfer.toPubkey.equals(recipient)).toBe(true);
    expect(solTransfer.lamports).toBe(BigInt(FAUCET_CLAIM_SOL_LAMPORTS));
  });

  it("skips the SOL top-up when the recipient already has 0.01 SOL", async () => {
    const { connection, calls } = makeFakeConnection(Math.round(0.05 * LAMPORTS_PER_SOL), undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: true,
    });
    const result = await sendUsdcFromFaucet(connection, recipient, FAUCET_CLAIM_USDC_RAW, faucetWallet);

    expect(result).toEqual({ status: "sent", signature: FAKE_SIG, solTopUpLamports: 0 });
    expect(calls.sendTransaction).toHaveLength(1);
    expect(calls.sendTransaction[0].tx.instructions).toHaveLength(1);
    const transfer = decodeTransferInstruction(calls.sendTransaction[0].tx.instructions[0]);
    expect(transfer.data.amount).toBe(BigInt(FAUCET_CLAIM_USDC_RAW));
  });

  it("returns FAUCET_NOT_CONFIGURED when no faucet wallet exists", async () => {
    const { connection, calls } = makeFakeConnection(0);
    const result = await sendUsdcFromFaucet(connection, recipient, FAUCET_CLAIM_USDC_RAW, null);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.code).toBe("FAUCET_NOT_CONFIGURED");
      expect(result.error).toContain("FAUCET_SECRET_KEY");
    }
    expect(calls.sendTransaction).toHaveLength(0);
  });

  it("loads the faucet wallet from FAUCET_SECRET_KEY when none is passed", async () => {
    const envFaucet = Keypair.generate();
    process.env.FAUCET_SECRET_KEY = JSON.stringify(Array.from(envFaucet.secretKey));
    const { connection, calls } = makeFakeConnection(0, undefined, {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await sendUsdcFromFaucet(connection, recipient);

    expect(result.status).toBe("sent");
    expect(calls.sendTransaction).toHaveLength(1);
    const transfer = decodeTransferInstruction(calls.sendTransaction[0].tx.instructions[1]);
    expect(transfer.keys.owner.pubkey.equals(envFaucet.publicKey)).toBe(true);
  });

  it("returns an error when the transfer itself fails", async () => {
    const { connection, calls } = makeFakeConnection(0, new Error("insufficient funds"), {
      burnerUsdcRaw: null,
      burnerAtaExists: false,
    });
    const result = await sendUsdcFromFaucet(connection, recipient, FAUCET_CLAIM_USDC_RAW, faucetWallet);

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("insufficient funds");
      expect(result.code).toBeUndefined();
    }
    expect(calls.sendTransaction).toHaveLength(1);
  });
});
