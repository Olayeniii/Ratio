import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MarketAccount } from "@pm-amm/sdk";
import { phi } from "@pm-amm/sdk/math";
import {
  ammLiquidity,
  buildCurve,
  CURVE_SIZES_USDC,
  formatCents,
  isOpenMarket,
  pickDefaultMarket,
} from "./amm";
import { PROVEN_MARKET_RECORD, type MarketMeta } from "./markets";
import { marketState, priceAfterSwap, quoteSwap } from "./pm-amm-helpers";
import AmmPage from "../app/tools/amm/page";
import AmmExplorer from "../components/AmmExplorer";

/**
 * Market Maker View (/tools/amm): the slippage math is the real pm-AMM
 * curve — priceAfterSwap shares marketState, the 2% fee and the internal
 * xFromY/yFromX with quoteSwap, so the simulator and the trade path can
 * never disagree. These tests pin that: direction, monotonicity, fee,
 * and the closed-market throw, plus the curve/liquidity shaping and the
 * page render.
 */

// ---- fake on-chain market account ---------------------------------------
// Q64.64: raw integer units sit at value << 48. i80f48ToNumber accepts a
// bigint, so reserves/lZero are exact. endTs/lastAccrualTs only need
// .toNumber() for marketState.
const toI80 = (n: number) => BigInt(Math.round(n)) << 48n;
const bn = (n: number) => ({ toNumber: () => n });

function makeAccount(
  overrides: Partial<{
    endTs: number;
    lastAccrualTs: number;
    lZero: number;
    reserveYes: number;
    reserveNo: number;
    winningSide: number;
    resolved: boolean;
  }> = {},
): MarketAccount {
  const now = Math.floor(Date.now() / 1000);
  // On-curve seed at 50/50: at u = 0 the curve gives
  // x = y = L·φ(0), with L = lZero·√(endTs − now). A real on-chain
  // market always satisfies this; arbitrary reserves do not, and
  // priceAfterSwap (which re-derives x from y on the curve) would
  // then disagree with marketState's (y−x)/L price. 3600 s duration
  // so a 1 s tick between fixture and call cannot move the price.
  const lZero = overrides.lZero ?? 5_000_000;
  const endTs = overrides.endTs ?? now + 3600;
  const onCurve =
    endTs > now ? Math.round(lZero * Math.sqrt(endTs - now) * phi(0)) : 50_000_000;
  const a = {
    endTs: bn(endTs),
    lastAccrualTs: bn(overrides.lastAccrualTs ?? now),
    lZero: toI80(lZero),
    reserveYes: toI80(overrides.reserveYes ?? onCurve),
    reserveNo: toI80(overrides.reserveNo ?? onCurve),
    winningSide: overrides.winningSide ?? 0,
    resolved: overrides.resolved ?? false,
  };
  return a as unknown as MarketAccount;
}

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

describe("priceAfterSwap (same curve as quoteSwap)", () => {
  it("starts at 50¢ on a freshly seeded 50/50 market", () => {
    const m = makeAccount();
    expect(marketState(m).price).toBeCloseTo(0.5, 6);
    expect(priceAfterSwap(m, "usdcToYes", 0).priceYes).toBeCloseTo(0.5, 6);
    expect(priceAfterSwap(m, "usdcToNo", 0).priceYes).toBeCloseTo(0.5, 6);
  });

  it("a REKT bet pushes the REKT price up, a SURVIVE bet pushes it down", () => {
    const m = makeAccount();
    const rekt = priceAfterSwap(m, "usdcToYes", 100_000_000);
    const survive = priceAfterSwap(m, "usdcToNo", 100_000_000);
    expect(rekt.priceYes).toBeGreaterThan(0.5);
    expect(rekt.priceYes).toBeLessThan(0.9);
    expect(survive.priceYes).toBeLessThan(0.5);
    expect(survive.priceYes).toBeGreaterThan(0.1);
    // Symmetric seed, symmetric move.
    expect(rekt.priceYes).toBeCloseTo(1 - survive.priceYes, 6);
  });

  it("bigger bets move the price further (monotonic slippage)", () => {
    const m = makeAccount();
    const p25 = priceAfterSwap(m, "usdcToYes", 25_000_000).priceYes;
    const p100 = priceAfterSwap(m, "usdcToYes", 100_000_000).priceYes;
    const p400 = priceAfterSwap(m, "usdcToYes", 400_000_000).priceYes;
    expect(p25).toBeGreaterThan(0.5);
    expect(p100).toBeGreaterThan(p25);
    expect(p400).toBeGreaterThan(p100);
    expect(p400).toBeLessThan(1);
  });

  it("agrees with quoteSwap on output and the 2% fee", () => {
    const m = makeAccount();
    const q = quoteSwap(m, "usdcToYes", 100_000_000);
    const after = priceAfterSwap(m, "usdcToYes", 100_000_000);
    expect(after.out).toBe(q.out);
    expect(after.fee).toBe(q.fee);
    expect(after.fee).toBe(2_000_000); // 2% of 100 mUSDC, raw units
    expect(after.out).toBeGreaterThan(0);
  });

  it("throws on a resolved or expired market, like quoteSwap", () => {
    const resolved = makeAccount({ resolved: true, winningSide: 2 });
    expect(() => priceAfterSwap(resolved, "usdcToYes", 100_000_000)).toThrow(/resolved or expired/);
    const expired = makeAccount({ endTs: Math.floor(Date.now() / 1000) - 10 });
    expect(() => priceAfterSwap(expired, "usdcToNo", 100_000_000)).toThrow(/resolved or expired/);
  });
});

describe("buildCurve", () => {
  it("samples the configured sizes, starting at the price now", () => {
    const m = makeAccount();
    const curve = buildCurve(m);
    expect(curve.map((c) => c.sizeUsdc)).toEqual([...CURVE_SIZES_USDC]);
    expect(curve[0].rektPrice).toBeCloseTo(0.5, 6);
    expect(curve[0].survivePrice).toBeCloseTo(0.5, 6);
  });

  it("REKT prices rise and SURVIVE prices fall with size, inside [0, 1]", () => {
    const m = makeAccount();
    const curve = buildCurve(m);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i].rektPrice).toBeGreaterThan(curve[i - 1].rektPrice);
      expect(curve[i].survivePrice).toBeLessThan(curve[i - 1].survivePrice);
    }
    for (const c of curve) {
      expect(c.rektPrice).toBeGreaterThanOrEqual(0);
      expect(c.rektPrice).toBeLessThanOrEqual(1);
      expect(c.survivePrice).toBeGreaterThanOrEqual(0);
      expect(c.survivePrice).toBeLessThanOrEqual(1);
    }
  });

  it("throws on a resolved market — no curve for a closed market", () => {
    expect(() => buildCurve(makeAccount({ resolved: true, winningSide: 1 }))).toThrow(/resolved or expired/);
  });
});

describe("ammLiquidity", () => {
  it("reads the pool from live reserves and volume from the record", () => {
    const m = makeAccount();
    const meta = makeMeta({ marketId: "m1", volumeUsdc: 10, trades: 2 });
    const liq = ammLiquidity(marketState(m), meta);
    expect(liq.seedUsdc).toBe(50);
    // On-curve 50/50 seed: both reserves equal, pool is their sum.
    expect(liq.reserveYesUsdc).toBeCloseTo(liq.reserveNoUsdc, 6);
    expect(liq.poolUsdc).toBeCloseTo(2 * liq.reserveYesUsdc, 6);
    expect(liq.poolUsdc).toBeGreaterThan(100);
    expect(liq.volumeUsdc).toBe(10);
    expect(liq.trades).toBe(2);
  });
});

describe("formatCents", () => {
  it("formats prices as cents", () => {
    expect(formatCents(0.5)).toBe("50¢");
    expect(formatCents(0)).toBe("0¢");
    expect(formatCents(1)).toBe("100¢");
    expect(formatCents(0.523)).toBe("52¢");
  });
});

describe("pickDefaultMarket", () => {
  it("prefers the first open market over the proven record", () => {
    const open = makeMeta({ marketId: "open1", deadline: "2027-01-01T00:00:00.000Z" });
    expect(pickDefaultMarket([PROVEN_MARKET_RECORD, open], new Date("2026-12-08T00:00:00.000Z"))).toBe(open);
  });

  it("falls back to the first market when nothing is open", () => {
    expect(
      pickDefaultMarket([PROVEN_MARKET_RECORD], new Date("2026-12-08T00:00:00.000Z")),
    ).toBe(PROVEN_MARKET_RECORD);
  });

  it("returns null when there are no markets", () => {
    expect(pickDefaultMarket([])).toBeNull();
  });

  it("treats a resolved market as not open", () => {
    const resolved = makeMeta({
      marketId: "r1",
      deadline: "2027-01-01T00:00:00.000Z",
      resolved: { winner: "no", txSignature: "s", price: 61, priceSource: "Pyth push SOL/USD" },
    });
    expect(isOpenMarket(resolved, new Date("2026-12-08T00:00:00.000Z"))).toBe(false);
  });
});

describe("AmmPage", () => {
  it("renders the intro, the proven market picker and its question", async () => {
    const html = renderToStaticMarkup(await AmmPage());
    expect(html).toContain("Every Ratio market is seeded and priced by our own pm-AMM.");
    expect(html).toContain("The market");
    expect(html).toContain("maker.");
    expect(html).toContain("Will J7cQ…NbrH get REKT by 19:25?");
    expect(html).toContain("SOL · J7cQ…NbrH");
    expect(html).toContain("Closed");
  });

  it("shows a designed empty state when there are no markets", () => {
    const html = renderToStaticMarkup(<AmmExplorer markets={[]} defaultId={null} />);
    expect(html).toContain("No markets yet.");
    expect(html).toContain("When the next whale market opens");
  });
});
