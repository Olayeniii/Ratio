import { afterAll, describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import {
  PROVEN_MARKET_RECORD,
  getMarket,
  listMarkets,
  listMarketsWithProven,
  markResolved,
  recordTrade,
  saveMarket,
  type MarketMeta,
} from "./markets";

/**
 * Proven-record handling (proof/PROOF.md §8): the 2026-12-07 live cycle
 * is a permanent, labelled record — every field below is copied from §8,
 * and the record must appear exactly once in the floor list even on a
 * fresh server whose store never saw the cycle.
 *
 * KV is NOT configured in the test environment (no KV_REST_API_URL /
 * KV_REST_API_TOKEN), so every test below exercises the in-memory + file
 * fallback path — the same path the app takes before Esta creates the
 * Vercel KV store.
 */

const PROVEN_PDA = "G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV";
const PROVEN_WHALE = "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH";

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
    resolved: null,
    ...overrides,
  };
}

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
  it("getMarket resolves the proven PDA even on a fresh server", async () => {
    expect(await getMarket(PROVEN_PDA)).toBe(PROVEN_MARKET_RECORD);
    expect(await getMarket("NopeNopeNopeNopeNopeNopeNopeNopeNopeNopeNo")).toBeNull();
  });

  it("listMarketsWithProven includes the record once, newest first", async () => {
    const list = await listMarketsWithProven();
    const proven = list.filter((m) => m.marketId === PROVEN_PDA);
    expect(proven).toHaveLength(1);
    expect(proven[0].provenRecord).toBe(true);
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1].createdAt.localeCompare(list[i].createdAt)).toBeGreaterThanOrEqual(0);
    }
  });

  it("listMarkets stays live-only — the record is added by the floor, not the store", async () => {
    expect((await listMarkets()).some((m) => m.marketId === PROVEN_PDA)).toBe(false);
  });
});

// Async store behaviour on the KV-absent fallback path. Run before the
// dedupe describe below (which saves the proven PDA into the store).
// These tests write data/markets.json (gitignored); remove it afterwards.
describe("async store (KV absent — fallback path)", () => {
  afterAll(() => {
    try {
      fs.unlinkSync(path.join(process.cwd(), "data", "markets.json"));
    } catch {
      /* file may not exist if the save failed */
    }
  });

  it("save then get round-trips, and an unknown id returns null", async () => {
    const meta = makeMeta({ marketId: "RoundTrip11111111111111111111111111111111" });
    await saveMarket(meta);
    const got = await getMarket(meta.marketId);
    expect(got).toEqual(meta);
    expect(await getMarket("Unknown11111111111111111111111111111111111")).toBeNull();
  });

  it("listMarkets dedupes and sorts newest first", async () => {
    const older = makeMeta({
      marketId: "ListOld111111111111111111111111111111111111",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const newer = makeMeta({
      marketId: "ListNew111111111111111111111111111111111111",
      createdAt: "2026-12-02T09:00:00.000Z",
    });
    await saveMarket(older);
    await saveMarket(newer);
    await saveMarket(newer); // re-save must not duplicate
    const list = await listMarkets();
    const ids = list.map((m) => m.marketId);
    expect(ids.filter((id) => id === newer.marketId)).toHaveLength(1);
    expect(ids.indexOf(newer.marketId)).toBeLessThan(ids.indexOf(older.marketId));
  });

  it("recordTrade increments volume and trades", async () => {
    const meta = makeMeta({ marketId: "Trade11111111111111111111111111111111111111" });
    await saveMarket(meta);
    await recordTrade(meta.marketId, 5);
    await recordTrade(meta.marketId, 5);
    const got = await getMarket(meta.marketId);
    expect(got?.volumeUsdc).toBe(10);
    expect(got?.trades).toBe(2);
  });

  it("recordTrade on an unknown id is a no-op, not a crash", async () => {
    await recordTrade("Unknown22222222222222222222222222222222222", 5);
    expect(await getMarket("Unknown22222222222222222222222222222222222")).toBeNull();
  });

  it("markResolved persists the resolution", async () => {
    const meta = makeMeta({ marketId: "Resolve11111111111111111111111111111111111" });
    await saveMarket(meta);
    await markResolved(meta.marketId, {
      winner: "yes",
      txSignature: "ResolveSig1111111111111111111111111111111111111111111111111111",
      price: 121.5,
      priceSource: "Pyth push SOL/USD",
    });
    const got = await getMarket(meta.marketId);
    expect(got?.resolved).toEqual({
      winner: "yes",
      txSignature: "ResolveSig1111111111111111111111111111111111111111111111111111",
      price: 121.5,
      priceSource: "Pyth push SOL/USD",
    });
    // And it is visible in the list, still newest-first.
    const list = await listMarkets();
    expect(list.find((m) => m.marketId === meta.marketId)?.resolved?.winner).toBe("yes");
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

  it("appears exactly once when the store already holds it", async () => {
    const live: MarketMeta = {
      ...PROVEN_MARKET_RECORD,
      question: "Will J7cQ…NbrH get REKT by 19:25?",
    };
    await saveMarket(live);
    const list = await listMarketsWithProven();
    expect(list.filter((m) => m.marketId === PROVEN_PDA)).toHaveLength(1);
  });
});
