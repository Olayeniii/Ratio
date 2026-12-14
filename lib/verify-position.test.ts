import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyPosition, verifySolPosition } from "./verify-position";
import { traderPositions, phoenixMarkPrice } from "./phoenix";
import { huntWalletPositions } from "./hunt";
import { buildWhaleBoard } from "./whales";

vi.mock("./phoenix", () => ({
  deriveLeverage: vi.fn(() => 10),
  phoenixMarkPrice: vi.fn(),
  traderPositions: vi.fn(),
}));
vi.mock("./hunt", () => ({ huntWalletPositions: vi.fn() }));
vi.mock("./whales", () => ({ buildWhaleBoard: vi.fn() }));

const WALLET = "ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH";

const mockedTraderPositions = vi.mocked(traderPositions);
const mockedMarkPrice = vi.mocked(phoenixMarkPrice);
const mockedHunt = vi.mocked(huntWalletPositions);
const mockedBoard = vi.mocked(buildWhaleBoard);

beforeEach(() => {
  vi.clearAllMocks();
  mockedTraderPositions.mockResolvedValue([]);
  mockedMarkPrice.mockResolvedValue(47000);
  mockedHunt.mockResolvedValue({ positions: [] } as never);
  mockedBoard.mockReturnValue({ whales: [] } as never);
});

describe("verifyPosition — per-symbol server lookup", () => {
  it("finds a BTC position on Phoenix and tags the symbol", async () => {
    mockedTraderPositions.mockResolvedValue([
      { authority: WALLET, symbol: "BTC", side: "long", entry: 47000, liquidation: 40000, positionValueUsd: 100000, riskState: null, riskTier: null, venue: "phoenix" },
    ] as never);
    const p = await verifyPosition(WALLET, "BTC");
    expect(p).not.toBeNull();
    expect(p!.venue).toBe("phoenix");
    expect(p!.symbol).toBe("BTC");
    expect(p!.entry).toBe(47000);
    expect(p!.liquidation).toBe(40000);
    expect(p!.demo).toBe(false);
    expect(mockedTraderPositions).toHaveBeenCalledWith(WALLET, ["BTC"]);
  });

  it("falls through to Jupiter when Phoenix has no position (ETH)", async () => {
    mockedHunt.mockResolvedValue({
      positions: [{ authority: WALLET, symbol: "ETH", side: "short", entry: 1500, liquidation: 1800, leverage: 8, venue: "jupiter" }],
    } as never);
    const p = await verifyPosition(WALLET, "ETH");
    expect(p).not.toBeNull();
    expect(p!.venue).toBe("jupiter");
    expect(p!.symbol).toBe("ETH");
    expect(p!.entry).toBe(1500);
    expect(p!.liquidation).toBe(1800);
    expect(mockedHunt).toHaveBeenCalledWith(WALLET);
  });

  it("finds a Jupiter position ranked below the board's per-symbol cap", async () => {
    // 2026-12-14 regression: verification searched the board's capped
    // whale list (SOL top 6), so a live position at 1.99% from
    // liquidation was refused. The owner lookup reads the wallet's
    // own accounts and finds it regardless of board rank.
    mockedHunt.mockResolvedValue({
      positions: [{ authority: WALLET, symbol: "SOL", side: "long", entry: 57.92, liquidation: 56.14, leverage: 29.3, venue: "jupiter" }],
    } as never);
    const p = await verifyPosition(WALLET, "SOL");
    expect(p).not.toBeNull();
    expect(p!.venue).toBe("jupiter");
    expect(p!.entry).toBe(57.92);
    expect(p!.liquidation).toBe(56.14);
    expect(p!.leverage).toBe(29.3);
  });

  it("falls through to Jupiter when Phoenix throws", async () => {
    mockedTraderPositions.mockRejectedValue(new Error("phoenix down"));
    mockedHunt.mockResolvedValue({
      positions: [{ authority: WALLET, symbol: "BTC", side: "long", entry: 47000, liquidation: 40000, leverage: 12, venue: "jupiter" }],
    } as never);
    const p = await verifyPosition(WALLET, "BTC");
    expect(p?.venue).toBe("jupiter");
    expect(p?.symbol).toBe("BTC");
  });

  it("falls back to the labelled demo whales for the requested symbol", async () => {
    mockedMarkPrice.mockResolvedValue(47000);
    mockedBoard.mockReturnValue({
      whales: [{ walletAddress: WALLET, symbol: "BTC", side: "long", entry: 47000, liquidation: 40000, leverage: 20 }],
    } as never);
    const p = await verifyPosition(WALLET, "BTC");
    expect(p).not.toBeNull();
    expect(p!.venue).toBe("demo");
    expect(p!.demo).toBe(true);
    expect(p!.symbol).toBe("BTC");
    expect(mockedBoard).toHaveBeenCalledWith(47000, "phoenix-mark", "BTC");
  });

  it("returns null when no venue has the wallet", async () => {
    expect(await verifyPosition(WALLET, "BTC")).toBeNull();
  });

  it("an unknown symbol falls back to the SOL lookup", async () => {
    mockedTraderPositions.mockResolvedValue([
      { authority: WALLET, symbol: "SOL", side: "long", entry: 60, liquidation: 50, positionValueUsd: 1000, riskState: null, riskTier: null, venue: "phoenix" },
    ] as never);
    const p = await verifyPosition(WALLET, "DOGE");
    expect(p?.symbol).toBe("SOL");
    expect(mockedTraderPositions).toHaveBeenCalledWith(WALLET, ["SOL"]);
  });

  it("verifySolPosition is the SOL wrapper", async () => {
    mockedTraderPositions.mockResolvedValue([
      { authority: WALLET, symbol: "SOL", side: "long", entry: 60, liquidation: 50, positionValueUsd: 1000, riskState: null, riskTier: null, venue: "phoenix" },
    ] as never);
    const p = await verifySolPosition(WALLET);
    expect(p?.symbol).toBe("SOL");
    expect(p?.venue).toBe("phoenix");
  });
});
