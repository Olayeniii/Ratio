import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { PROGRAM_ID } from "./constants";
import { RESOLVE_MARKET_DISCRIMINATOR, findResolveTxSignature } from "./pm-amm-helpers";

/**
 * findResolveTxSignature backs the resolve route's self-heal: when a
 * market is resolved on-chain but the stored record lost the
 * resolution, the resolve tx is recovered from the PDA's history by
 * matching the pm-AMM `resolve_market` instruction — never invented.
 */

const MARKET = new PublicKey("71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC");
const OTHER_PROGRAM = new PublicKey("11111111111111111111111111111111");
const SWAP_DISCRIMINATOR = [248, 198, 158, 145, 225, 117, 135, 200];

type FakeIx = { programIdIndex: number; data: Uint8Array };

function fakeTx(topLevel: FakeIx[], inner: FakeIx[] = []) {
  return {
    transaction: {
      message: {
        staticAccountKeys: [PROGRAM_ID, OTHER_PROGRAM],
        compiledInstructions: topLevel,
      },
    },
    // Inner-instruction data is base58-encoded in the real RPC shape.
    meta: {
      innerInstructions: inner.length
        ? [
            {
              instructions: inner.map((ix) => ({
                programIdIndex: ix.programIdIndex,
                data: bs58.encode(ix.data),
              })),
            },
          ]
        : [],
    },
  };
}

function fakeConnection(
  sigs: { signature: string; err: unknown }[],
  txs: Record<string, unknown>,
) {
  return {
    getSignaturesForAddress: async () => sigs,
    getTransaction: async (sig: string) => txs[sig] ?? null,
  } as never;
}

const resolveIx = (programIdIndex = 0): FakeIx => ({
  programIdIndex,
  data: new Uint8Array([...RESOLVE_MARKET_DISCRIMINATOR, 1, 0, 0]),
});
const swapIx = (): FakeIx => ({
  programIdIndex: 0,
  data: new Uint8Array([...SWAP_DISCRIMINATOR, 0, 0]),
});

describe("findResolveTxSignature", () => {
  it("finds the tx carrying a top-level resolve_market instruction", async () => {
    const conn = fakeConnection(
      [
        { signature: "sig-claim", err: null },
        { signature: "sig-resolve", err: null },
        { signature: "sig-swap", err: null },
      ],
      {
        "sig-claim": fakeTx([swapIx()]),
        "sig-resolve": fakeTx([resolveIx()]),
        "sig-swap": fakeTx([swapIx()]),
      },
    );
    expect(await findResolveTxSignature(conn, MARKET)).toBe("sig-resolve");
  });

  it("skips failed transactions and wrong-program matches", async () => {
    const conn = fakeConnection(
      [
        { signature: "sig-failed-resolve", err: { InstructionError: [0, "Custom"] } },
        { signature: "sig-wrong-program", err: null },
        { signature: "sig-resolve", err: null },
      ],
      {
        "sig-failed-resolve": fakeTx([resolveIx()]),
        // Right discriminator bytes, wrong program (index 1 = OTHER_PROGRAM).
        "sig-wrong-program": fakeTx([resolveIx(1)]),
        "sig-resolve": fakeTx([resolveIx()]),
      },
    );
    expect(await findResolveTxSignature(conn, MARKET)).toBe("sig-resolve");
  });

  it("finds a resolve_market instruction in inner instructions", async () => {
    const conn = fakeConnection(
      [{ signature: "sig-inner", err: null }],
      { "sig-inner": fakeTx([swapIx()], [resolveIx()]) },
    );
    expect(await findResolveTxSignature(conn, MARKET)).toBe("sig-inner");
  });

  it("returns null when no resolve instruction exists in the window", async () => {
    const conn = fakeConnection(
      [
        { signature: "sig-a", err: null },
        { signature: "sig-b", err: null },
      ],
      { "sig-a": fakeTx([swapIx()]), "sig-b": fakeTx([]) },
    );
    expect(await findResolveTxSignature(conn, MARKET)).toBeNull();
  });
});
