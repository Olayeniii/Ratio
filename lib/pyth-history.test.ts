import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHistoryUrl, chunkRanges, mergeCandles, reduceCandles, windowPath } from "./pyth-history";
import { evaluateWindowKeeper } from "./keeper";

const from = new Date("2026-12-11T19:50:00Z");
const to = new Date("2026-12-11T20:00:00Z");
const fromSec = Math.floor(from.getTime() / 1000);
const toSec = Math.floor(to.getTime() / 1000);

function okCandles() {
  const t = Array.from({ length: 10 }, (_, i) => fromSec + i * 60);
  return { s: "ok", t, o: t.map(() => 100), h: t.map((_, i) => 100 + i), l: t.map((_, i) => 90 - i), c: t.map(() => 95) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.PYTH_PRO_API_KEY;
});

describe("buildHistoryUrl", () => {
  it("points at Pyth Pro History, 1m resolution, symbol parameterised", () => {
    const url = buildHistoryUrl("Crypto.BTC/USD", fromSec, toSec);
    expect(url).toBe(
      "https://pyth.dourolabs.app/v1/fixed_rate@200ms/history" +
        "?symbol=Crypto.BTC%2FUSD&resolution=1" +
        `&from=${fromSec - 60}&to=${toSec}`,
    );
  });
});

describe("windowPath (mocked fetch)", () => {
  it("returns the window low/high from Pro History candles", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    let seenUrl = "";
    let seenAuth = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
        seenUrl = url;
        seenAuth = init.headers.authorization;
        return { ok: true, json: async () => okCandles() };
      }),
    );
    const r = await windowPath(from, to);
    expect(r).not.toBeNull();
    expect(r!.low).toBe(81);
    expect(r!.high).toBe(109);
    expect(r!.bars).toBe(10);
    expect(r!.complete).toBe(true);
    expect(r!.source).toBe("pyth-pro-history-1m");
    expect(seenUrl).toContain("symbol=Crypto.SOL%2FUSD");
    expect(seenAuth).toBe("Bearer test-key-never-real");
  });

  it("passes the requested symbol (BTC) through", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    let seenUrl = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        seenUrl = url;
        return { ok: true, json: async () => okCandles() };
      }),
    );
    await windowPath(from, to, "Crypto.BTC/USD");
    expect(seenUrl).toContain("symbol=Crypto.BTC%2FUSD");
  });

  it("returns null when the key is missing (and never fetches)", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => okCandles() }));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await windowPath(from, to)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns null on 401 (bad key)", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    expect(await windowPath(from, to)).toBeNull();
  });

  it("returns null on 403 (key not entitled to the feed)", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })));
    expect(await windowPath(from, to)).toBeNull();
  });

  it("returns null on an empty window (no_data)", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ s: "no_data" }) })));
    expect(await windowPath(from, to)).toBeNull();
  });

  it("returns null when fetch throws", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    expect(await windowPath(from, to)).toBeNull();
  });
});

describe("chunked history fetch", () => {
  const HOUR = 3600;
  const cFrom = new Date("2026-12-14T12:00:00Z");
  const cFromSec = Math.floor(cFrom.getTime() / 1000);

  function chunkCandles(startSec: number, minutes: number, low: number, high: number) {
    const t = Array.from({ length: minutes }, (_, i) => startSec + i * 60);
    return { s: "ok", t, h: t.map(() => high), l: t.map(() => low) };
  }

  it("splits a 13-hour window into 6-hour chunks", () => {
    const ranges = chunkRanges(cFromSec, cFromSec + 13 * HOUR);
    expect(ranges).toEqual([
      { from: cFromSec, to: cFromSec + 6 * HOUR },
      { from: cFromSec + 6 * HOUR, to: cFromSec + 12 * HOUR },
      { from: cFromSec + 12 * HOUR, to: cFromSec + 13 * HOUR },
    ]);
  });

  it("merges chunks, deduping the overlapping boundary bar", () => {
    const a = chunkCandles(cFromSec, 3, 90, 100);
    const b = chunkCandles(cFromSec + 2 * 60, 3, 80, 110); // overlaps a's last bar, wider
    const merged = mergeCandles([a, b]);
    expect(merged.t).toEqual([cFromSec, cFromSec + 60, cFromSec + 120, cFromSec + 180, cFromSec + 240]);
    expect(merged.l![2]).toBe(80);
    expect(merged.h![2]).toBe(110);
  });

  it("fetches every chunk and merges before reducing (complete coverage)", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    const to = new Date(cFrom.getTime() + 13 * HOUR * 1000);
    const lows: Record<number, number> = { 0: 95, 1: 88, 2: 97 };
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const fromParam = Number(new URL(url).searchParams.get("from")) + 60;
        const idx = Math.round((fromParam - cFromSec) / (6 * HOUR));
        const minutes = idx === 2 ? 61 : 361;
        call++;
        return { ok: true, status: 200, json: async () => chunkCandles(fromParam, minutes, lows[idx], 120) };
      }),
    );
    const r = await windowPath(cFrom, to);
    expect(call).toBe(3);
    expect(r).not.toBeNull();
    expect(r!.low).toBe(88);
    expect(r!.high).toBe(120);
    expect(r!.complete).toBe(true);
  });

  it("a failed middle chunk yields a partial path: touch still resolves REKT, SURVIVE refuses", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const to = new Date(cFrom.getTime() + 13 * HOUR * 1000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const fromParam = Number(new URL(url).searchParams.get("from")) + 60;
        const idx = Math.round((fromParam - cFromSec) / (6 * HOUR));
        if (idx === 1) return { ok: false, status: 503, json: async () => ({}) };
        const minutes = idx === 2 ? 61 : 361;
        // Chunk 0 carries the touch: low $54.62 under a $56.14 liquidation.
        return { ok: true, status: 200, json: async () => chunkCandles(fromParam, minutes, idx === 0 ? 54.62 : 58, 62) };
      }),
    );
    const r = await windowPath(cFrom, to);
    expect(r).not.toBeNull();
    expect(r!.low).toBe(54.62);
    expect(r!.complete).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 503"));
    const decision = evaluateWindowKeeper({
      now: new Date(to.getTime() + 60_000),
      deadline: to,
      liquidation: 56.14,
      side: "long",
      path: r,
    });
    expect(decision.canResolve).toBe(true);
    expect(decision.winner).toBe("yes");
    // Same partial shape with NO touch must refuse, not resolve SURVIVE.
    const noTouch = evaluateWindowKeeper({
      now: new Date(to.getTime() + 60_000),
      deadline: to,
      liquidation: 50,
      side: "long",
      path: r,
    });
    expect(noTouch.canResolve).toBe(false);
    warn.mockRestore();
  });

  it("returns null when every chunk fails, logging the status", async () => {
    process.env.PYTH_PRO_API_KEY = "test-key-never-real";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const to = new Date(cFrom.getTime() + 13 * HOUR * 1000);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    expect(await windowPath(cFrom, to)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 401"));
    warn.mockRestore();
  });
});

describe("reduceCandles (unchanged contract)", () => {
  it("still reduces TradingView-format candles", () => {
    const t = Array.from({ length: 10 }, (_, i) => fromSec + i * 60);
    const r = reduceCandles({ s: "ok", t, h: t.map((_, i) => 100 + i), l: t.map((_, i) => 90 - i) }, fromSec, toSec)!;
    expect(r.low).toBe(81);
    expect(r.high).toBe(109);
    expect(r.source).toBe("pyth-pro-history-1m");
  });
});
