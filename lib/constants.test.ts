import { describe, expect, it } from "vitest";
import {
  BETTABLE_SYMBOLS,
  SYMBOL_FEEDS,
  feedLabelFor,
  isBettableSymbol,
  proSymbolFor,
} from "./constants";

describe("symbol feeds (Pyth)", () => {
  it("covers SOL, BTC, ETH and nothing else", () => {
    expect([...BETTABLE_SYMBOLS]).toEqual(["SOL", "BTC", "ETH"]);
    expect(Object.keys(SYMBOL_FEEDS).sort()).toEqual(["BTC", "ETH", "SOL"]);
  });

  it("feed ids match Pyth's published ids", () => {
    // docs.pyth.network/llms-price-feeds-core.txt, "Popular Feed IDs".
    expect(SYMBOL_FEEDS.SOL.feedId).toBe("0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d");
    expect(SYMBOL_FEEDS.BTC.feedId).toBe("0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43");
    expect(SYMBOL_FEEDS.ETH.feedId).toBe("0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace");
  });

  it("push accounts are the verified devnet shard-0 PDAs", () => {
    // SOL derivation reproduces the known account exactly; BTC/ETH were
    // verified live on devnet 2026-12-08 (right feed id, 0s-old publish).
    expect(SYMBOL_FEEDS.SOL.pushAccount).toBe("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
    expect(SYMBOL_FEEDS.BTC.pushAccount).toBe("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo");
    expect(SYMBOL_FEEDS.ETH.pushAccount).toBe("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC");
  });

  it("proSymbolFor maps market symbols to Pyth Pro History symbols", () => {
    expect(proSymbolFor("SOL")).toBe("Crypto.SOL/USD");
    expect(proSymbolFor("BTC")).toBe("Crypto.BTC/USD");
    expect(proSymbolFor("ETH")).toBe("Crypto.ETH/USD");
    expect(proSymbolFor("DOGE")).toBe("Crypto.SOL/USD"); // unknown -> SOL
  });

  it("feedLabelFor maps market symbols to display labels", () => {
    expect(feedLabelFor("SOL")).toBe("SOL/USD");
    expect(feedLabelFor("BTC")).toBe("BTC/USD");
    expect(feedLabelFor("ETH")).toBe("ETH/USD");
    expect(feedLabelFor("DOGE")).toBe("SOL/USD"); // unknown -> SOL/USD
  });

  it("isBettableSymbol accepts only SOL, BTC, ETH", () => {
    expect(isBettableSymbol("SOL")).toBe(true);
    expect(isBettableSymbol("BTC")).toBe(true);
    expect(isBettableSymbol("ETH")).toBe(true);
    expect(isBettableSymbol("sol")).toBe(false); // case-sensitive; callers uppercase first
    expect(isBettableSymbol("DOGE")).toBe(false);
    expect(isBettableSymbol("")).toBe(false);
  });
});
