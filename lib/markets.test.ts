import { afterAll, describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import {
  PROVEN_MARKET_RECORD,
  getMarket,
  listMarkets,
  listMarketsWithProven,
  saveMarket,
  type MarketMeta,
} from "./markets";

/**
 * Proven-record handling (proof/PROOF.md §8): the 2026-12-07 live cycle
 * is a permanent, labelled record — every field below is copied from §8,
 * and the record must appear exactly once in the floor list even on a
 * fresh server whose store never saw the cycle.
 */

const PROVEN_PDA = "G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV";
const PROVEN_WHALE = "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH";

describe("PROVEN_MARKET_RECORD (§8)", () => {
  it("matches the verified 2026-12-07 cycle, field for field", () => {
    expect(PROVEN_MARKET_RECORD.marketId).toBe(PROVEN_PDA);
    expect(PROVEN_MARKET_RECORD.numericId).toBe(276309651525111);
    expect(PROVEN_MARKET_RECORD.walletAddress).toBe(PROVEN_WHALE);
    expect(PROVEN_MARKET_RECORD.symbol).toBe("SOL");
    expect(PROVEN_MARKET_RECORD.side).toBe("short");
    expect(PROVEN_MARKET_RECORD.entry).toBe(60.56);
    expect(PROVEN_MARKET_RECORD.liquidation).toBe(143.95);
    expect(PROVEN_MARKET_RECORD.createdAt).toBe("2026-12-07T18:15:56.816Z");
    expect(PROVEN_MARKET_RECORD.deadline).toBe("2026-12-07T18:25:56.816Z");
    expect(PROVEN_MARKET_RECORD.question).toBe("Will J7cQ…NbrH get REKT by 19:25?");
    expect(PROVEN_MARKET_RECORD.volumeUsdc).toBe(10);
    expect(PROVEN_MARKET_RECORD.trades).toBe(2);
    expect(PROVEN_MARKET_RECORD.txSignature).toBe(
      "3RExrNCV3KEv7AB4J7PcW99pBQ1mnqbhVbzVHwBMx8qps1mUQ2q2sJBfhvFjHgEYLsiAAcu3ditLyGsC2VBxWyo8",
    );
    expect(PROVEN_MARKET_RECORD.provenRecord).toBe(true);
  });

  it("resolved SURVIVE (NO) on Pyth $60.982798 — never reworded as a close call", () => {
    expect(PROVEN_MARKET_RECORD.resolved).toEqual({
      winner: "no",
      txSignature:
        "2Mfewm7LRrTjKyVwk7EmcDAPBuCPqGUQXcCFT3y82zCrbgUKRwZ5hAMFrkMWAR2gh7mM57Eh5Ehy51hrL14MC7NQ",
      price: 60.982798,
      priceSource: "Pyth push SOL/USD",
    });
    expect(PROVEN_MARKET_RECORD.claimTxSignature).toBe(
      "o1wTtQrnKvkPF3DKgzCLdrvP5eSD2HucJP22b79SZEcuN9Up8chrM32mxPvbMUPaCquekEbrTqNA4uMrKvbavhb",
    );
  });

  it("does not invent a leverage — the run never recorded one", () => {
    expect(PROVEN_MARKET_RECORD.leverage).toBeUndefined();
  });
});

describe("proven record in the store", () => {
  it("getMarket resolves the proven PDA even on a fresh server", () => {
    expect(getMarket(PROVEN_PDA)).toBe(PROVEN_MARKET_RECORD);
    expect(getMarket("NopeNopeNopeNopeNopeNopeNopeNopeNopeNopeNo")).toBeNull();
  });

  it("listMarketsWithProven includes the record once, newest first", () => {
    const list = listMarketsWithProven();
    const proven = list.filter((m) => m.marketId === PROVEN_PDA);
    expect(proven).toHaveLength(1);
    expect(proven[0].provenRecord).toBe(true);
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1].createdAt.localeCompare(list[i].createdAt)).toBeGreaterThanOrEqual(0);
    }
  });

  it("listMarkets stays live-only — the record is added by the floor, not the store", () => {
    expect(listMarkets().some((m) => m.marketId === PROVEN_PDA)).toBe(false);
  });
});

// Dedupe needs the record in the store, which writes data/markets.json
// (gitignored). Run last; remove the file afterwards so the workspace
// is left exactly as found.
describe("proven record dedupe", () => {
  afterAll(() => {
    try {
      fs.unlinkSync(path.join(process.cwd(), "data", "markets.json"));
    } catch {
      /* file may not exist if the save failed */
    }
  });

  it("appears exactly once when the store already holds it", () => {
    const live: MarketMeta = {
      ...PROVEN_MARKET_RECORD,
      question: "Will J7cQ…NbrH get REKT by 19:25?",
    };
    saveMarket(live);
    const list = listMarketsWithProven();
    expect(list.filter((m) => m.marketId === PROVEN_PDA)).toHaveLength(1);
  });
});
