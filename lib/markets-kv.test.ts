import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MarketMeta } from "./markets";

/**
 * Volume-counter regression tests (2026-12-09): 71a5 showed 90, then 10,
 * then 0 mUSDC while real trades kept landing. Root cause: recordTrade
 * was read-modify-write on the whole KV hash, and getMarket preferred a
 * never-revalidated in-memory copy — a warm serverless instance kept
 * overwriting KV with stale values. The fix is atomic INCRBY/INCR
 * counters plus txSignature dedup, with reads taking max(hash, counters).
 *
 * These tests run against a mocked @vercel/kv backed by one shared
 * in-memory fake, while two separate imports of ./markets simulate two
 * Vercel instances (separate in-memory stores, same KV). KV env vars
 * are set so kvConfigured() is true; vitest isolates test files, so
 * this does not leak into markets.test.ts (which tests the no-KV path).
 */

const fakeKv = vi.hoisted(() => {
  const data = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  return {
    data,
    sets,
    client: {
      async get(key: string): Promise<string | null> {
        return data.has(key) ? data.get(key)! : null;
      },
      async set(key: string, value: string, opts?: { nx?: boolean; ex?: number }): Promise<string | null> {
        if (opts?.nx && data.has(key)) return null;
        data.set(key, value);
        return "OK";
      },
      async del(key: string): Promise<number> {
        return data.delete(key) ? 1 : 0;
      },
      async sadd(key: string, member: string): Promise<number> {
        let s = sets.get(key);
        if (!s) {
          s = new Set();
          sets.set(key, s);
        }
        const had = s.has(member);
        s.add(member);
        return had ? 0 : 1;
      },
      async smembers(key: string): Promise<string[]> {
        return [...(sets.get(key) ?? [])];
      },
      async incrby(key: string, n: number): Promise<number> {
        const cur = data.has(key) ? Number(data.get(key)) : 0;
        const next = cur + n;
        data.set(key, String(next));
        return next;
      },
      async incr(key: string): Promise<number> {
        const cur = data.has(key) ? Number(data.get(key)) : 0;
        const next = cur + 1;
        data.set(key, String(next));
        return next;
      },
      async mget(...keys: string[]): Promise<(string | null)[]> {
        return keys.map((k) => (data.has(k) ? data.get(k)! : null));
      },
    },
  };
});

vi.mock("@vercel/kv", () => ({
  createClient: () => fakeKv.client,
}));

process.env.KV_REST_API_URL = "https://fake.upstash.io";
process.env.KV_REST_API_TOKEN = "fake-token";

import { getMarket, listMarkets, markResolved, recordTrade, saveMarket } from "./markets";

const MID = `TestVolume${Date.now()}AAAAAAAAAAAAAAAAAAAAAA`.slice(0, 44);

function makeMeta(overrides: Partial<MarketMeta> = {}): MarketMeta {
  return {
    marketId: MID,
    question: "Will Test…Wallet get REKT by Fri 8pm?",
    walletAddress: "TestWallet1111111111111111111111111111111111",
    symbol: "SOL",
    side: "short",
    entry: 60,
    liquidation: 120,
    deadline: "2026-12-11T20:00:00.000Z",
    feed: "SOL/USD",
    createdAt: "2026-12-08T09:27:36.259Z",
    volumeUsdc: 0,
    trades: 0,
    resolved: null,
    ...overrides,
  };
}

describe("atomic volume counters (KV)", () => {
  beforeAll(async () => {
    // Fresh market, counters at 0.
    await saveMarket(makeMeta());
  });

  it("two concurrent recordTrade calls both count (no lost increment)", async () => {
    await Promise.all([
      recordTrade(MID, 5, "sig-concurrent-1"),
      recordTrade(MID, 5, "sig-concurrent-2"),
    ]);
    const m = (await getMarket(MID))!;
    expect(m.volumeUsdc).toBe(10);
    expect(m.trades).toBe(2);
  });

  it("the same txSignature recorded twice counts once", async () => {
    await recordTrade(MID, 5, "sig-concurrent-1");
    const m = (await getMarket(MID))!;
    expect(m.volumeUsdc).toBe(10);
    expect(m.trades).toBe(2);
  });

  it("a stale saveMarket (0-valued meta) never resets the counters", async () => {
    // Simulate a warm instance that first saw the market at volume 0
    // and now saves its stale copy.
    await saveMarket(makeMeta({ volumeUsdc: 0, trades: 0 }));
    const m = (await getMarket(MID))!;
    expect(m.volumeUsdc).toBe(10);
    expect(m.trades).toBe(2);
    const listed = await listMarkets();
    const row = listed.find((x) => x.marketId === MID)!;
    expect(row.volumeUsdc).toBe(10);
    expect(row.trades).toBe(2);
  });

  it("a later trade on the stale instance still increments from the true total", async () => {
    await recordTrade(MID, 5, "sig-after-stale-save");
    const m = (await getMarket(MID))!;
    expect(m.volumeUsdc).toBe(15);
    expect(m.trades).toBe(3);
  });
});

/**
 * Resolution-regression tests (2026-12-14): 71a5 resolved REKT on-chain
 * on 2026-12-11 and the API showed it resolved that night, then showed
 * unresolved again — saveMarket clamped volume/trades against stale
 * writes but not the resolved field, so a stale unresolved copy
 * overwrote the resolution. Resolution is final: once resolved, always
 * resolved, on writes (clamp) and on reads (merge from the KV hash).
 */
describe("resolved state can never regress (KV)", () => {
  const MID2 = `TestResolved${Date.now()}AAAAAAAAAAAAAAAAAAAA`.slice(0, 44);
  const record = {
    winner: "yes" as const,
    txSignature: "resolve-tx-signature",
    price: 63.23479137,
    priceSource: "pyth-pro-history-1m",
  };
  const meta2 = (overrides: Partial<MarketMeta> = {}): MarketMeta => ({
    ...makeMeta(),
    marketId: MID2,
    ...overrides,
  });

  it("markResolved records the resolution on a fresh market", async () => {
    await saveMarket(meta2());
    await markResolved(MID2, record);
    const m = (await getMarket(MID2))!;
    expect(m.resolved).toEqual(record);
  });

  it("a stale unresolved save never overwrites a resolved market", async () => {
    // Simulate a warm instance that first saw the market unresolved and
    // now saves its stale copy over the resolved record.
    await saveMarket(meta2({ resolved: null, volumeUsdc: 0, trades: 0 }));
    const m = (await getMarket(MID2))!;
    expect(m.resolved).toEqual(record);
    const listed = await listMarkets();
    const row = listed.find((x) => x.marketId === MID2)!;
    expect(row.resolved).toEqual(record);
  });

  it("reads heal a stale in-memory copy from the KV hash", async () => {
    const MID3 = `TestHeal${Date.now()}AAAAAAAAAAAAAAAAAAAAAAAA`.slice(0, 44);
    await saveMarket({ ...meta2(), marketId: MID3 });
    // Another instance resolves the market: its write lands in KV while
    // this instance's in-memory copy stays unresolved.
    const healed = { ...meta2(), marketId: MID3, resolved: record };
    fakeKv.data.set(`market:${MID3}`, JSON.stringify(healed));
    const m = (await getMarket(MID3))!;
    expect(m.resolved).toEqual(record);
  });
});
