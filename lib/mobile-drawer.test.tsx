import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TopBar from "../components/TopBar";

/**
 * Mobile nav after the drawer removal (Esta 2026-12-08 08:49, agreeing
 * with the ChatGPT critique): the slide-out drawer was redundant — 5 of
 * its 6 links were already in the fixed bottom tab bar — so it is gone
 * entirely, and the only link it alone carried (How it works) moved to a
 * small "?" button in the top header, next to the LIVE badge. The bottom
 * tab bar is now the single mobile nav. The top bar is two rows on
 * mobile: main header (logo, LIVE, ?, Connect) + a slim sub-header
 * strip (ticker + devnet pill), so the page headline is not pushed
 * halfway down the screen.
 *
 * Effects never run under renderToStaticMarkup, so these pin the
 * rendered markup (no drawer, no hamburger, ? link present, sub-header
 * present). Interaction (the ? link navigates) is a plain anchor.
 */

vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => ({
    publicKey: null,
    connected: false,
    connecting: false,
    disconnect: vi.fn(),
    wallets: [],
    select: vi.fn(),
    connect: vi.fn(),
    wallet: null,
    sendTransaction: vi.fn(),
  }),
  useConnection: () => ({ connection: {} }),
}));

describe("TopBar after drawer removal", () => {
  it("has no hamburger button and no drawer markup", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).not.toContain('aria-label="Open menu"');
    expect(html).not.toContain('aria-label="Close menu"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('id="mobile-drawer"');
    expect(html).not.toContain("mobile-drawer");
  });

  it("carries the How it works ? button next to LIVE", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).toContain('href="/how-it-works"');
    expect(html).toContain('aria-label="How it works"');
  });

  it("keeps the ticker, LIVE badge, devnet pill and Connect", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).toContain("SOL/USD");
    expect(html).toContain("LIVE");
    expect(html).toContain("Devnet");
    expect(html).toContain("mUSDC stakes");
    expect(html).toContain("Connect");
  });

  it("keeps the mobile logo link home", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).toContain('aria-label="Ratio — home"');
    expect(html).toContain("/ratio-symbol-dark.svg");
  });
});
