import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Connection, PublicKey } from "@solana/web3.js";
import { deriveNoMint, deriveYesMint } from "@pm-amm/sdk";
import {
  betSummary,
  getOutcomeBalances,
  noMintForMarket,
  rawToShares,
  yesMintForMarket,
} from "./outcome-balances";
import type { MarketMeta } from "./markets";

/**
 * On-chain outcome balances (My Bets, 2026-12-09). The derivation is
 * pinned against the @pm-amm/sdk's own deriveYesMint/deriveNoMint —
 * if the SDK ever changes its seeds, this fails instead of the UI
 * silently reading the wrong mints. Balance reads are tested against
 * a mocked connection (no network): a missing token account is 0
 * shares, an RPC failure throws so the UI can say the read failed
 * instead of showing a false 0.
 */

const MARKET_71A5 = "71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC";
const WALLET = new PublicKey("9tqurS56yczvtGRFT7ykb2SFPnD716bwBXzAAuwedwW");

// The fixtures are pinned to the 71a5 market (deadline Dec 11 20:00
// UTC) and betSummary reads Date.now() — pin the clock to Dec 9 so the
// "live" cases stay live regardless of when the suite runs.
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-09T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

function mockMeta(overrides: Partial<MarketMeta> = {}): MarketMeta {
  return {
    marketId: MARKET_71A5,
    question: "Will CPNB…rgAb get liquidated by Friday 8pm UTC?",
    walletAddress: "CPNBb99PEBinK7hejibwbR1GowNLdtawXS7Z2TcXrgAb",
    symbol: "SOL",
    side: "short",
    entry: 60.305931,
    liquidation: 60.509910055039434,
    leverage: 266.1,
    deadline: "2026-12-11T20:00:00.000Z",
    feed: "SOL/USD",
    createdAt: "2026-12-08T09:27:36.259Z",
    volumeUsdc: 10,
    trades: 2,
    resolved: null,
    ...overrides,
  };
}

/** Mock connection returning parsed token accounts by mint. */
function mockConnection(accountsByMint: Record<string, string[]>): Connection {
  return {
    getParsedTokenAccountsByOwner: vi.fn(async (_owner: PublicKey, { mint }: { mint: PublicKey }) => ({
      value: (accountsByMint[mint.toBase58()] ?? []).map((amount) => ({
        account: { data: { parsed: { info: { tokenAmount: { amount } } } } },
      })),
    })),
  } as unknown as Connection;
}

describe("mint derivation matches the pm-AMM SDK", () => {
  it("yesMintForMarket equals deriveYesMint for the live CPNB market", () => {
    const market = new PublicKey(MARKET_71A5);
    expect(yesMintForMarket(MARKET_71A5).toBase58()).toBe(deriveYesMint(new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), market).toBase58());
  });

  it("noMintForMarket equals deriveNoMint for the live CPNB market", () => {
    const market = new PublicKey(MARKET_71A5);
    expect(noMintForMarket(MARKET_71A5).toBase58()).toBe(deriveNoMint(new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), market).toBase58());
  });

  it("YES and NO mints differ", () => {
    expect(yesMintForMarket(MARKET_71A5).toBase58()).not.toBe(noMintForMarket(MARKET_71A5).toBase58());
  });
});

describe("getOutcomeBalances", () => {
  it("reads YES and NO raw balances from the wallet's token accounts", async () => {
    const yesMint = yesMintForMarket(MARKET_71A5).toBase58();
    const noMint = noMintForMarket(MARKET_71A5).toBase58();
    const conn = mockConnection({ [yesMint]: ["5000000"], [noMint]: ["9510000"] });
    const b = await getOutcomeBalances(conn, WALLET, MARKET_71A5);
    expect(b).toEqual({ yesRaw: 5_000_000, noRaw: 9_510_000 });
    expect(rawToShares(b.noRaw)).toBeCloseTo(9.51, 2);
  });

  it("a wallet with no token accounts holds 0 on both sides", async () => {
    const b = await getOutcomeBalances(mockConnection({}), WALLET, MARKET_71A5);
    expect(b).toEqual({ yesRaw: 0, noRaw: 0 });
  });

  it("an RPC failure throws — the UI must say the read failed, not show 0", async () => {
    const conn = {
      getParsedTokenAccountsByOwner: vi.fn(async () => {
        throw new Error("fetch failed");
      }),
    } as unknown as Connection;
    await expect(getOutcomeBalances(conn, WALLET, MARKET_71A5)).rejects.toThrow("fetch failed");
  });
});

describe("betSummary", () => {
  it("live market: both sides held, potential is the larger side, claim 0", () => {
    const s = betSummary(mockMeta(), { yesRaw: 5_000_000, noRaw: 9_510_000 });
    expect(s.status).toBe("live");
    expect(s.yesShares).toBeCloseTo(5, 2);
    expect(s.noShares).toBeCloseTo(9.51, 2);
    expect(s.claimUsdc).toBe(0);
    expect(s.potentialUsdc).toBeCloseTo(9.51, 2);
    expect(s.hasHoldings).toBe(true);
  });

  it("resolved REKT with YES shares: won, claim is the YES shares", () => {
    const s = betSummary(
      mockMeta({ resolved: { winner: "yes", txSignature: "x", price: 60.6, priceSource: "Pyth push SOL/USD" } }),
      { yesRaw: 5_000_000, noRaw: 0 },
    );
    expect(s.status).toBe("won");
    expect(s.winningShares).toBeCloseTo(5, 2);
    expect(s.claimUsdc).toBeCloseTo(5, 2);
  });

  it("resolved SURVIVE with only YES shares: lost, claim 0", () => {
    const s = betSummary(
      mockMeta({ resolved: { winner: "no", txSignature: "x", price: 60.98, priceSource: "Pyth push SOL/USD" } }),
      { yesRaw: 5_000_000, noRaw: 0 },
    );
    expect(s.status).toBe("lost");
    expect(s.claimUsdc).toBe(0);
    expect(s.potentialUsdc).toBe(0);
  });

  it("unresolved past deadline: ended, claim still pending the keeper", () => {
    const s = betSummary(mockMeta({ deadline: "2026-12-08T20:00:00.000Z" }), { yesRaw: 0, noRaw: 9_510_000 });
    expect(s.status).toBe("ended");
    expect(s.claimUsdc).toBe(0);
    expect(s.potentialUsdc).toBeCloseTo(9.51, 2);
  });
});
