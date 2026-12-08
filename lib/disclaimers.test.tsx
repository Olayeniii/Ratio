import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HuntPage from "../app/hunt/page";
import ResolveRuleCard from "../components/ResolveRuleCard";
import { buildPositionParams, type PositionSnapshot } from "./position";

/**
 * Disclaimer lines (reviewer step 4): the liquidation price and distance
 * on the Rekt Card are estimates, and market settlement is a price
 * proxy, not the liquidation event itself. Both lines must render next
 * to the numbers they qualify — pinned here so a redesign can't
 * silently drop them.
 *
 * Effects never run under renderToStaticMarkup, so the Rekt Card test
 * renders the full page from URL params (its only data source) and the
 * market test renders the ResolveRuleCard the detail page uses — the
 * page itself only shows that card after its /api/market fetch, which
 * no static render can reach. Wiring is verified by the live screenshot.
 */
const mockParams = vi.hoisted(() => ({ current: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => mockParams.current,
}));

const PHOENIX_SNAP: PositionSnapshot = {
  walletAddress: "EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne",
  symbol: "SOL",
  side: "short",
  entry: 83.66,
  liquidation: 75.68,
  leverage: 6.7,
  live: true,
  venue: "phoenix",
  snapshotAt: "2026-12-07T15:09:34.000Z",
};

const JUPITER_SNAP: PositionSnapshot = {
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

describe("Rekt Card estimate line (app/hunt/page.tsx)", () => {
  it("labels liquidation price and distance as estimates (Phoenix — venue figure)", () => {
    mockParams.current = buildPositionParams(PHOENIX_SNAP);
    const html = renderToStaticMarkup(<HuntPage />);
    expect(html).toContain("Liquidation price and distance are estimates");
    expect(html).toContain("not a guarantee");
  });

  it("labels liquidation price and distance as estimates (Jupiter — derived, borrow fees excluded)", () => {
    mockParams.current = buildPositionParams(JUPITER_SNAP);
    const html = renderToStaticMarkup(<HuntPage />);
    expect(html).toContain("Liquidation price and distance are estimates");
    expect(html).toContain("derived from entry/collateral/size");
    expect(html).toContain("borrow fees excluded");
  });
});

describe("Market settlement line (ResolveRuleCard, app/market/page.tsx)", () => {
  it("states the resolve rule and the settlement proxy next to it", () => {
    const html = renderToStaticMarkup(<ResolveRuleCard />);
    expect(html).toContain("otherwise SURVIVE");
    expect(html).toContain("Settlement is a proxy");
    expect(html).toContain("snapshot liquidation price");
    expect(html).toContain("not the liquidation itself");
    expect(html).toContain("add collateral, close, or reverse");
  });
});
