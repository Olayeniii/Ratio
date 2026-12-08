import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TopBar from "../components/TopBar";

/**
 * Mobile nav after the drawer removal (Esta 2026-12-08 08:49, agreeing
 * with the ChatGPT critique): the slide-out drawer was redundant — 5 of
 * its 6 links were already in the fixed bottom tab bar — so it is gone
 * entirely, and the only link it alone carried (How it works) moved to a
 * small "?" button in the top header, in row 1 next to Connect. The
 * bottom tab bar is now the single mobile nav. The top bar is two rows
 * on mobile: main header (logo, ?, Connect) + a slim sub-header strip
 * (ticker + LIVE + devnet pill), so the page headline is not pushed
 * halfway down the screen. LIVE sits in the strip on mobile to match
 * desktop, where it sits with the price (Esta 2026-12-08 09:08).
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

  it("carries the How it works ? button in the header, next to Connect", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).toContain('href="/how-it-works"');
    expect(html).toContain('aria-label="How it works"');
  });

  it("puts LIVE in the sub-header strip with the price, not in row 1", () => {
    const html = renderToStaticMarkup(<TopBar />);
    // DOM order inside the strip: ticker, then LIVE, then the devnet pill.
    const ticker = html.indexOf("SOL/USD");
    const live = html.indexOf(">LIVE<");
    const pill = html.indexOf("Devnet");
    expect(ticker).toBeGreaterThan(-1);
    expect(live).toBeGreaterThan(ticker);
    expect(pill).toBeGreaterThan(live);
  });

  it("hides the SOL/USD label below 420px so the price is never clipped", () => {
    const html = renderToStaticMarkup(<TopBar />);
    // With LIVE in the strip the ticker only gets ~62px at 360px; the
    // label hides on the smallest phones and the price number shows.
    expect(html).toContain('min-[420px]:inline">SOL/USD');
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
