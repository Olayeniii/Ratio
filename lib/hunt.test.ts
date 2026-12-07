import { describe, expect, it } from "vitest";
import { huntWalletPositions } from "./hunt";
import { buildPositionParams, parsePositionParams, type PositionSnapshot } from "./position";

// Point-in-time live fixtures, verified 2026-12-07 (see below). Live
// tests are gated behind RUN_LIVE_TESTS=1 — `npm test` never hits the
// network, so the suite stays fast and deterministic. Run live with:
//   RUN_LIVE_TESTS=1 npx vitest run lib/hunt.test.ts
const LIVE = process.env.RUN_LIVE_TESTS === "1";

// EfMw: Phoenix SOL short, entry $83.66, live 2026-12-07 (proof/PROOF.md
// §1c; re-verified by curl the day the hunt was built: liq $75.68,
// position -$159,947). A perp position can close, so this test is a
// snapshot in time — if it fails, re-check the wallet before assuming a
// code regression.
const PHOENIX_WHALE = "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne";
// System program — no trader account, no positions, on either venue.
const EMPTY_WALLET = "11111111111111111111111111111111";
// Jupiter SOL whale, verified live via the board the day the hunt was
// built (see the live run notes in this file's history). Same caveat as
// EfMw: a position can close; re-check live before blaming the code.
const JUPITER_WHALE = "BScDo1uBmCTf1111111111111111111111111111111111";

describe("huntWalletPositions — validation (no network)", () => {
  it("rejects an invalid address without calling any venue", async () => {
    await expect(huntWalletPositions("not-an-address")).rejects.toThrow(/valid Solana wallet address/);
    await expect(huntWalletPositions("")).rejects.toThrow(/valid Solana wallet address/);
  });
});

describe("position snapshots carry the venue (Rekt Card names it)", () => {
  it("round-trips a Jupiter snapshot through URL params unchanged", () => {
    const snap: PositionSnapshot = {
      walletAddress: "BScDo1uBmCTf1111111111111111111111111111111111",
      symbol: "SOL",
      side: "short",
      entry: 61.4,
      liquidation: 61.96,
      leverage: 51.6,
      live: true,
      venue: "jupiter",
      snapshotAt: "2026-12-07T19:28:16.000Z",
    };
    expect(parsePositionParams(buildPositionParams(snap))).toEqual(snap);
  });

  it("old links without a venue still parse (default phoenix)", () => {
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
    expect(back!.venue).toBeUndefined();
  });
});

describe.skipIf(!LIVE)("huntWalletPositions (live — RUN_LIVE_TESTS=1)", () => {
  it("returns the whale's real Phoenix position (EfMw SOL short)", async () => {
    const r = await huntWalletPositions(PHOENIX_WHALE);
    expect(r.wallet).toBe(PHOENIX_WHALE);
    expect(r.positions.length).toBeGreaterThanOrEqual(1);
    const sol = r.positions.find((p) => p.symbol === "SOL" && p.venue === "phoenix");
    expect(sol).toBeDefined();
    expect(sol!.side).toBe("short");
    expect(sol!.entry).toBeCloseTo(83.66, 1);
    expect(sol!.liquidation).toBeGreaterThan(0);
    expect(sol!.positionValueUsd).not.toBe(0);
    expect(r.phoenix.error).toBeUndefined();
  }, 60_000);

  it("returns an honest empty result for a wallet with no positions", async () => {
    const r = await huntWalletPositions(EMPTY_WALLET);
    expect(r.positions).toEqual([]);
    expect(r.phoenix.positions).toBe(0);
    expect(r.jupiter.positions).toBe(0);
  }, 60_000);

  it("returns the whale's real Jupiter position (owner-filtered scan)", async () => {
    const r = await huntWalletPositions(JUPITER_WHALE);
    const jup = r.positions.find((p) => p.venue === "jupiter");
    expect(jup).toBeDefined();
    expect(jup!.symbol).toBe("SOL");
    expect(jup!.liquidation).toBeGreaterThan(0);
    expect(r.jupiter.error).toBeUndefined();
  }, 60_000);
});
