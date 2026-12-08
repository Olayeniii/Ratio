import { describe, expect, it } from "vitest";
import {
  bucketLiqLevels,
  bucketPrice,
  buildMapRows,
  liqMapState,
  solMapWhales,
  type MapWhale,
} from "./liq-map";

function whale(over: Partial<MapWhale> & { liquidation: number; sizeUsd: number }): MapWhale {
  return { symbol: "SOL", side: "long", demo: false, ...over };
}

describe("bucketPrice", () => {
  it("rounds to the nearest $2", () => {
    expect(bucketPrice(141.4)).toBe(142);
    expect(bucketPrice(140.9)).toBe(140);
    expect(bucketPrice(141)).toBe(142);
    expect(bucketPrice(140)).toBe(140);
  });
});

describe("bucketLiqLevels", () => {
  it("sums sizes correctly per level, split by side", () => {
    const levels = bucketLiqLevels([
      whale({ liquidation: 141.4, sizeUsd: 500_000, side: "long" }),
      whale({ liquidation: 142.4, sizeUsd: 300_000, side: "long" }),
      whale({ liquidation: 141.8, sizeUsd: 200_000, side: "short" }),
      whale({ liquidation: 150.1, sizeUsd: 100_000, side: "short" }),
    ]);
    // 141.4, 142.4 and 141.8 all round to the $142 bucket.
    expect(levels).toHaveLength(2);
    const first = levels[0];
    expect(first.price).toBe(142);
    expect(first.totalUsd).toBe(1_000_000);
    expect(first.longUsd).toBe(800_000);
    expect(first.shortUsd).toBe(200_000);
    expect(first.whales).toBe(3);
    expect(levels[1].price).toBe(150);
    expect(levels[1].totalUsd).toBe(100_000);
    expect(levels[1].shortUsd).toBe(100_000);
  });

  it("orders levels ascending by price", () => {
    const levels = bucketLiqLevels([
      whale({ liquidation: 160, sizeUsd: 1 }),
      whale({ liquidation: 120, sizeUsd: 1 }),
      whale({ liquidation: 140, sizeUsd: 1 }),
    ]);
    expect(levels.map((l) => l.price)).toEqual([120, 140, 160]);
  });

  it("drops BTC/ETH rows — they are a different price scale", () => {
    const levels = bucketLiqLevels([
      whale({ liquidation: 140, sizeUsd: 100_000 }),
      whale({ symbol: "BTC", liquidation: 40_914, sizeUsd: 5_000_000 }),
      whale({ symbol: "ETH", liquidation: 3_200, sizeUsd: 2_000_000 }),
    ]);
    expect(levels).toHaveLength(1);
    expect(levels[0].price).toBe(140);
    expect(solMapWhales([
      whale({ symbol: "BTC", liquidation: 40_914, sizeUsd: 1 }),
    ])).toHaveLength(0);
  });

  it("flags a level rekt when every whale in it is past liquidation at the mark", () => {
    // Long liquidating at $150 with the mark at $148 is already rekt.
    const levels = bucketLiqLevels(
      [
        whale({ liquidation: 150, sizeUsd: 100_000, side: "long" }),
        whale({ liquidation: 130, sizeUsd: 100_000, side: "long" }),
      ],
      148,
    );
    expect(levels.find((l) => l.price === 150)?.rekt).toBe(true);
    expect(levels.find((l) => l.price === 130)?.rekt).toBe(false);
  });
});

describe("buildMapRows", () => {
  const levels = bucketLiqLevels([
    whale({ liquidation: 130, sizeUsd: 100_000, side: "long" }),
    whale({ liquidation: 140, sizeUsd: 200_000, side: "long" }),
    whale({ liquidation: 160, sizeUsd: 300_000, side: "short" }),
    whale({ liquidation: 170, sizeUsd: 400_000, side: "short" }),
  ]);

  it("puts long levels below the mark and short levels above it", () => {
    const rows = buildMapRows(levels, 150);
    const markIdx = rows.findIndex((r) => r.kind === "mark");
    expect(markIdx).toBe(2);
    const below = rows.slice(0, markIdx);
    const above = rows.slice(markIdx + 1);
    expect(below.every((r) => r.kind === "level" && r.level.price < 150)).toBe(true);
    expect(above.every((r) => r.kind === "level" && r.level.price > 150)).toBe(true);
    expect(below.every((r) => r.kind === "level" && r.level.longUsd > 0)).toBe(true);
    expect(above.every((r) => r.kind === "level" && r.level.shortUsd > 0)).toBe(true);
  });

  it("the mark line uses the live mark price, not a rounded level", () => {
    const rows = buildMapRows(levels, 148.37);
    const markRow = rows.find((r) => r.kind === "mark");
    expect(markRow).toEqual({ kind: "mark", price: 148.37 });
  });

  it("puts the mark line last when every level is below the mark", () => {
    const rows = buildMapRows(levels, 200);
    expect(rows[rows.length - 1]).toEqual({ kind: "mark", price: 200 });
  });

  it("puts the mark line first when every level is above the mark", () => {
    const rows = buildMapRows(levels, 100);
    expect(rows[0]).toEqual({ kind: "mark", price: 100 });
  });
});

describe("liqMapState", () => {
  const live = (over: Record<string, unknown> = {}) => ({
    source: "phoenix-live",
    markPrice: 150,
    whales: [whale({ liquidation: 140, sizeUsd: 100_000 })],
    ...over,
  });

  it("loading before any board arrives", () => {
    expect(liqMapState(null)).toBe("loading");
  });

  it("scanning while the real hunt is still running — never the demo placeholder", () => {
    expect(liqMapState(live({ huntStatus: "scanning", source: "demo" }))).toBe("scanning");
  });

  it("empty when the board has no SOL whales, or no mark price", () => {
    expect(liqMapState(live({ whales: [] }))).toBe("empty");
    expect(liqMapState(live({ markPrice: null, whales: [] }))).toBe("empty");
    expect(liqMapState(live({ markPrice: null }))).toBe("empty");
    // BTC/ETH-only board is empty for the SOL map.
    expect(
      liqMapState(live({ whales: [whale({ symbol: "BTC", liquidation: 40_914, sizeUsd: 1 })] })),
    ).toBe("empty");
  });

  it("demo when the hunt ran but found nothing rankable", () => {
    expect(liqMapState(live({ source: "demo" }))).toBe("demo");
  });

  it("ready for a live board with SOL whales", () => {
    expect(liqMapState(live())).toBe("ready");
    expect(liqMapState(live({ source: "multi-venue-live" }))).toBe("ready");
  });
});
