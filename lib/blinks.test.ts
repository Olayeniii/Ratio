import { describe, expect, it } from "vitest";
import {
  BLINK_AMOUNTS,
  blinkActionUrl,
  blinkClosedReason,
  buildBlinkMetadata,
  dialToUrl,
  parseBlinkParams,
} from "./blinks";
import { PROVEN_MARKET_RECORD, type MarketMeta } from "./markets";

/** Open-market fixture: the proven record, un-resolved with a future deadline. */
function openMarket(): MarketMeta {
  return {
    ...PROVEN_MARKET_RECORD,
    resolved: null,
    deadline: new Date(Date.now() + 3600_000).toISOString(),
  };
}

describe("parseBlinkParams", () => {
  it("accepts side + preset amount", () => {
    expect(parseBlinkParams(new URLSearchParams("side=yes&amount=25"))).toEqual({
      side: "yes",
      amount: 25,
    });
    expect(parseBlinkParams(new URLSearchParams("side=no&amount=100"))).toEqual({
      side: "no",
      amount: 100,
    });
  });

  it("defaults a missing amount to the 5 mUSDC demo bet", () => {
    expect(parseBlinkParams(new URLSearchParams("side=yes"))).toEqual({ side: "yes", amount: 5 });
  });

  it("rejects a missing or bogus side", () => {
    expect(() => parseBlinkParams(new URLSearchParams("amount=5"))).toThrow("side=yes");
    expect(() => parseBlinkParams(new URLSearchParams("side=maybe&amount=5"))).toThrow("side=yes");
  });

  it("rejects amounts outside 1–1000 mUSDC", () => {
    for (const amount of ["0", "-5", "1001", "abc"]) {
      expect(() => parseBlinkParams(new URLSearchParams(`side=yes&amount=${amount}`))).toThrow(
        "1–1000",
      );
    }
  });
});

describe("blinkClosedReason — open-market gating", () => {
  it("returns null for an open market", () => {
    expect(blinkClosedReason(openMarket())).toBeNull();
  });

  it("names the winner for a resolved market", () => {
    // The proven record resolved SURVIVE (NO).
    expect(blinkClosedReason(PROVEN_MARKET_RECORD)).toMatch(/resolved SURVIVE/);
    expect(
      blinkClosedReason({ ...openMarket(), resolved: { winner: "yes", txSignature: "x", price: 1, priceSource: "Pyth" } }),
    ).toMatch(/resolved REKT/);
  });

  it("flags an expired market", () => {
    expect(
      blinkClosedReason({ ...openMarket(), deadline: new Date(Date.now() - 1000).toISOString() }),
    ).toMatch(/deadline has passed/);
  });
});

describe("blinkActionUrl / dialToUrl", () => {
  it("builds the absolute action URL and the dial.to share link", () => {
    const action = blinkActionUrl("https://ratio.iyforge.xyz", PROVEN_MARKET_RECORD.marketId);
    expect(action).toBe(
      `https://ratio.iyforge.xyz/api/actions/market/${PROVEN_MARKET_RECORD.marketId}`,
    );
    expect(dialToUrl(action)).toBe(
      `https://dial.to/?action=solana-action:${encodeURIComponent(action)}`,
    );
  });
});

describe("buildBlinkMetadata", () => {
  it("returns spec-shaped metadata with preset + custom-amount actions", () => {
    const meta = openMarket();
    const m = buildBlinkMetadata("https://ratio.iyforge.xyz", meta);
    expect(m.icon).toBe("https://ratio.iyforge.xyz/apple-touch-icon.png");
    expect(m.title).toContain(meta.question);
    expect(m.description).toMatch(/devnet/);
    expect(m.label).toBe("Bet on this whale");
    // 3 presets per side + 1 custom-amount input per side.
    expect(m.links.actions).toHaveLength(8);
    for (const amount of BLINK_AMOUNTS) {
      expect(m.links.actions).toContainEqual({
        label: `REKT ${amount} mUSDC`,
        href: expect.stringContaining(`side=yes&amount=${amount}`),
      });
      expect(m.links.actions).toContainEqual({
        label: `SURVIVE ${amount} mUSDC`,
        href: expect.stringContaining(`side=no&amount=${amount}`),
      });
    }
    const custom = m.links.actions.filter((a) => a.parameters);
    expect(custom).toHaveLength(2);
    for (const a of custom) {
      // Spec template literal: the client substitutes the input value.
      expect(a.href).toContain("amount={amount}");
      expect(a.parameters).toEqual([
        { name: "amount", label: "mUSDC amount (1–1000)", required: true, type: "number" },
      ]);
    }
  });
});
