import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { prepareTradeTx } from "./prepare-trade";
import { getMarket } from "./markets";
import { getConnection, readClient } from "./solana";
import { minOutput, quoteSwap } from "./pm-amm-helpers";
import { ataPreIx, buildUnsignedTx } from "./tx-prepare";
import type { MarketMeta } from "./markets";

vi.mock("./markets", () => ({ getMarket: vi.fn() }));
vi.mock("./solana", () => ({ getConnection: vi.fn(), readClient: vi.fn() }));
vi.mock("./pm-amm-helpers", () => ({ quoteSwap: vi.fn(), minOutput: vi.fn() }));
vi.mock("./tx-prepare", () => ({ ataPreIx: vi.fn(), buildUnsignedTx: vi.fn() }));

// Hardcoded here (not imported from ./markets) because that module is
// mocked above and only exports getMarket.
const MARKET_ID = "G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV";
const WALLET = "ER69VSnHdKoJPxPYoAYubNtaNKGh1vJ1cKaXzvHFytsH";
const YES_MINT = "G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV";
const NO_MINT = "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH";

const mockedGetMarket = vi.mocked(getMarket);
const mockedGetConnection = vi.mocked(getConnection);
const mockedReadClient = vi.mocked(readClient);
const mockedQuoteSwap = vi.mocked(quoteSwap);
const mockedMinOutput = vi.mocked(minOutput);
const mockedAtaPreIx = vi.mocked(ataPreIx);
const mockedBuildUnsignedTx = vi.mocked(buildUnsignedTx);

// The fake pm-AMM client, rebuilt per test so fetchMarket can be re-stubbed.
let mockedClient: {
  fetchMarket: ReturnType<typeof vi.fn>;
  yesMint: ReturnType<typeof vi.fn>;
  noMint: ReturnType<typeof vi.fn>;
  ix: { swap: ReturnType<typeof vi.fn> };
};

function openMeta(): MarketMeta {
  return {
    marketId: MARKET_ID,
    question: "Will J7cQ…NbrH get REKT by 19:25?",
    walletAddress: "J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH",
    symbol: "SOL",
    side: "short",
    entry: 60.56,
    liquidation: 143.95,
    deadline: new Date(Date.now() + 3600_000).toISOString(),
    feed: "SOL/USD",
    createdAt: new Date().toISOString(),
    volumeUsdc: 0,
    trades: 0,
    resolved: null,
  };
}

function resolvedMeta(): MarketMeta {
  return {
    ...openMeta(),
    resolved: { winner: "no", txSignature: "x", price: 60.98, priceSource: "Pyth" },
  };
}

describe("prepareTradeTx — shared bet builder (wallet trade + Blink)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetMarket.mockResolvedValue(openMeta());
    mockedGetConnection.mockReturnValue({} as never);
    const walletPk = new PublicKey(WALLET);
    const fakeAccount = {
      collateralMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
      // Authority == signer: the creator-ATA pre-ix is skipped.
      authority: walletPk,
    };
    mockedClient = {
      fetchMarket: vi.fn().mockResolvedValue(fakeAccount),
      yesMint: vi.fn().mockReturnValue(new PublicKey(YES_MINT)),
      noMint: vi.fn().mockReturnValue(new PublicKey(NO_MINT)),
      ix: { swap: vi.fn().mockResolvedValue({ keys: [], programId: walletPk, data: Buffer.alloc(0) }) },
    };
    mockedReadClient.mockReturnValue({ client: mockedClient } as never);
    mockedQuoteSwap.mockReturnValue({ out: 4_800_000, fee: 100_000, avgPrice: 0.96 } as never);
    mockedMinOutput.mockReturnValue(4_700_000);
    mockedAtaPreIx.mockResolvedValue(null);
    mockedBuildUnsignedTx.mockResolvedValue({
      txBase64: "dGVzdA==",
      blockhash: "blk",
      lastValidBlockHeight: 99,
    });
  });

  it("builds an unsigned REKT bet with the quote, min output and shares", async () => {
    const p = await prepareTradeTx({ marketId: MARKET_ID, side: "yes", amountUsdc: 5, wallet: WALLET });
    expect(p.txBase64).toBe("dGVzdA==");
    expect(p.blockhash).toBe("blk");
    expect(p.side).toBe("yes");
    expect(p.sideLabel).toBe("REKT");
    expect(p.amountUsdc).toBe(5);
    expect(p.amountRaw).toBe(5_000_000);
    expect(p.sharesBoughtRaw).toBe(4_800_000);
    expect(p.sharesBought).toBe(4.8);
    expect(p.minOutput).toBe(4_700_000);
    expect(p.marketId).toBe(MARKET_ID);
    expect(p.wallet).toBe(WALLET);
    // Swap ix: usdcToYes, 5 mUSDC in, min output from the quote.
    expect(mockedClient.ix.swap).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "usdcToYes", amountIn: 5_000_000, minOutput: 4_700_000 }),
    );
    // ATA pre-ixs: user YES/NO/USDC + DAO USDC; creator skipped (signer is creator).
    expect(mockedAtaPreIx).toHaveBeenCalledTimes(4);
    expect(mockedBuildUnsignedTx).toHaveBeenCalledTimes(1);
  });

  it("builds a SURVIVE bet with direction usdcToNo", async () => {
    const p = await prepareTradeTx({ marketId: MARKET_ID, side: "no", amountUsdc: 25, wallet: WALLET });
    expect(p.sideLabel).toBe("SURVIVE");
    expect(p.amountRaw).toBe(25_000_000);
    expect(mockedClient.ix.swap).toHaveBeenCalledWith(expect.objectContaining({ direction: "usdcToNo" }));
  });

  it("refuses an unknown market", async () => {
    mockedGetMarket.mockResolvedValue(null);
    await expect(
      prepareTradeTx({ marketId: MARKET_ID, side: "yes", amountUsdc: 5, wallet: WALLET }),
    ).rejects.toThrow("Unknown marketId");
  });

  it("refuses a resolved market", async () => {
    mockedGetMarket.mockResolvedValue(resolvedMeta());
    await expect(
      prepareTradeTx({ marketId: MARKET_ID, side: "yes", amountUsdc: 5, wallet: WALLET }),
    ).rejects.toThrow("already resolved");
  });

  it("refuses when the market account is missing on-chain", async () => {
    mockedClient.fetchMarket.mockResolvedValue(null);
    await expect(
      prepareTradeTx({ marketId: MARKET_ID, side: "yes", amountUsdc: 5, wallet: WALLET }),
    ).rejects.toThrow("Market account not found");
  });
});
