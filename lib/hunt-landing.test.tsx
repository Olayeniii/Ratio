import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HuntPage from "../app/hunt/page";
import { buildPositionParams, parsePositionParams, type PositionSnapshot } from "./position";

/**
 * Reports landing (Esta 2026-12-08): opening Reports straight from the
 * bottom nav landed on "No position report yet" — an empty page that
 * felt broken. /hunt with no snapshot is now a landing: the live whale
 * board plus a hunt-a-wallet input, and tapping a whale loads its
 * report on the same page. Effects never run under renderToStaticMarkup,
 * so the board sits at its loading state here; the live board + the tap
 * are verified by the screenshots.
 */
const pushMock = vi.hoisted(() => vi.fn());
const mockParams = vi.hoisted(() => ({ current: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => mockParams.current,
}));

const BOARD_WHALE_SNAP: PositionSnapshot = {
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

describe("Reports landing (no position snapshot)", () => {
  const html = renderToStaticMarkup(<HuntPage />);

  it("shows the Position Reports heading, not the old empty state", () => {
    expect(html).toContain("Position");
    expect(html).toContain("Reports.");
    expect(html).not.toContain("No position report yet");
  });

  it("shows the hunt-a-wallet input, Hunt button, and a working example", () => {
    expect(html).toContain("Enter Solana wallet address to hunt");
    expect(html).toContain("Paste a Solana wallet address");
    expect(html).toContain("Try an example");
    expect(html).toContain("Hunt");
  });

  it("shows the live whale board (loading state — effects do not run here)", () => {
    expect(html).toContain("Closest to rekt");
    expect(html).toContain("Largest position");
  });
});

describe("Reports with a position snapshot still shows the report view", () => {
  it("renders the Rekt Card for the snapshot wallet", () => {
    mockParams.current = buildPositionParams(BOARD_WHALE_SNAP);
    const html = renderToStaticMarkup(<HuntPage />);
    expect(html).toContain("Rekt Card");
    expect(html).toContain("BScDo1uBmCTf1111111111111111111111111111111111");
    expect(html).toContain("61.96");
  });
});

describe("Tapping a whale loads its report (navigation wiring)", () => {
  it("a board whale's snapshot round-trips into a valid report", () => {
    // The landing's tap handler navigates to /hunt with exactly these
    // params; the report view reads them back as a valid snapshot.
    const params = buildPositionParams(BOARD_WHALE_SNAP);
    const back = parsePositionParams(params);
    expect(back).toEqual(BOARD_WHALE_SNAP);
    expect(back?.live).toBe(true);
    expect(back?.venue).toBe("jupiter");
  });
});
