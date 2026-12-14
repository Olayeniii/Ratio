import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicKey } from "@solana/web3.js";
import MyBetRow from "../components/MyBetRow";
import YourPosition from "../components/YourPosition";
import ClaimButton from "../components/ClaimButton";
import { betSummary } from "./outcome-balances";
import type { MarketMeta } from "./markets";

/**
 * My Bets render states (2026-12-09). Rows and the position card are
 * pinned via renderToStaticMarkup (effects never run there): a won bet
 * shows its claim and the claim button, a live bet shows what each
 * side is worth if it wins, a lost bet says so with no button, and the
 * position card shows loading / error / empty / holdings honestly.
 * The on-chain read itself is unit-tested in outcome-balances.test.ts.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const mockWallet = vi.hoisted(() => ({
  publicKey: null as PublicKey | null,
  connected: false,
  sendTransaction: vi.fn(),
}));

vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => mockWallet,
  useConnection: () => ({ connection: {} }),
}));

function mockMeta(overrides: Partial<MarketMeta> = {}): MarketMeta {
  return {
    marketId: "71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC",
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

const NOW = new Date("2026-12-09T00:00:00.000Z").getTime();

// betSummary reads Date.now() internally while the fixtures are pinned
// to the 71a5 market (deadline Dec 11 20:00 UTC) — pin the clock to
// NOW so the "live" cases stay live regardless of when the suite runs.
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

describe("MyBetRow", () => {
  it("live bet: shows both sides held and what each is worth if it wins", () => {
    const bet = betSummary(mockMeta(), { yesRaw: 5_000_000, noRaw: 9_510_000 });
    const html = renderToStaticMarkup(<MyBetRow bet={bet} now={NOW} />);
    expect(html).toContain("5.00 REKT");
    expect(html).toContain("9.51 SURVIVE");
    expect(html).toContain("worth 5.00 mUSDC if REKT wins");
    expect(html).toContain("worth 9.51 mUSDC if SURVIVE wins");
    expect(html).toContain("LIVE");
    expect(html).not.toContain("Claim");
  });

  it("won bet: shows the claim and offers the claim button", () => {
    const bet = betSummary(
      mockMeta({ resolved: { winner: "no", txSignature: "x", price: 60.98, priceSource: "Pyth push SOL/USD" } }),
      { yesRaw: 0, noRaw: 9_510_000 },
    );
    const html = renderToStaticMarkup(<MyBetRow bet={bet} now={NOW} />);
    expect(html).toContain("WON");
    expect(html).toContain("claim 9.51 mUSDC");
    expect(html).toContain("Claim 9.51 mUSDC to your wallet");
  });

  it("lost bet: says so plainly, no claim button", () => {
    const bet = betSummary(
      mockMeta({ resolved: { winner: "no", txSignature: "x", price: 60.98, priceSource: "Pyth push SOL/USD" } }),
      { yesRaw: 5_000_000, noRaw: 0 },
    );
    const html = renderToStaticMarkup(<MyBetRow bet={bet} now={NOW} />);
    expect(html).toContain("LOST");
    expect(html).toContain("Your side lost — nothing to claim.");
    expect(html).not.toContain("Claim ");
  });

  it("ended bet: claim pending the keeper, no button yet", () => {
    const bet = betSummary(mockMeta({ deadline: "2026-12-08T20:00:00.000Z" }), { yesRaw: 0, noRaw: 9_510_000 });
    const html = renderToStaticMarkup(<MyBetRow bet={bet} now={NOW} />);
    expect(html).toContain("ENDED · CLAIM PENDING");
    expect(html).toContain("claim opens once the keeper resolves it");
  });
});

describe("YourPosition", () => {
  it("loading: says the on-chain position is being read, never a silent 0", () => {
    const html = renderToStaticMarkup(
      <YourPosition state={{ status: "loading", balances: null, error: null }} resolved={null} onRetry={() => {}} />,
    );
    expect(html).toContain("Reading your on-chain position…");
    expect(html).not.toContain("0.00 REKT");
  });

  it("error: says the read failed and offers a retry", () => {
    const html = renderToStaticMarkup(
      <YourPosition
        state={{ status: "error", balances: null, error: "fetch failed" }}
        resolved={null}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain("read your position from chain.");
    expect(html).toContain("Retry");
  });

  it("no holdings: honest empty, not a blank hole", () => {
    const html = renderToStaticMarkup(
      <YourPosition
        state={{ status: "ready", balances: { yesRaw: 0, noRaw: 0 }, error: null }}
        resolved={null}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain("You hold no REKT or SURVIVE in this market yet");
  });

  it("holdings: shows shares and what each side is worth if it wins", () => {
    const html = renderToStaticMarkup(
      <YourPosition
        state={{ status: "ready", balances: { yesRaw: 5_000_000, noRaw: 9_510_000 }, error: null }}
        resolved={null}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain("5.00 REKT");
    expect(html).toContain("9.51 SURVIVE");
    expect(html).toContain("worth 9.51 mUSDC if SURVIVE wins");
  });
});

describe("ClaimButton", () => {
  it("labels the button with the on-chain claim amount", () => {
    const html = renderToStaticMarkup(<ClaimButton marketId="71a5XxMpbWGwhD9o6jiieWi8KrLo93kVRHc6TRR45TSC" amountUsdc={9.51} />);
    expect(html).toContain("Claim 9.51 mUSDC to your wallet");
  });
});
