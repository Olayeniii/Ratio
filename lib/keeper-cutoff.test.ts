import { describe, expect, it } from "vitest";
import { evaluateWindowKeeper, keeperCutoffStatus, MANUAL_REVIEW_STATUS } from "./keeper";
import { PROVEN_MARKET_RECORD, type MarketMeta } from "./markets";

const deadline = new Date("2026-12-11T20:00:00Z");
const baseMarket: Pick<MarketMeta, "deadline" | "resolved" | "liquidation" | "side"> = {
  deadline: deadline.toISOString(),
  resolved: null,
  liquidation: 165,
  side: "long",
};
// Incomplete path, no touch for a long (low stays above liquidation).
const incompleteNoTouch = { low: 170, high: 190, complete: false, source: "pyth-benchmarks-1m" };
const completeNoTouch = { ...incompleteNoTouch, complete: true };
const incompleteTouch = { low: 160, high: 190, complete: false, source: "pyth-benchmarks-1m" };

describe("keeper cutoff — unresolved, needs manual review", () => {
  it("before the deadline → no status, even with incomplete coverage", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T19:00:00Z"),
      path: incompleteNoTouch,
    });
    expect(s.needsManualReview).toBe(false);
    expect(s.status).toBeNull();
  });

  it("within 15 min past the deadline with incomplete coverage → no status yet (still retrying)", () => {
    for (const now of ["2026-12-11T20:00:00Z", "2026-12-11T20:14:00Z", "2026-12-11T20:14:59Z"]) {
      const s = keeperCutoffStatus({ market: baseMarket, now: new Date(now), path: incompleteNoTouch });
      expect(s.needsManualReview).toBe(false);
    }
    // And the keeper itself still refuses at that point.
    const d = evaluateWindowKeeper({
      now: new Date("2026-12-11T20:14:00Z"),
      deadline,
      liquidation: 165,
      side: "long",
      path: incompleteNoTouch,
    });
    expect(d.canResolve).toBe(false);
  });

  it("at exactly 15 min past the deadline with incomplete coverage → manual review", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T20:15:00Z"),
      path: incompleteNoTouch,
    });
    expect(s.needsManualReview).toBe(true);
    expect(s.status).toBe(MANUAL_REVIEW_STATUS);
    expect(s.status).toBe("unresolved, needs manual review");
    expect(s.reason).toMatch(/incomplete/);
  });

  it("15+ min past the deadline with incomplete coverage → manual review", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T21:00:00Z"),
      path: incompleteNoTouch,
    });
    expect(s.needsManualReview).toBe(true);
    expect(s.status).toBe("unresolved, needs manual review");
    expect(s.reason).toMatch(/15 minutes past the deadline/);
  });

  it("15+ min past the deadline with no path at all → manual review (unavailable = incomplete)", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T21:00:00Z"),
      path: null,
    });
    expect(s.needsManualReview).toBe(true);
    expect(s.reason).toMatch(/unavailable/);
  });

  it("resolved market → never shows it, even far past the deadline", () => {
    const s = keeperCutoffStatus({
      market: { ...baseMarket, resolved: { winner: "no", txSignature: "x", price: 170, priceSource: "pyth" } },
      now: new Date("2026-12-12T20:00:00Z"),
      path: incompleteNoTouch,
    });
    expect(s.needsManualReview).toBe(false);
  });

  it("PROVEN_MARKET_RECORD (resolved SURVIVE) → never shows it", () => {
    const s = keeperCutoffStatus({
      market: PROVEN_MARKET_RECORD,
      now: new Date("2026-12-12T20:00:00Z"),
      path: incompleteNoTouch,
    });
    expect(PROVEN_MARKET_RECORD.resolved?.winner).toBe("no");
    expect(s.needsManualReview).toBe(false);
    expect(s.status).toBeNull();
  });

  it("complete coverage → no cutoff; resolve proceeds normally (SURVIVE)", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T21:00:00Z"),
      path: completeNoTouch,
    });
    expect(s.needsManualReview).toBe(false);
    const d = evaluateWindowKeeper({
      now: new Date("2026-12-11T21:00:00Z"),
      deadline,
      liquidation: 165,
      side: "long",
      path: completeNoTouch,
    });
    expect(d.canResolve).toBe(true);
    expect(d.winner).toBe("no");
  });

  it("touch on an incomplete path → no cutoff; resolve proceeds normally (REKT)", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T21:00:00Z"),
      path: incompleteTouch,
    });
    expect(s.needsManualReview).toBe(false);
    const d = evaluateWindowKeeper({
      now: new Date("2026-12-11T21:00:00Z"),
      deadline,
      liquidation: 165,
      side: "long",
      path: incompleteTouch,
    });
    expect(d.canResolve).toBe(true);
    expect(d.winner).toBe("yes");
  });

  it("pre-deadline push touch → no cutoff (keeper would resolve REKT)", () => {
    const s = keeperCutoffStatus({
      market: baseMarket,
      now: new Date("2026-12-11T21:00:00Z"),
      path: incompleteNoTouch,
      push: { price: 160, publishTime: new Date("2026-12-11T19:59:30Z"), source: "pyth-push-devnet" },
    });
    expect(s.needsManualReview).toBe(false);
  });
});
