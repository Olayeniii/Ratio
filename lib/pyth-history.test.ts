import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHistoryUrl, reduceCandles, windowPath } from "./pyth-history";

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

describe("reduceCandles (unchanged contract)", () => {
  it("still reduces TradingView-format candles", () => {
    const t = Array.from({ length: 10 }, (_, i) => fromSec + i * 60);
    const r = reduceCandles({ s: "ok", t, h: t.map((_, i) => 100 + i), l: t.map((_, i) => 90 - i) }, fromSec, toSec)!;
    expect(r.low).toBe(81);
    expect(r.high).toBe(109);
    expect(r.source).toBe("pyth-pro-history-1m");
  });
});
