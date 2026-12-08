import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PROVEN_MARKET_RECORD, type MarketMeta } from "./markets";
import {
  evidenceSource,
  explorerTxUrl,
  formatUsd,
  outcomeOf,
  resolvedMarkets,
  shortMarketId,
  shortSignature,
  shortWallet,
  windowEvidence,
} from "./resolutions";
import ResolutionsPage from "../app/tools/resolutions/page";
import ResolutionList from "../components/ResolutionList";

/**
 * Resolution Explorer (/tools/resolutions): the page lists every resolved
 * market with the evidence behind its outcome — and never invents window
 * data. A market resolved on a push price alone reports "not recorded"
 * instead of a made-up range (the proven 2026-12-07 record is exactly
 * such a market: SURVIVE on Pyth push SOL/USD $60.982798, no window).
 */

const PROVEN_SIG =
  "2Mfewm7LRrTjKyVwk7EmcDAPBuCPqGUQXcCFT3y82zCrbgUKRwZ5hAMFrkMWAR2gh7mM57Eh5Ehy51hrL14MC7NQ";

function makeMeta(overrides: Partial<MarketMeta> & { marketId: string }): MarketMeta {
  return {
    question: "Will Test…Wallet get REKT by Fri 8pm?",
    walletAddress: "TestWallet1111111111111111111111111111111111",
    symbol: "SOL",
    side: "short",
    entry: 60,
    liquidation: 120,
    deadline: "2026-12-08T20:00:00.000Z",
    feed: "SOL/USD",
    createdAt: "2026-12-01T10:00:00.000Z",
    volumeUsdc: 0,
    trades: 0,
    ...overrides,
  };
}

describe("resolvedMarkets", () => {
  it("keeps only resolved markets, newest first", () => {
    const open = makeMeta({ marketId: "open1", createdAt: "2026-12-07T10:00:00.000Z" });
    const old = makeMeta({
      marketId: "old1",
      createdAt: "2026-12-01T10:00:00.000Z",
      resolved: { winner: "yes", txSignature: "sig-old", price: 130, priceSource: "Pyth push SOL/USD" },
    });
    const recent = makeMeta({
      marketId: "new1",
      createdAt: "2026-12-06T10:00:00.000Z",
      resolved: { winner: "no", txSignature: "sig-new", price: 61, priceSource: "Pyth push SOL/USD" },
    });
    expect(resolvedMarkets([open, old, recent]).map((m) => m.marketId)).toEqual(["new1", "old1"]);
  });

  it("returns an empty list when nothing resolved", () => {
    expect(resolvedMarkets([makeMeta({ marketId: "open1" })])).toEqual([]);
  });
});

describe("outcomeOf", () => {
  it("maps a yes win to REKT and a no win to SURVIVE", () => {
    const rekt = makeMeta({
      marketId: "r1",
      resolved: { winner: "yes", txSignature: "s", price: 130, priceSource: "Pyth push SOL/USD" },
    });
    const survived = makeMeta({
      marketId: "s1",
      resolved: { winner: "no", txSignature: "s", price: 61, priceSource: "Pyth push SOL/USD" },
    });
    expect(outcomeOf(rekt)).toBe("REKT");
    expect(outcomeOf(survived)).toBe("SURVIVE");
  });
});

describe("window evidence", () => {
  it("is null when the resolution never recorded a window", () => {
    const pushOnly = makeMeta({
      marketId: "p1",
      resolved: { winner: "no", txSignature: "s", price: 61, priceSource: "Pyth push SOL/USD" },
    });
    expect(windowEvidence(pushOnly)).toBeNull();
    expect(evidenceSource(pushOnly)).toBe("Pyth push SOL/USD");
  });

  it("returns the recorded low/high and source when present", () => {
    const withWindow = makeMeta({
      marketId: "w1",
      resolved: {
        winner: "yes",
        txSignature: "s",
        price: 144.1,
        priceSource: "Pyth Pro History 1m",
        window: { low: 59.2, high: 144.1, source: "Pyth Pro History 1m" },
      },
    });
    expect(windowEvidence(withWindow)).toEqual({ low: 59.2, high: 144.1, source: "Pyth Pro History 1m" });
    expect(evidenceSource(withWindow)).toBe("Pyth Pro History 1m");
  });
});

describe("links and labels", () => {
  it("builds a devnet Explorer tx link", () => {
    expect(explorerTxUrl(PROVEN_SIG)).toBe(
      `https://explorer.solana.com/tx/${PROVEN_SIG}?cluster=devnet`,
    );
  });

  it("shortens wallet, market id and signature", () => {
    expect(shortWallet("J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH")).toBe("J7cQ…NbrH");
    expect(shortMarketId(PROVEN_MARKET_RECORD)).toBe("276309651525111");
    expect(shortSignature(PROVEN_SIG)).toBe("2Mfe…C7NQ");
  });

  it("formats USD prices with cents", () => {
    expect(formatUsd(60.982798)).toBe("$60.98");
    expect(formatUsd(143.95)).toBe("$143.95");
  });
});

describe("proven record", () => {
  it("is resolved SURVIVE with no window evidence", () => {
    expect(resolvedMarkets([PROVEN_MARKET_RECORD])).toHaveLength(1);
    expect(outcomeOf(PROVEN_MARKET_RECORD)).toBe("SURVIVE");
    expect(windowEvidence(PROVEN_MARKET_RECORD)).toBeNull();
    expect(evidenceSource(PROVEN_MARKET_RECORD)).toBe("Pyth push SOL/USD");
    expect(PROVEN_MARKET_RECORD.resolved?.txSignature).toBe(PROVEN_SIG);
  });
});

describe("ResolutionsPage", () => {
  it("renders the proven record honestly: SURVIVE, no invented window, devnet tx link", async () => {
    const html = renderToStaticMarkup(await ResolutionsPage());
    expect(html).toContain("Every outcome,");
    expect(html).toContain("verifiable.");
    expect(html).toContain("SURVIVE");
    expect(html).toContain("J7cQ…NbrH");
    expect(html).toContain("$143.95");
    expect(html).toContain("$60.98");
    expect(html).toContain("Window evidence not recorded");
    expect(html).toContain("Pyth push SOL/USD");
    expect(html).toContain(
      `https://explorer.solana.com/tx/${PROVEN_SIG}?cluster=devnet`,
    );
  });

  it("shows a designed empty state when nothing resolved", () => {
    const html = renderToStaticMarkup(<ResolutionList markets={[]} />);
    expect(html).toContain("No resolutions yet.");
    expect(html).toContain("When a market resolves");
  });

  it("shows the recorded window when a resolution has one", () => {
    const withWindow = makeMeta({
      marketId: "w1",
      createdAt: "2026-12-06T10:00:00.000Z",
      resolved: {
        winner: "yes",
        txSignature: "sig-window",
        price: 144.1,
        priceSource: "Pyth Pro History 1m",
        window: { low: 59.2, high: 144.1, source: "Pyth Pro History 1m" },
      },
    });
    const html = renderToStaticMarkup(<ResolutionList markets={[withWindow]} />);
    expect(html).toContain("REKT");
    expect(html).toContain("$59.20");
    expect(html).toContain("$144.10");
    expect(html).toContain("Pyth Pro History 1m");
    expect(html).not.toContain("Window evidence not recorded");
  });
});
