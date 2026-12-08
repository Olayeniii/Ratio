import { describe, expect, it } from "vitest";
import { evaluateWindowKeeper } from "./keeper";
import { reduceCandles } from "./pyth-history";
import { rateLimit } from "./rate-limit";

const deadline = new Date("2026-12-11T20:00:00Z");
const after = new Date("2026-12-11T20:05:00Z");
const base = { deadline, liquidation: 165, side: "long" as const, now: after };
const path = (low: number, high: number, complete = true) => ({ low, high, complete, source: "pyth-benchmarks-1m" });

describe("window keeper — 'hits before the deadline'", () => {
  it("refuses before the deadline", () => {
    const d = evaluateWindowKeeper({ ...base, now: new Date("2026-12-11T19:00:00Z"), path: path(100, 200) });
    expect(d.canResolve).toBe(false);
  });
  it("REKT when a long wicked to liq mid-window, even if price recovered", () => {
    const d = evaluateWindowKeeper({ ...base, path: path(164.5, 190) });
    expect(d.winner).toBe("yes");
  });
  it("REKT on a touch even if the path is incomplete", () => {
    expect(evaluateWindowKeeper({ ...base, path: path(160, 190, false) }).winner).toBe("yes");
  });
  it("SURVIVE only with a complete path and no touch", () => {
    expect(evaluateWindowKeeper({ ...base, path: path(170, 190) }).winner).toBe("no");
    const partial = evaluateWindowKeeper({ ...base, path: path(170, 190, false) });
    expect(partial.canResolve).toBe(false);
  });
  it("refuses with no path and no decisive push", () => {
    expect(evaluateWindowKeeper({ ...base, path: null }).canResolve).toBe(false);
  });
  it("ignores a post-deadline push touch (resolve timing can't change the outcome)", () => {
    const d = evaluateWindowKeeper({
      ...base,
      path: path(170, 190),
      push: { price: 150, publishTime: new Date("2026-12-11T20:03:00Z"), source: "pyth-push-devnet" },
    });
    expect(d.winner).toBe("no");
  });
  it("counts a pre-deadline push touch as REKT", () => {
    const d = evaluateWindowKeeper({
      ...base,
      path: null,
      push: { price: 160, publishTime: new Date("2026-12-11T19:59:30Z"), source: "pyth-push-devnet" },
    });
    expect(d.winner).toBe("yes");
  });
  it("short is mirrored: REKT when the window high reaches liq", () => {
    const d = evaluateWindowKeeper({ ...base, side: "short", liquidation: 200, path: path(150, 201) });
    expect(d.winner).toBe("yes");
  });
  it("names the market's symbol in a BTC window decision", () => {
    const d = evaluateWindowKeeper({ ...base, liquidation: 40000, symbol: "BTC", path: path(39500, 48000) });
    expect(d.winner).toBe("yes");
    expect(d.reason).toMatch(/^BTC\/USD window low/);
  });
});

describe("reduceCandles", () => {
  const from = 1_000_000;
  const to = from + 600;
  const t = Array.from({ length: 10 }, (_, i) => from + i * 60);
  it("takes window low/high and marks full coverage", () => {
    const r = reduceCandles({ s: "ok", t, h: t.map((_, i) => 100 + i), l: t.map((_, i) => 90 - i) }, from, to)!;
    expect(r.low).toBe(81);
    expect(r.high).toBe(109);
    expect(r.complete).toBe(true);
  });
  it("flags a window whose candles stop early as incomplete", () => {
    const short = t.slice(0, 3);
    const r = reduceCandles({ s: "ok", t: short, h: [1, 1, 1], l: [1, 1, 1] }, from, to)!;
    expect(r.complete).toBe(false);
  });
  it("returns null on no_data", () => {
    expect(reduceCandles({ s: "no_data" }, from, to)).toBeNull();
  });
});

describe("rateLimit", () => {
  it("blocks after the limit inside the window, then frees up", () => {
    const k = "test:" + Math.random();
    expect(rateLimit(k, 2, 1000, 0)).toBe(true);
    expect(rateLimit(k, 2, 1000, 10)).toBe(true);
    expect(rateLimit(k, 2, 1000, 20)).toBe(false);
    expect(rateLimit(k, 2, 1000, 1500)).toBe(true);
  });
});
