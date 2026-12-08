import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ToolsPage from "../app/tools/page";
import BlinksPage from "../app/tools/blinks/page";
import BlinkShareButton from "../components/BlinkShareButton";
import { PROVEN_MARKET_RECORD } from "./markets";

/**
 * Blinks surface checks: the Tools hub lists Blinks with an honest Beta
 * badge (the dial.to unfurl against the deployed action is not yet
 * verified), the docs page states the link format and the open-market
 * rule, and the share button renders on a market card.
 */
describe("Blinks — Tools hub + docs page + share button", () => {
  it("Tools hub lists Blinks as Beta, linking to /tools/blinks", () => {
    const html = renderToStaticMarkup(<ToolsPage />);
    expect(html).toContain("Blinks");
    expect(html).toContain("Beta");
    expect(html).toContain('href="/tools/blinks"');
    expect(html).toContain("Dial.to");
  });

  it("Blinks docs page states the link, presets and open-market rule", () => {
    const html = renderToStaticMarkup(<BlinksPage />);
    expect(html).toContain("Bet from");
    expect(html).toContain("https://dial.to/?action=solana-action:");
    expect(html).toContain("/api/actions/market/[id]");
    expect(html).toContain("/actions.json");
    expect(html).toContain("Open markets only");
    expect(html).toContain("5, 25 or 100 mUSDC");
  });

  it("Share as Blink button renders for a market", () => {
    const html = renderToStaticMarkup(<BlinkShareButton marketId={PROVEN_MARKET_RECORD.marketId} />);
    expect(html).toContain("Share as Blink");
  });
});
