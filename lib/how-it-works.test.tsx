import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HowItWorksPage from "../app/how-it-works/page";

/**
 * How-it-works landing/docs page (Esta 2026-12-08: the app opened
 * straight into the Hunter with no landing page and nothing explaining
 * what Ratio is). Pins the route's key content: the four steps, the two
 * sides, the exact resolve rule, the devnet/mainnet honesty split, and
 * the links into the live app. Effects do not run under
 * renderToStaticMarkup, so this pins the static render; the visual pass
 * lives in the screenshots.
 */
describe("How it works page", () => {
  const html = renderToStaticMarkup(<HowItWorksPage />);

  it("names the product and the bet", () => {
    expect(html).toContain("How it works.");
    expect(html).toContain("whale-liquidation betting market");
    expect(html).toContain("REKT");
    expect(html).toContain("SURVIVE");
  });

  it("shows all four steps in order", () => {
    const hunt = html.indexOf("Hunt");
    const create = html.indexOf("Create a market");
    const bet = html.indexOf("Bet");
    const resolve = html.indexOf("Resolve");
    expect(hunt).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(hunt);
    expect(bet).toBeGreaterThan(create);
    expect(resolve).toBeGreaterThan(bet);
    expect(html).toContain("5 mUSDC");
  });

  it("states the resolve rule exactly", () => {
    // React escapes the apostrophe as &#x27; in static markup.
    expect(html).toContain("REKT if the price hits the whale");
    expect(html).toContain("liquidation price before the deadline, otherwise SURVIVE.");
    expect(html).toContain("Whale closing early changes nothing");
    expect(html).toContain("SOL, BTC, and ETH markets each settle on their own Pyth feed");
  });

  it("is honest about settlement and money", () => {
    expect(html).toContain("a proxy, not the liquidation event itself");
    expect(html).toContain("Solana devnet");
    expect(html).toContain("mUSDC");
    expect(html).toContain("no real money");
    expect(html).toContain("Phoenix + Jupiter Perps");
    expect(html).toContain("Pyth push, per symbol");
  });

  it("links into the live app", () => {
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/top-whales"');
    expect(html).toContain('href="/market"');
  });
});
