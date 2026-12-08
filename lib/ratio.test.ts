import { describe, expect, it } from "vitest";
import {
  claimIfWins,
  distancePct,
  distanceText,
  distanceToLiquidation,
  isLiquidated,
  isValidSolanaAddress,
  liquidationPrice,
  nextFriday8pmUTC,
  truncAddress,
} from "./liquidation";
import { evaluateKeeper } from "./keeper";
import { decodePriceUpdateV2, isFreshPushPrice, pushPrice } from "./pyth";
import type { Connection } from "@solana/web3.js";
import { onChainName, whaleMarketName } from "./markets";
import { buildRealBoard, buildWhaleBoard, closestSolWhale, takeTopWhales, type LiveWhale } from "./whales";
import { decodeJupiterPosition, jupiterLiquidationPrice } from "./jupiter";
import { deriveLeverage, extractAuthority, orderBoardWhales, prioritizeFills, prioritizeFillsBySymbol, rankPositions, sortBoardWhales } from "./phoenix";
import { buildPositionParams, dataAgeLabel, footerCopy, isBoardStale, parsePositionParams, pluralize, snapshotLabel, tickChange, type PositionSnapshot } from "./position";

describe("liquidation math", () => {
  it("long liquidates BELOW entry (the v1 spec example was inverted)", () => {
    const liq = liquidationPrice(180, 20, "long");
    expect(liq).toBeLessThan(180);
    expect(liq).toBeCloseTo(180 * (1 - 0.9 / 20), 6); // $171.90
  });

  it("short liquidates ABOVE entry", () => {
    const liq = liquidationPrice(180, 20, "short");
    expect(liq).toBeGreaterThan(180);
    expect(liq).toBeCloseTo(180 * (1 + 0.9 / 20), 6);
  });

  it("higher leverage = liquidation closer to entry", () => {
    expect(liquidationPrice(100, 50, "long")).toBeGreaterThan(liquidationPrice(100, 5, "long"));
    expect(liquidationPrice(100, 50, "short")).toBeLessThan(liquidationPrice(100, 5, "short"));
  });

  it("distance to liquidation for a long is (mark - liq) / mark", () => {
    expect(distanceToLiquidation(180, 165, "long")).toBeCloseTo(15 / 180, 6);
    expect(distanceToLiquidation(165, 165, "long")).toBe(0);
    expect(distanceToLiquidation(160, 165, "long")).toBeLessThan(0); // already rekt
  });

  it("distance to liquidation for a short is (liq - mark) / mark", () => {
    expect(distanceToLiquidation(180, 195, "short")).toBeCloseTo(15 / 180, 6);
    expect(distanceToLiquidation(195, 195, "short")).toBe(0);
    expect(distanceToLiquidation(200, 195, "short")).toBeLessThan(0);
  });

  it("distancePct clamps to 0..100", () => {
    expect(distancePct(160, 165, "long")).toBe(0);
    expect(distancePct(180, 165, "long")).toBeCloseTo(8.333, 2);
    expect(distancePct(10000, 165, "long")).toBeCloseTo(98.35, 2);
    expect(distancePct(1, 165, "short")).toBe(100); // 16,400% raw, clamped
  });

  it("isLiquidated uses the right side of the price", () => {
    expect(isLiquidated(165, 165, "long")).toBe(true);
    expect(isLiquidated(166, 165, "long")).toBe(false);
    expect(isLiquidated(195, 195, "short")).toBe(true);
    expect(isLiquidated(194, 195, "short")).toBe(false);
  });

  it("rejects bad inputs", () => {
    expect(() => liquidationPrice(0, 20, "long")).toThrow();
    expect(() => liquidationPrice(180, 0, "long")).toThrow();
    expect(() => distanceToLiquidation(0, 165, "long")).toThrow();
  });

  it("distance sentence is side-aware (a short liquidates ABOVE)", () => {
    expect(distanceText(0.038, "short")).toMatch(/below the liquidation price/);
    expect(distanceText(0.045, "long")).toMatch(/above the liquidation price/);
    expect(distanceText(0, "long")).toMatch(/already rekt/);
    expect(distanceText(-0.01, "short")).toMatch(/already rekt/);
    expect(distanceText(null, "long")).toMatch(/Waiting/);
  });
});

describe("keeper evaluation (whale liquidation)", () => {
  const base = {
    deadline: new Date("2026-12-11T20:00:00Z"),
    liquidation: 165,
    side: "long" as const,
    priceSource: "pyth-push-devnet",
  };

  it("refuses before the deadline", () => {
    const d = evaluateKeeper({ ...base, now: new Date("2026-12-11T19:00:00Z"), price: 100, priceAgeSecs: 5 });
    expect(d.canResolve).toBe(false);
    expect(d.winner).toBeNull();
    expect(d.reason).toMatch(/Deadline not reached/);
  });

  it("resolves REKT when a long's mark is at/below liquidation", () => {
    const d = evaluateKeeper({ ...base, now: new Date("2026-12-11T20:00:01Z"), price: 165, priceAgeSecs: 5 });
    expect(d.canResolve).toBe(true);
    expect(d.winner).toBe("yes");
    const below = evaluateKeeper({ ...base, now: new Date("2026-12-11T20:00:01Z"), price: 120, priceAgeSecs: 5 });
    expect(below.winner).toBe("yes");
  });

  it("resolves SURVIVE when a long's mark stays above liquidation", () => {
    const d = evaluateKeeper({ ...base, now: new Date("2026-12-11T20:00:01Z"), price: 180, priceAgeSecs: 5 });
    expect(d.canResolve).toBe(true);
    expect(d.winner).toBe("no");
  });

  it("short side is mirrored: REKT when mark >= liquidation", () => {
    const d = evaluateKeeper({
      ...base,
      side: "short",
      liquidation: 195,
      now: new Date("2026-12-11T20:00:01Z"),
      price: 200,
      priceAgeSecs: 5,
    });
    expect(d.winner).toBe("yes");
    const ok = evaluateKeeper({
      ...base,
      side: "short",
      liquidation: 195,
      now: new Date("2026-12-11T20:00:01Z"),
      price: 180,
      priceAgeSecs: 5,
    });
    expect(ok.winner).toBe("no");
  });

  it("refuses with no price", () => {
    const d = evaluateKeeper({ ...base, now: new Date("2026-12-11T20:00:01Z"), price: null, priceAgeSecs: null });
    expect(d.canResolve).toBe(false);
    expect(d.reason).toMatch(/No settlement price/);
  });

  it("refuses a stale price (>60s)", () => {
    const d = evaluateKeeper({ ...base, now: new Date("2026-12-11T20:00:01Z"), price: 100, priceAgeSecs: 61 });
    expect(d.canResolve).toBe(false);
    expect(d.reason).toMatch(/stale/);
  });

  it("refuses with no liquidation price", () => {
    const d = evaluateKeeper({ ...base, liquidation: null, now: new Date("2026-12-11T20:00:01Z"), price: 100, priceAgeSecs: 5 });
    expect(d.canResolve).toBe(false);
    expect(d.reason).toMatch(/liquidation price/);
  });
});

describe("payout recomputation", () => {
  it("winning shares redeem at 1 mUSDC each; losing shares pay 0", () => {
    expect(claimIfWins(4_800_000, "yes", "yes")).toBeCloseTo(4.8, 6);
    expect(claimIfWins(4_800_000, "no", "yes")).toBe(0);
    expect(claimIfWins(5_100_000, "no", "no")).toBeCloseTo(5.1, 6);
  });
});

describe("address validation", () => {
  it("accepts real base58 32-byte addresses", () => {
    expect(isValidSolanaAddress("ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH")).toBe(true);
    expect(isValidSolanaAddress("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y")).toBe(true);
  });

  it("rejects junk", () => {
    expect(isValidSolanaAddress("")).toBe(false);
    expect(isValidSolanaAddress("not an address")).toBe(false);
    expect(isValidSolanaAddress("0x1234")).toBe(false);
    expect(isValidSolanaAddress("ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFyts0")).toBe(false); // '0' is not base58
    expect(isValidSolanaAddress("ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH ")).toBe(false);
  });

  it("truncates addresses for display", () => {
    expect(truncAddress("ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH")).toBe("ER69…ytsH");
  });
});

describe("Pyth push PriceUpdateV2 decoding", () => {
  // Real devnet account bytes for 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE,
  // captured 2026-12-07 14:35 UTC: feed SOL/USD, price $60.29504641, publish 1796654104.
  const b64 =
    "IvEjY51+9M1gMUcENA3t3zcf1CRyFI8kjp0abRpesqw6zYt/1dayQwHvDYtv2izrpB2hXUCV0do5Kg0vjtDGx7wPTPrIwoC1bYHwYmcBAAAAb18ZAAAAAAD4////GMQWawAAAAAXxBZrAAAAAMBJVmwBAAAAsPgTAAAAAAD1sZ4fAAAAAAA=";

  it("decodes feed id, price and publish time", () => {
    const d = decodePriceUpdateV2(Buffer.from(b64, "base64"));
    expect(d).not.toBeNull();
    expect(d!.feedId).toBe("0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d");
    expect(d!.price).toBeCloseTo(60.29504641, 6);
    expect(d!.publishTime).toBe(1796654104);
  });

  it("rejects short buffers", () => {
    expect(decodePriceUpdateV2(Buffer.alloc(10))).toBeNull();
  });

  it("freshness gate is 60s", () => {
    const now = 1796654110;
    expect(isFreshPushPrice(1796654104, now)).toBe(true);
    expect(isFreshPushPrice(1796654049, now)).toBe(false); // 61s old
    expect(isFreshPushPrice(0, now)).toBe(false);
  });

  // Fallback tests (added 2026-12-07, live /api/price 503s): pushPrice tries
  // the given connection first, then a fallback connection, on the SAME
  // account with the SAME 60s gate. Mock connections stand in for the RPCs
  // — no live network in these tests.
  function freshBlob(nowSec: number): Buffer {
    // Patch publish_time (i64 at offset 93 in the PriceUpdateV2 layout)
    // of the captured account bytes to `nowSec`.
    const buf = Buffer.from(b64, "base64");
    buf.writeBigInt64LE(BigInt(nowSec), 93);
    return buf;
  }
  function mockConn(data: Buffer | Error) {
    let calls = 0;
    const conn = {
      getAccountInfo: async () => {
        calls++;
        if (data instanceof Error) throw data;
        return { data };
      },
      calls: () => calls,
    };
    return conn as unknown as Connection & { calls: () => number };
  }

  it("primary fresh → returns the price, fallback never consulted", async () => {
    const now = Math.floor(Date.now() / 1000);
    const primary = mockConn(freshBlob(now));
    const fallback = mockConn(freshBlob(now));
    const p = await pushPrice(primary, "SOL", fallback);
    expect(p).not.toBeNull();
    expect(p!.price).toBeCloseTo(60.29504641, 6);
    expect(p!.source).toBe("pyth-push-devnet");
    expect(fallback.calls()).toBe(0);
  });

  it("primary throws → falls back to the fallback connection", async () => {
    const now = Math.floor(Date.now() / 1000);
    const primary = mockConn(new Error("fetch failed"));
    const fallback = mockConn(freshBlob(now));
    const p = await pushPrice(primary, "SOL", fallback);
    expect(p).not.toBeNull();
    expect(p!.price).toBeCloseTo(60.29504641, 6);
    expect(fallback.calls()).toBe(1);
  });

  it("primary stale → falls back and still returns a fresh price", async () => {
    const now = Math.floor(Date.now() / 1000);
    const primary = mockConn(freshBlob(now - 120)); // 120s old
    const fallback = mockConn(freshBlob(now));
    const p = await pushPrice(primary, "SOL", fallback);
    expect(p).not.toBeNull();
    expect(p!.ageSecs).toBeLessThanOrEqual(60);
  });

  it("both endpoints fail → null (honest 503, never a fabricated price)", async () => {
    const primary = mockConn(new Error("fetch failed"));
    const fallback = mockConn(new Error("fetch failed"));
    const p = await pushPrice(primary, "SOL", fallback);
    expect(p).toBeNull();
  });
});

describe("market naming", () => {
  it("on-chain name fits 64 bytes", () => {
    const long = "REKT? ER69…ytsH by Friday 8pm UTC — will this whale get liquidated before the deadline hits and the market resolves on Pyth?";
    expect(Buffer.from(onChainName(long), "utf8").length).toBeLessThanOrEqual(64);
  });

  it("whale market name fits 64 bytes and names the wallet + deadline", () => {
    const name = whaleMarketName("ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH", new Date("2026-12-11T20:00:00Z"));
    expect(Buffer.from(name, "utf8").length).toBeLessThanOrEqual(64);
    expect(name).toMatch(/ER69…ytsH/);
    expect(name).toMatch(/Fri 8pm UTC/);
  });
});

describe("deadline helpers", () => {
  it("next Friday 8pm UTC is a Friday at 20:00 UTC in the future", () => {
    const d = nextFriday8pmUTC(new Date("2026-12-07T15:00:00Z")); // Monday
    expect(d.getUTCDay()).toBe(5);
    expect(d.getUTCHours()).toBe(20);
    expect(d.getTime()).toBeGreaterThan(new Date("2026-12-07T15:00:00Z").getTime());
    expect(d.toISOString()).toBe("2026-12-11T20:00:00.000Z");
  });
});

describe("phoenix live-whale ranking", () => {
  // Real fixtures from the proof agent's live hunt, 2026-12-07 14:42 UTC,
  // mark SOL $60.84 (proof/PROOF.md §1c, whale-hunt-run2.log).
  const live = [
    { authority: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne", symbol: "SOL" as const, side: "short" as const, entry: 83.66, liquidation: 72.43, positionValueUsd: -203109.6, riskState: "healthy", riskTier: "safe", venue: "phoenix" as const, mark: 60.84 },
    { authority: "TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ", symbol: "SOL" as const, side: "short" as const, entry: 81.06, liquidation: 72.72, positionValueUsd: -199652.6, riskState: "healthy", riskTier: "safe", venue: "phoenix" as const, mark: 60.84 },
    { authority: "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH", symbol: "SOL" as const, side: "short" as const, entry: 60.97, liquidation: 504.63, positionValueUsd: -4159.63, riskState: "healthy", riskTier: "safe", venue: "phoenix" as const, mark: 60.84 },
  ];

  it("ranks the real hunt's whales closest to rekt first", () => {
    const ranked = rankPositions(live);
    expect(ranked.map((w) => w.authority.slice(0, 4))).toEqual(["EfMw", "TEY5", "J7cQ"]);
    expect(ranked[0].distancePct).toBeCloseTo(19.05, 1);
    expect(ranked[1].distancePct).toBeCloseTo(19.53, 1);
    expect(ranked[2].distancePct).toBeCloseTo(729.44, 0);
  });

  it("skips positions with no computable liquidation price (-1) and dust", () => {
    const ranked = rankPositions([
      ...live,
      { authority: "NoLiq11111111111111111111111111111111111111", symbol: "SOL" as const, side: "long" as const, entry: 60, liquidation: -1, positionValueUsd: 50000, riskState: null, riskTier: null, venue: "phoenix" as const, mark: 60.84 },
      { authority: "Dust1111111111111111111111111111111111111111", symbol: "SOL" as const, side: "long" as const, entry: 60, liquidation: 55, positionValueUsd: -2.43, riskState: null, riskTier: null, venue: "phoenix" as const, mark: 60.84 },
    ]);
    expect(ranked).toHaveLength(3);
  });

  it("derives leverage from entry/liquidation distance (estimate)", () => {
    // 20x long, entry 180 → liq ≈ 171.90 under the 0.9 factor.
    expect(deriveLeverage(180, 171.9, "long")).toBeCloseTo(20, 0);
    // Real short: entry 83.66, liq 72.43 (cross-margin liq below entry) → ~6.7x implied.
    expect(deriveLeverage(83.66, 72.43, "short")).toBeCloseTo(6.7, 0);
    expect(deriveLeverage(60, 60, "long")).toBe(1);
  });

  it("prioritises fills by trade size, biggest first, deduped by signature", () => {
    const ranked = prioritizeFills(
      [
        { transactionSignature: "dust1", instructionType: "PlaceMarketOrder", quoteQty: "-199.5" },
        { transactionSignature: "big1", instructionType: "PlaceMarketOrder", quoteQty: "-176362.0" },
        { transactionSignature: "big1", instructionType: "PlaceMarketOrder", quoteQty: "-12645.1" },
        { transactionSignature: "mid1", instructionType: "PlaceMarketOrder", quoteQty: "7546.5" },
        { transactionSignature: "cond1", instructionType: "ExecuteConditionalOrders", quoteQty: "-999999" },
      ],
      3,
    );
    expect(ranked.map((r) => r.sig)).toEqual(["big1", "mid1", "dust1"]);
    expect(ranked[0].absQuoteUsd).toBeCloseTo(176362, 0);
  });

  it("prioritises fills per symbol — one big BTC fill must not crowd SOL out", () => {
    const fillsBySymbol = [
      [
        { transactionSignature: "sol1", instructionType: "PlaceMarketOrder", quoteQty: "-7000" },
        { transactionSignature: "sol2", instructionType: "PlaceMarketOrder", quoteQty: "-200" },
      ],
      [{ transactionSignature: "btc1", instructionType: "PlaceMarketOrder", quoteQty: "-176362" }],
    ];
    const ranked = prioritizeFillsBySymbol(fillsBySymbol, ["SOL", "BTC"], 2);
    expect(ranked.map((r) => r.sig)).toEqual(["btc1", "sol1", "sol2"]);
    expect(ranked.find((r) => r.sig === "sol1")!.symbols).toEqual(["SOL"]);
    expect(ranked.find((r) => r.sig === "btc1")!.symbols).toEqual(["BTC"]);
  });

  it("the preview takes the head of the board order, no re-sort", () => {
    expect(takeTopWhales(["a", "b", "c", "d"], 3)).toEqual(["a", "b", "c"]);
    expect(takeTopWhales(["a", "b"], 3)).toEqual(["a", "b"]);
    expect(takeTopWhales(["a", "b"], undefined)).toEqual(["a", "b"]);
    expect(takeTopWhales([], 3)).toEqual([]);
  });

  it("the rail's whale is SOL-only — a closer BTC whale never leads it", () => {
    // Regression: 2026-12-07 the rail showed a BTC whale's $40,914
    // liquidation next to a $61.40 SOL mark with a 13.7% distance computed
    // against the BTC mark. The rail must be SOL-only.
    const btc: LiveWhale = {
      walletAddress: "HEEwNU1111111111111111111111111111111111111",
      label: "Whale 01",
      symbol: "BTC",
      side: "long",
      leverage: 6.6,
      entry: 47319,
      liquidation: 40914,
      sizeUsd: 10413,
      distancePct: 13.7,
      riskState: null,
      riskTier: null,
      venue: "phoenix",
      demo: false,
    };
    const sol: LiveWhale = {
      walletAddress: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
      label: "Whale 02",
      symbol: "SOL",
      side: "short",
      leverage: 6.7,
      entry: 83.66,
      liquidation: 72.43,
      sizeUsd: 203110,
      distancePct: 19.1,
      riskState: null,
      riskTier: null,
      venue: "phoenix",
      demo: false,
    };
    expect(closestSolWhale([btc, sol])?.symbol).toBe("SOL");
    expect(closestSolWhale([btc])).toBeNull();
    expect(closestSolWhale([])).toBeNull();
  });

  it("orders the board SOL-first, each group closest to rekt", () => {    const mk = (symbol: string, authority: string, distancePct: number, positionValueUsd: number) => ({
      authority,
      symbol,
      side: "short" as const,
      entry: 60,
      liquidation: 70,
      positionValueUsd,
      leverage: 5,
      distancePct,
      riskState: null,
      riskTier: null,
      venue: "phoenix" as const,
    });
    const ordered = orderBoardWhales([
      mk("BTC", "BtcFar", 40, -500000),
      mk("SOL", "SolFar", 30, -200000),
      mk("BTC", "BtcNear", 2, -900000),
      mk("SOL", "SolNear", 5, -100000),
    ]);
    expect(ordered.map((w) => w.authority)).toEqual(["BtcNear", "SolNear", "SolFar", "BtcFar"]);
  });

  it("sorts by largest position across markets when asked", () => {
    const mk = (symbol: string, authority: string, distancePct: number, positionValueUsd: number) => ({
      authority,
      symbol,
      side: "short" as const,
      entry: 60,
      liquidation: 70,
      positionValueUsd,
      leverage: 5,
      distancePct,
      riskState: null,
      riskTier: null,
      venue: "phoenix" as const,
    });
    const rows = [mk("SOL", "Small", 2, -5000), mk("BTC", "Big", 40, -900000), mk("SOL", "Mid", 10, -200000)];
    expect(sortBoardWhales(rows, "size").map((w) => w.authority)).toEqual(["Big", "Mid", "Small"]);
    expect(sortBoardWhales(rows, "distance").map((w) => w.authority)).toEqual(["Small", "Mid", "Big"]);
  });

  it("ranks positions across markets by distance (mark is per-symbol)", () => {
    const ranked = rankPositions([
      { authority: "BtcWhale", symbol: "BTC", side: "long" as const, entry: 47000, liquidation: 46000, positionValueUsd: 500000, riskState: null, riskTier: null, venue: "phoenix" as const, mark: 47700 },
      { authority: "SolWhale", symbol: "SOL", side: "short" as const, entry: 83.66, liquidation: 72.43, positionValueUsd: -203109.6, riskState: "healthy", riskTier: "safe", venue: "phoenix", mark: 60.84 },
    ]);
    expect(ranked.map((w) => w.authority)).toEqual(["BtcWhale", "SolWhale"]);
    expect(ranked[0].distancePct).toBeCloseTo(3.56, 1);
  });

  it("extracts the first signer from versioned and legacy tx shapes", () => {
    const authority = "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne";
    expect(extractAuthority({ transaction: { message: { staticAccountKeys: [{ toBase58: () => authority }] } } })).toBe(authority);
    expect(extractAuthority({ transaction: { message: { accountKeys: [authority] } } })).toBe(authority);
    expect(extractAuthority({ transaction: { message: { accountKeys: [{ pubkey: authority }] } } })).toBe(authority);
    expect(extractAuthority({ transaction: { message: {} } })).toBeNull();
    expect(extractAuthority(null)).toBeNull();
  });
});

describe("position snapshots — single source of truth (ChatGPT review P0)", () => {
  it("pluralises the board count correctly", () => {
    expect(pluralize(0, "wallet")).toBe("wallets");
    expect(pluralize(1, "wallet")).toBe("wallet");
    expect(pluralize(2, "wallet")).toBe("wallets");
    expect(pluralize(1, "whale", "whales")).toBe("whale");
  });

  it("round-trips a position snapshot through URL params unchanged", () => {
    const snap: PositionSnapshot = {
      walletAddress: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
      symbol: "SOL",
      side: "short",
      entry: 83.66,
      liquidation: 72.43,
      leverage: 6.7,
      live: true,
      snapshotAt: "2026-12-07T15:09:34.000Z",
    };
    const back = parsePositionParams(buildPositionParams(snap));
    expect(back).toEqual(snap);
  });

  it("rejects incomplete or invalid snapshot params", () => {
    expect(parsePositionParams(new URLSearchParams({ wallet: "x" }))).toBeNull();
    expect(parsePositionParams(new URLSearchParams({ wallet: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne", entry: "0", liq: "72", lev: "6" }))).toBeNull();
    expect(parsePositionParams(new URLSearchParams({ wallet: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne", entry: "83", liq: "72", lev: "0" }))).toBeNull();
  });

  it("labels the snapshot time in UTC", () => {
    expect(snapshotLabel("2026-12-07T15:09:34.000Z")).toBe("snapshot 15:09:34 UTC");
    expect(snapshotLabel("")).toBe("snapshot time unknown");
    expect(snapshotLabel("not-a-date")).toBe("snapshot time unknown");
  });

  it("labels the board data age honestly — never 'just now' for old data", () => {
    const now = Date.parse("2026-12-09T00:00:00.000Z");
    expect(dataAgeLabel("2026-12-08T23:59:55.000Z", now)).toBe("just now");
    expect(dataAgeLabel("2026-12-08T23:59:15.000Z", now)).toBe("45s old");
    expect(dataAgeLabel("2026-12-08T23:57:00.000Z", now)).toBe("3m old");
    expect(isBoardStale("2026-12-08T23:57:00.000Z", now)).toBe(false);
    expect(isBoardStale("2026-12-08T23:54:00.000Z", now)).toBe(true);
    expect(isBoardStale("not-a-date", now)).toBe(true);
  });

  it("footer copy states exactly one data state — never both claims at once", () => {
    const live = footerCopy("phoenix-live");
    expect(live.text).toMatch(/real open perp positions/);
    expect(live.text).not.toMatch(/not real wallets/);
    const demo = footerCopy("demo");
    expect(demo.text).toMatch(/not real wallets/);
    expect(demo.text).not.toMatch(/real open perp positions/);
    const unknown = footerCopy("unknown");
    expect(unknown.text).toMatch(/labelled DEMO/);
    expect(unknown.badge).not.toBe(live.badge);
  });

  it("computes live-feed tick changes, null on the first tick", () => {
    expect(tickChange(null, 61.24)).toBeNull();
    const up = tickChange(60.5, 61.24);
    expect(up!.delta).toBeCloseTo(0.74, 2);
    expect(up!.pct).toBeCloseTo(1.22, 1);
    const down = tickChange(61.24, 60.9);
    expect(down!.delta).toBeLessThan(0);
    expect(down!.pct).toBeLessThan(0);
  });
});

describe("whale board", () => {
  it("labels itself demo and prices positions off the live mark", () => {
    const board = buildWhaleBoard(60.3, "pyth-push-devnet");
    expect(board.source).toBe("demo");
    expect(board.whales).toHaveLength(5);
    for (const w of board.whales) {
      expect(w.demo).toBe(true);
      expect(w.entry).toBe(60.3);
      if (w.side === "long") expect(w.liquidation).toBeLessThan(w.entry);
      else expect(w.liquidation).toBeGreaterThan(w.entry);
    }
  });

  it("sorts closest to rekt first (distance% ascending), NOT by wallet size", () => {
    const board = buildWhaleBoard(60.3, "phoenix-mark");
    const dists = board.whales.map((w) => distanceToLiquidation(60.3, w.liquidation, w.side));
    const sorted = [...dists].sort((a, b) => a - b);
    expect(dists).toEqual(sorted);
    // The closest whale is the 25x short (3.6%), not the biggest wallet ($2.4M, 20x long).
    expect(board.whales[0].leverage).toBe(25);
    expect(board.whales[0].sizeUsd).toBe(860_000);
    expect(board.whales[board.whales.length - 1].leverage).toBe(8);
    expect(board.markSource).toBe("phoenix-mark");
  });

  it("returns no priced whales when the mark is unavailable", () => {
    const board = buildWhaleBoard(null, null);
    expect(board.whales).toHaveLength(0);
    expect(board.markPrice).toBeNull();
  });
});

describe("jupiter perps — second whale source", () => {
  // Synthetic Position account built to the verified layout (lib/jupiter.ts
  // header): discriminator 8B, owner 32B, pool 32B, custody 32B (SOL),
  // collateralCustody 32B, openTime i64, updateTime i64, side u8 (1=long),
  // price u64 6dp, sizeUsd u64 6dp, collateralUsd u64 6dp, then the tail.
  // Mirrors the real top SOL position checked live 2026-12-07:
  // Hkyu31…, entry $60.68, size $1,242,251, collateral $35,524, 35.0x.
  function jupPositionBuffer(overrides: { side?: number; price?: number; sizeUsd?: number; collateralUsd?: number } = {}): Buffer {
    const buf = Buffer.alloc(216);
    // Owner: any 32 bytes (decode only re-encodes them to base58).
    buf.fill(7, 8, 40);
    // SOL custody bytes at offset 72 — decode must read them back as
    // 7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz (verified on-chain).
    buf.set(
      Buffer.from(
        "67595dd846c007f26896f2aed31ba7b55fd12ccc158e0b007a9d8fe846b69fe9",
        "hex",
      ),
      72,
    );
    buf.writeBigInt64LE(BigInt(1_765_000_000), 136); // openTime
    buf.writeBigInt64LE(BigInt(1_765_100_000), 144); // updateTime
    buf.writeUInt8(overrides.side ?? 1, 152);
    buf.writeBigUInt64LE(BigInt(Math.round((overrides.price ?? 60.68) * 1e6)), 153);
    buf.writeBigUInt64LE(BigInt(Math.round((overrides.sizeUsd ?? 1_242_251) * 1e6)), 161);
    buf.writeBigUInt64LE(BigInt(Math.round((overrides.collateralUsd ?? 35_524) * 1e6)), 169);
    return buf;
  }

  it("decodes a Position account — side, entry, size, collateral", () => {
    const raw = decodeJupiterPosition("SomePubkey11111111111111111111111111111111", jupPositionBuffer());
    expect(raw).not.toBeNull();
    expect(raw!.side).toBe("long");
    expect(raw!.price).toBeCloseTo(60.68, 2);
    expect(raw!.sizeUsd).toBeCloseTo(1_242_251, 0);
    expect(raw!.collateralUsd).toBeCloseTo(35_524, 0);
    expect(raw!.custody).toBe("7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz");
  });

  it("maps side byte 2 to short and rejects side 0 (None) and short buffers", () => {
    const short = decodeJupiterPosition("X", jupPositionBuffer({ side: 2 }));
    expect(short!.side).toBe("short");
    expect(decodeJupiterPosition("X", jupPositionBuffer({ side: 0 }))).toBeNull();
    expect(decodeJupiterPosition("X", Buffer.alloc(100))).toBeNull();
    expect(decodeJupiterPosition("X", jupPositionBuffer({ sizeUsd: 0 }))).toBeNull();
  });

  it("derives liquidation from entry/collateral/size — long below, short above entry", () => {
    // Hkyu31… long, entry $60.68, size $1,242,251, collateral $35,524:
    // bracket = 35524 − 0.0006×1242251 − 1242251/500 = 35524 − 745.35 − 2484.50 = 32294.15
    // liq = 60.68 − (32294.15 × 60.68 / 1242251) ≈ 60.68 − 1.577 ≈ $59.10.
    const liq = jupiterLiquidationPrice(60.68, 35_524, 1_242_251, "long");
    expect(liq).toBeLessThan(60.68);
    expect(liq).toBeCloseTo(59.1, 1);
    const shortLiq = jupiterLiquidationPrice(60.68, 35_524, 1_242_251, "short");
    expect(shortLiq).toBeGreaterThan(60.68);
    expect(shortLiq).toBeCloseTo(62.26, 1);
    // Thin collateral: liquidation passes the entry — the position is
    // already past rekt; the formula still returns a number, ranking sorts
    // it closest by |mark − liq|.
    expect(jupiterLiquidationPrice(60, 100, 1_000_000, "long")).toBeGreaterThan(60);
  });

  it("merges venues into one board — SOL first, venue kept, multi-venue source", () => {
    const phoenix = {
      authority: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
      symbol: "SOL",
      side: "short" as const,
      entry: 83.66,
      liquidation: 72.43,
      positionValueUsd: -203109.6,
      leverage: 6.7,
      distancePct: 19.05,
      riskState: "healthy",
      riskTier: "safe",
      venue: "phoenix" as const,
    };
    const jupiter = {
      authority: "Hkyu31uZzvG2C6vS3BvKxQ3pL9wK9X8ZqJ8X8X8X8X8X8X8X8X8X8",
      symbol: "SOL",
      side: "long" as const,
      entry: 60.68,
      liquidation: 59.1,
      positionValueUsd: 1_242_251,
      leverage: 35,
      distancePct: 2.6,
      riskState: null,
      riskTier: null,
      venue: "jupiter" as const,
    };
    const board = buildRealBoard(
      [phoenix, jupiter],
      60.84,
      { scannedFills: 1500, scannedTraders: 10, skippedNoLiq: 3 },
      { SOL: { fills: 500, traders: 8, positions: 2 } },
      {
        status: "ready",
        positions: 1,
        scannedPositions: 586834,
        openPositions: 2788,
        skippedClosed: 584046,
        perSymbol: { SOL: { scanned: 586834, open: 2788, topSizeUsd: 3559185.72 } },
      },
    );
    expect(board.source).toBe("multi-venue-live");
    expect(board.whales.map((w) => w.venue)).toEqual(["phoenix", "jupiter"]);
    expect(board.jupiterStatus).toBe("ready");
    expect(board.jupiter!.openPositions).toBe(2788);
    // A Jupiter SOL whale is bettable: closestSolWhale finds it by symbol,
    // venue does not change the rail rule.
    expect(closestSolWhale(board.whales)?.venue).toBe("phoenix");
    expect(closestSolWhale(board.whales.filter((w) => w.venue === "jupiter"))?.symbol).toBe("SOL");
  });

  it("stamps the board with the data's capture time, not the response time", () => {
    const board = buildRealBoard(
      [
        {
          authority: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
          symbol: "SOL",
          side: "short" as const,
          entry: 83.66,
          liquidation: 72.43,
          positionValueUsd: -203109.6,
          leverage: 6.7,
          distancePct: 19.05,
          riskState: "healthy",
          riskTier: "safe",
          venue: "phoenix" as const,
        },
      ],
      60.84,
      { scannedFills: 1500, scannedTraders: 10, skippedNoLiq: 3 },
      {},
      null,
      undefined,
      "2026-12-08T23:07:00.000Z",
    );
    expect(board.checkedAt).toBe("2026-12-08T23:07:00.000Z");
  });

  it("stays phoenix-live and says so when the Jupiter scan is still running", () => {
    const board = buildRealBoard(
      [
        {
          authority: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
          symbol: "SOL",
          side: "short" as const,
          entry: 83.66,
          liquidation: 72.43,
          positionValueUsd: -203109.6,
          leverage: 6.7,
          distancePct: 19.05,
          riskState: "healthy",
          riskTier: "safe",
          venue: "phoenix" as const,
        },
      ],
      60.84,
      { scannedFills: 1500, scannedTraders: 10, skippedNoLiq: 3 },
      {},
      { status: "scanning", positions: 0, scannedPositions: 0, openPositions: 0, skippedClosed: 0, perSymbol: {} },
    );
    expect(board.source).toBe("phoenix-live");
    expect(board.jupiterStatus).toBe("scanning");
    expect(board.markNote).toContain("Jupiter Perps scan still running");
  });

  it("footer copy names both venues for a multi-venue board", () => {
    expect(footerCopy("multi-venue-live").badge).toBe("LIVE · PHOENIX + JUPITER");
    expect(footerCopy("multi-venue-live").text).toContain("Phoenix and Jupiter Perps");
    expect(footerCopy("phoenix-live").badge).toBe("LIVE · PHOENIX");
    expect(footerCopy("jupiter-live").badge).toBe("LIVE · JUPITER");
    expect(footerCopy("jupiter-live").text).toMatch(/Jupiter Perps/);
    expect(footerCopy("jupiter-live").text).toMatch(/derived from entry\/collateral\/size/);
  });
});
