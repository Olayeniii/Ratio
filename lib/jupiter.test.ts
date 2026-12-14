/**
 * Resumable KV-backed Jupiter scan (fix 2026-12-08).
 *
 * The old full-board background scan froze on Vercel (function frozen
 * after the HTTP response) and /api/whales sat on jupiterStatus
 * "scanning" for ~1 hour. These tests cover the replacement: per-symbol
 * results in KV, one stale symbol advanced per invocation, status
 * derived from the per-symbol caches, and the in-memory fallback when
 * KV is absent. No live RPC is touched — the scan is stubbed and the
 * KV store is a fake.
 */
import { describe, expect, it, beforeEach } from "vitest";
import {
  __resetJupiterStateForTests,
  buildJupiterResult,
  getJupiterHunt,
  isJupiterSymbolCoolingDown,
  isJupiterSymbolFresh,
  type JupiterScanFn,
  type JupiterSymbolCache,
  type JupiterSymbol,
} from "./jupiter";
import type { RealPosition } from "./phoenix";
import type { KvStore } from "./kv";

const MARKS = { SOL: 60, BTC: 60000, ETH: 3000 };

function makeWhale(symbol: string, authority: string, distancePct: number, sizeUsd = 50000): RealPosition {
  return {
    authority,
    symbol,
    side: "long",
    entry: 60,
    liquidation: 55,
    positionValueUsd: sizeUsd,
    leverage: 10,
    distancePct,
    riskState: null,
    riskTier: null,
    venue: "jupiter",
  };
}

function makeCache(
  symbol: JupiterSymbol,
  at: number,
  whales: RealPosition[],
  extra: Partial<JupiterSymbolCache> = {},
): JupiterSymbolCache {
  return {
    symbol,
    checkedAt: new Date(at).toISOString(),
    whales,
    scanned: 100,
    open: 10,
    skippedClosed: 90,
    skippedBadDecode: 0,
    topSizeUsd: 50000,
    ...extra,
  };
}

/** In-memory KvStore with NX/EX semantics (lease + expiry). */
class FakeKv implements KvStore {
  private data = new Map<string, { value: string; expiresAt: number | null }>();
  async get(key: string): Promise<unknown> {
    const e = this.data.get(key);
    if (!e) return null;
    if (e.expiresAt !== null && e.expiresAt <= Date.now()) {
      this.data.delete(key);
      return null;
    }
    return e.value;
  }
  async set(key: string, value: string, opts?: { ex: number; nx: true }): Promise<unknown> {
    const existing = await this.get(key);
    if (opts?.nx && existing !== null) return null;
    this.data.set(key, { value, expiresAt: opts?.ex ? Date.now() + opts.ex * 1000 : null });
    return "OK";
  }
  async del(key: string): Promise<unknown> {
    return this.data.delete(key) ? 1 : 0;
  }
  has(key: string): boolean {
    return this.data.has(key);
  }
}

/** Collects tasks scheduled via the `schedule` override so tests can await them. */
function scheduleCollector() {
  const pending: Array<Promise<void>> = [];
  return {
    schedule: (task: () => Promise<void>) => {
      pending.push(task());
    },
    drain: async () => {
      const run = [...pending];
      pending.length = 0;
      await Promise.all(run);
    },
    get pendingCount() {
      return pending.length;
    },
  };
}

beforeEach(() => {
  __resetJupiterStateForTests();
});

describe("per-symbol freshness", () => {
  it("fresh inside 5 min, stale after", () => {
    const now = Date.now();
    expect(isJupiterSymbolFresh(makeCache("SOL", now, []), now)).toBe(true);
    expect(isJupiterSymbolFresh(makeCache("SOL", now - 4 * 60 * 1000, []), now)).toBe(true);
    expect(isJupiterSymbolFresh(makeCache("SOL", now - 6 * 60 * 1000, []), now)).toBe(false);
    expect(isJupiterSymbolFresh(makeCache("SOL", now, [], { error: "boom" }), now)).toBe(false);
    expect(isJupiterSymbolFresh(null, now)).toBe(false);
  });

  it("a failed symbol cools down for 60s, then is rescan-eligible", () => {
    const now = Date.now();
    const failed = makeCache("SOL", now, [], { error: "429" });
    expect(isJupiterSymbolCoolingDown(failed, now)).toBe(true);
    expect(isJupiterSymbolCoolingDown(failed, now + 61 * 1000)).toBe(false);
    expect(isJupiterSymbolCoolingDown(makeCache("SOL", now, []), now)).toBe(false);
  });
});

describe("buildJupiterResult (pure status)", () => {
  const now = Date.now();
  const sol = makeCache("SOL", now, [makeWhale("SOL", "SOLAAA", 2)]);
  const btc = makeCache("BTC", now, [makeWhale("BTC", "BTCAAA", 5)]);
  const eth = makeCache("ETH", now, [makeWhale("ETH", "ETHAAA", 9)]);

  it("ready only when all three symbols are fresh", () => {
    const r = buildJupiterResult({ SOL: sol, BTC: btc, ETH: eth }, false, now);
    expect(r.status).toBe("ready");
    expect(r.whales).toHaveLength(3);
  });

  it("scanning when one symbol is stale, even though its stale whales still show (SWR)", () => {
    const staleBtc = makeCache("BTC", now - 6 * 60 * 1000, [makeWhale("BTC", "BTCAAA", 5)]);
    const r = buildJupiterResult({ SOL: sol, BTC: staleBtc, ETH: eth }, false, now);
    expect(r.status).toBe("scanning");
    expect(r.whales.map((w) => w.authority)).toContain("BTCAAA");
  });

  it("reports the oldest leg as checkedAtOldest — the board's honest age", () => {
    const staleBtc = makeCache("BTC", now - 6 * 60 * 1000, [makeWhale("BTC", "BTCAAA", 5)]);
    const r = buildJupiterResult({ SOL: sol, BTC: staleBtc, ETH: eth }, false, now);
    expect(r.checkedAtOldest).toBe(new Date(now - 6 * 60 * 1000).toISOString());
    // checkedAt stays the newest leg.
    expect(r.checkedAt).toBe(new Date(now).toISOString());
  });

  it("scanning while incomplete (symbols missing)", () => {
    const r = buildJupiterResult({ SOL: sol }, false, now);
    expect(r.status).toBe("scanning");
    expect(r.whales).toHaveLength(1);
  });

  it("unavailable only when the scan failed and nothing is cached", () => {
    const failed = makeCache("SOL", now, [], { error: "getProgramAccounts timed out" });
    expect(buildJupiterResult({ SOL: failed }, false, now).status).toBe("unavailable");
    // A scan in flight means still trying, not unavailable.
    expect(buildJupiterResult({ SOL: failed }, true, now).status).toBe("scanning");
    // A cached whale elsewhere keeps it scanning, not unavailable.
    expect(buildJupiterResult({ SOL: failed, BTC: btc }, false, now).status).toBe("scanning");
  });

  it("keeps the SOL 6 / other 4 caps of the old full-board hunt", () => {
    const many = (symbol: string, n: number) =>
      Array.from({ length: n }, (_, i) => makeWhale(symbol, `${symbol}${i}`, i + 1));
    const r = buildJupiterResult(
      {
        SOL: makeCache("SOL", now, many("SOL", 10)),
        BTC: makeCache("BTC", now, many("BTC", 10)),
        ETH: makeCache("ETH", now, many("ETH", 10)),
      },
      false,
      now,
    );
    expect(r.status).toBe("ready");
    expect(r.whales.filter((w) => w.symbol === "SOL")).toHaveLength(6);
    expect(r.whales.filter((w) => w.symbol !== "SOL")).toHaveLength(4);
    // Closest to rekt first within each group.
    expect(r.whales[0].distancePct).toBe(1);
  });
});

describe("getJupiterHunt — KV-backed resumable scan", () => {
  const NOW = Date.now();

  function stubScan(
    calls: Array<{ symbol: JupiterSymbol; mark: number }>,
    recordFor: (symbol: JupiterSymbol, mark: number) => JupiterSymbolCache,
  ): JupiterScanFn {
    return async (symbol, mark) => {
      calls.push({ symbol, mark });
      return recordFor(symbol, mark);
    };
  }

  it("round-trips a symbol result through KV (fresh instance reads it back)", async () => {
    const store = new FakeKv();
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol, mark) =>
      makeCache(symbol, NOW, [makeWhale(symbol, `${symbol}WHALE`, 3)]),
    );
    // First call: nothing cached, so the SOL scan is awaited and the
    // response already carries its result.
    const first = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(first.status).toBe("scanning");
    expect(first.whales.map((w) => w.authority)).toContain("SOLWHALE");
    expect(calls).toHaveLength(1);
    expect(calls[0].symbol).toBe("SOL");
    await sched.drain();
    expect(store.has("jupiter:SOL")).toBe(true);
    // Fresh instance (mirror cleared): the SOL result must come from KV.
    __resetJupiterStateForTests();
    const second = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(second.whales.map((w) => w.authority)).toContain("SOLWHALE");
    expect(second.status).toBe("scanning"); // BTC/ETH still missing
  });

  it("a stale cache triggers a rescan and the fresh result replaces it", async () => {
    const store = new FakeKv();
    const old = makeCache("SOL", NOW - 6 * 60 * 1000, [makeWhale("SOL", "OLDWHALE", 3)]);
    await store.set("jupiter:SOL", JSON.stringify(old));
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, "NEWWHALE", 2)]));
    const first = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(calls.map((c) => c.symbol)).toEqual(["SOL"]);
    // The rescan is awaited, so the fresh result replaces the stale
    // whale in this very response.
    expect(first.whales.map((w) => w.authority)).toContain("NEWWHALE");
    expect(first.whales.map((w) => w.authority)).not.toContain("OLDWHALE");
    expect(first.status).toBe("scanning");
    await sched.drain();
    const second = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(second.whales.map((w) => w.authority)).toContain("NEWWHALE");
    expect(second.whales.map((w) => w.authority)).not.toContain("OLDWHALE");
  });

  it("ready only when all symbols are fresh; a stale one drops it to scanning", async () => {
    const store = new FakeKv();
    for (const s of ["SOL", "BTC", "ETH"] as const) {
      await store.set(`jupiter:${s}`, JSON.stringify(makeCache(s, NOW, [makeWhale(s, `${s}WHALE`, 3)])));
    }
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, "FRESH", 1)]));
    const ready = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(ready.status).toBe("ready");
    expect(calls).toHaveLength(0); // nothing to scan
    // One symbol goes stale: only it is rescanned, and because the
    // rescan is awaited the board is ready again in the same response.
    await store.set("jupiter:BTC", JSON.stringify(makeCache("BTC", NOW - 6 * 60 * 1000, [makeWhale("BTC", "BTCWHALE", 3)])));
    __resetJupiterStateForTests();
    const scanning = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(scanning.status).toBe("ready");
    expect(calls.map((c) => c.symbol)).toEqual(["BTC"]);
  });

  it("scanning while incomplete, and no symbol is ever scanned twice at once", async () => {
    const store = new FakeKv();
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, `${symbol}WHALE`, 3)]));
    const first = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(first.status).toBe("scanning");
    expect(first.whales.map((w) => w.authority)).toContain("SOLWHALE");
    expect(calls.map((c) => c.symbol)).toEqual(["SOL"]);
    // Second call: SOL is fresh from the awaited scan, so it advances
    // the NEXT symbol (BTC) instead of duplicating SOL.
    const second = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(second.status).toBe("scanning");
    expect(calls.map((c) => c.symbol)).toEqual(["SOL", "BTC"]);
    expect(calls.filter((c) => c.symbol === "SOL")).toHaveLength(1);
    await sched.drain();
    // After both land, the next call advances the last symbol (ETH).
    const third = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(third.whales.map((w) => w.authority)).toContain("SOLWHALE");
    expect(third.whales.map((w) => w.authority)).toContain("BTCWHALE");
    expect(calls.map((c) => c.symbol)).toEqual(["SOL", "BTC", "ETH"]);
  });

  it("a failed scan is cached with its error, other symbols still complete, and it is retried after the cooldown", async () => {
    const store = new FakeKv();
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const failing: JupiterScanFn = async (symbol) => {
      calls.push({ symbol, mark: MARKS[symbol] });
      throw new Error("getProgramAccounts timed out");
    };
    // SOL fails; the next call rotates past it (cooldown) to BTC, then ETH.
    await getJupiterHunt(MARKS, { store, scan: failing, schedule: sched.schedule, now: NOW });
    await sched.drain();
    __resetJupiterStateForTests();
    const afterSol = await getJupiterHunt(MARKS, { store, scan: failing, schedule: sched.schedule, now: NOW });
    expect(afterSol.status).toBe("scanning"); // still trying the other symbols
    expect(calls.map((c) => c.symbol)).toEqual(["SOL", "BTC"]);
    await sched.drain();
    __resetJupiterStateForTests();
    await getJupiterHunt(MARKS, { store, scan: failing, schedule: sched.schedule, now: NOW });
    await sched.drain();
    // All three failed and are in cooldown: nothing cached, no scan in
    // flight → unavailable.
    __resetJupiterStateForTests();
    const allFailed = await getJupiterHunt(MARKS, { store, scan: failing, schedule: sched.schedule, now: NOW });
    expect(allFailed.status).toBe("unavailable");
    expect(allFailed.whales).toHaveLength(0);
    expect(calls).toHaveLength(3); // in cooldown — no immediate retry
    // After the cooldown the symbols are rescan-eligible again.
    const retried = await getJupiterHunt(MARKS, { store, scan: failing, schedule: sched.schedule, now: NOW + 61 * 1000 });
    expect(retried.status).toBe("scanning");
    expect(calls).toHaveLength(4);
  });

  it("falls back to the in-memory mirror when KV is absent — never crashes", async () => {
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, `${symbol}WHALE`, 3)]));
    const first = await getJupiterHunt(MARKS, { store: null, scan, schedule: sched.schedule, now: NOW });
    expect(first.status).toBe("scanning");
    expect(first.whales.map((w) => w.authority)).toContain("SOLWHALE");
    await sched.drain();
    const second = await getJupiterHunt(MARKS, { store: null, scan, schedule: sched.schedule, now: NOW });
    expect(second.whales.map((w) => w.authority)).toContain("SOLWHALE");
    // No KV, no crash, and the mirror serves the result.
    expect(second.status).toBe("scanning");
  });

  it("does not rescan a symbol whose mark is missing", async () => {
    const store = new FakeKv();
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, `${symbol}WHALE`, 3)]));
    const r = await getJupiterHunt({ BTC: 60000, ETH: 3000 }, { store, scan, schedule: sched.schedule, now: NOW });
    // SOL has no mark, so the first scannable symbol is BTC.
    expect(calls.map((c) => c.symbol)).toEqual(["BTC"]);
    expect(r.status).toBe("scanning");
  });

  it("serves the fresh scan result even when KV reads return a frozen stale snapshot", async () => {
    // 2026-12-14 regression: writes landed on the KV primary (readback
    // proved it) but reads from new invocations kept returning the
    // Dec 10 record. StuckKv models that: set returns OK, get only
    // ever serves the frozen seed.
    class StuckKv implements KvStore {
      constructor(private frozen: Map<string, string>) {}
      async get(key: string): Promise<unknown> {
        return this.frozen.get(key) ?? null;
      }
      async set(): Promise<unknown> {
        return "OK";
      }
      async del(): Promise<unknown> {
        return 0;
      }
    }
    const old = makeCache("SOL", NOW - 4 * 24 * 60 * 60 * 1000, [makeWhale("SOL", "OLDWHALE", 3)]);
    const store = new StuckKv(new Map([["jupiter:SOL", JSON.stringify(old)]]));
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, "NEWWHALE", 2)]));
    const first = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(first.whales.map((w) => w.authority)).toContain("NEWWHALE");
    expect(first.whales.map((w) => w.authority)).not.toContain("OLDWHALE");
    // A fresh instance (mirror cleared) still gets fresh data: its own
    // awaited scan, not the frozen KV read.
    __resetJupiterStateForTests();
    const second = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(second.whales.map((w) => w.authority)).toContain("NEWWHALE");
    expect(second.whales.map((w) => w.authority)).not.toContain("OLDWHALE");
  });

  it("prefers a newer mirror record over a stale KV record", async () => {
    const calls: Array<{ symbol: JupiterSymbol; mark: number }> = [];
    const sched = scheduleCollector();
    const scan = stubScan(calls, (symbol) => makeCache(symbol, NOW, [makeWhale(symbol, `${symbol}FRESH`, 2)]));
    // Seed the mirror with a fresh SOL record (no KV).
    await getJupiterHunt(MARKS, { store: null, scan, schedule: sched.schedule, now: NOW });
    expect(calls.map((c) => c.symbol)).toEqual(["SOL"]);
    // KV now serves an older SOL record; the newer mirror must win and
    // SOL must not be rescanned.
    const store = new FakeKv();
    await store.set(
      "jupiter:SOL",
      JSON.stringify(makeCache("SOL", NOW - 6 * 60 * 1000, [makeWhale("SOL", "OLDWHALE", 3)])),
    );
    const r = await getJupiterHunt(MARKS, { store, scan, schedule: sched.schedule, now: NOW });
    expect(r.whales.map((w) => w.authority)).toContain("SOLFRESH");
    expect(r.whales.map((w) => w.authority)).not.toContain("OLDWHALE");
    expect(calls.map((c) => c.symbol)).toEqual(["SOL", "BTC"]);
  });
});
