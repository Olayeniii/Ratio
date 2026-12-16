import { describe, expect, it } from "vitest";
import { buildWhaleBoard, closestWhale, refreshBoardMarks } from "./whales";
import type { RealPosition } from "./phoenix";

function pos(p: Partial<RealPosition>): RealPosition {
  return {
    authority: "A",
    symbol: "SOL",
    side: "long",
    entry: 57.92,
    liquidation: 56.14,
    positionValueUsd: 127_000,
    leverage: 29.3,
    distancePct: 0,
    riskState: null,
    riskTier: null,
    venue: "jupiter",
    ...p,
  };
}

describe("refreshBoardMarks — live marks at serve time", () => {
  it("recomputes distances from the live mark and re-ranks (stale $57.28 board)", () => {
    // Scanned against the stale $57.28 mark: the SOL short at liq $57.10
    // read 0.3% away and ranked first; at the live $55.79 it is 2.3% away.
    const stale = [
      pos({ authority: "short57", side: "short", liquidation: 57.1, distancePct: 0.31 }),
      pos({ authority: "long55", side: "long", liquidation: 55.28, distancePct: 3.49 }),
    ];
    const refreshed = refreshBoardMarks(stale, { SOL: 55.79 });
    expect(refreshed[0].authority).toBe("long55");
    expect(refreshed[0].distancePct).toBeCloseTo(((55.79 - 55.28) / 55.79) * 100, 5);
    expect(refreshed[1].distancePct).toBeCloseTo(((57.1 - 55.79) / 55.79) * 100, 5);
  });

  it("prices each whale against its own symbol's live mark", () => {
    const whales = [
      pos({ authority: "sol", symbol: "SOL", liquidation: 56.14, distancePct: 9 }),
      pos({ authority: "btc", symbol: "BTC", side: "short", liquidation: 47_642.59, distancePct: 9 }),
    ];
    const refreshed = refreshBoardMarks(whales, { SOL: 55.79, BTC: 47_786 });
    const btc = refreshed.find((w) => w.authority === "btc")!;
    expect(btc.distancePct).toBeCloseTo((Math.abs(47_786 - 47_642.59) / 47_786) * 100, 5);
  });

  it("keeps the scanned distance when a symbol has no live mark", () => {
    const whales = [pos({ authority: "eth", symbol: "ETH", liquidation: 1459.06, distancePct: 0.3 })];
    expect(refreshBoardMarks(whales, { SOL: 55.79 })[0].distancePct).toBe(0.3);
  });
});

describe("closestWhale — closest to rekt across symbols", () => {
  const whales = [
    { walletAddress: "A", symbol: "SOL", side: "long" as const, liquidation: 55, distancePct: 8.0 },
    { walletAddress: "B", symbol: "BTC", side: "long" as const, liquidation: 40000, distancePct: 0.5 },
    { walletAddress: "C", symbol: "ETH", side: "short" as const, liquidation: 1800, distancePct: 12.0 },
  ];

  it("picks the globally closest whale, whatever its symbol", () => {
    const top = closestWhale(whales, 60);
    expect(top?.walletAddress).toBe("B");
    expect(top?.symbol).toBe("BTC");
  });

  it("returns null for an empty board", () => {
    expect(closestWhale([], 60)).toBeNull();
  });

  it("falls back to a computed distance when distancePct is missing (demo whales)", () => {
    const demo = [
      { walletAddress: "D", symbol: "SOL", side: "long" as const, liquidation: 50 },
      { walletAddress: "E", symbol: "SOL", side: "long" as const, liquidation: 58 },
    ];
    // Mark 60: D is 16.7% away, E is 3.3% away — E is closest.
    expect(closestWhale(demo, 60)?.walletAddress).toBe("E");
  });
});

describe("buildWhaleBoard — demo board per symbol", () => {
  it("prices demo whales off the requested symbol's mark", () => {
    const board = buildWhaleBoard(47000, "phoenix-mark", "BTC");
    expect(board.whales.length).toBeGreaterThan(0);
    expect(board.whales.every((w) => w.symbol === "BTC")).toBe(true);
    expect(board.whales.every((w) => w.entry === 47000)).toBe(true);
    expect(board.markNote).toMatch(/BTC/);
  });

  it("defaults to SOL when no symbol is given", () => {
    const board = buildWhaleBoard(60, "phoenix-mark");
    expect(board.whales.every((w) => w.symbol === "SOL")).toBe(true);
    expect(board.markNote).toMatch(/SOL/);
  });

  it("returns no whales without a mark", () => {
    expect(buildWhaleBoard(null, "phoenix-mark", "BTC").whales).toEqual([]);
  });
});
