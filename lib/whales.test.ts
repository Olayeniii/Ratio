import { describe, expect, it } from "vitest";
import { buildWhaleBoard, closestWhale } from "./whales";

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
