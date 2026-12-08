import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import MobileDrawer from "../components/MobileDrawer";
import TopBar from "../components/TopBar";

/**
 * Mobile burger drawer — pinned 2026-12-08 after Esta pointed out that
 * some nav items are hidden on mobile: the bottom tab bar has only 5 tabs
 * and "How it works" lives only in the desktop sidebar, so it is
 * unreachable on phones ("You could make one like DESK but not exactly.
 * Burger? The bottom one is good but more will cramp."). The drawer is
 * the overflow menu, not a replacement for the tab bar — the tab bar
 * stays exactly as is and is not touched here.
 *
 * Effects never run under renderToStaticMarkup, so these pin the
 * rendered states (closed renders nothing; open renders the full nav
 * with the right links and active state). The open/close interaction
 * (tap, overlay, ×, Escape, scroll lock) lives in the component and is
 * verified by the live screenshot.
 */
const mockPathname = vi.hoisted(() => ({ current: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname.current,
}));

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

const REAL_ROUTES = ["/", "/top-whales", "/market", "/hunt", "/stats", "/how-it-works"];

describe("MobileDrawer", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(<MobileDrawer open={false} onClose={() => {}} />);
    expect(html).toBe("");
  });

  it("renders the full nav with real routes when open, including How it works", () => {
    const html = renderToStaticMarkup(<MobileDrawer open={true} onClose={() => {}} />);
    for (const route of REAL_ROUTES) {
      expect(html).toContain(`href="${route}"`);
    }
    expect(html).toContain("How it works");
    expect(html).toContain("Leaderboard");
    expect(html).toContain("Hunter");
    expect(html).toContain("Betting Floor");
    expect(html).toContain("Position Reports");
    expect(html).toContain("Stats");
  });

  it("has no soon / placeholder items", () => {
    const html = renderToStaticMarkup(<MobileDrawer open={true} onClose={() => {}} />);
    expect(html).not.toContain("Tools");
    expect(html).not.toContain("soon");
    expect(html).not.toContain("coming later");
  });

  it("highlights the active route and offers a close control", () => {
    mockPathname.current = "/how-it-works";
    const html = renderToStaticMarkup(<MobileDrawer open={true} onClose={() => {}} />);
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="Close menu"');
    expect(html).toContain('role="dialog"');
    mockPathname.current = "/";
  });

  it("is labelled as the menu and carries the live footer", () => {
    const html = renderToStaticMarkup(<MobileDrawer open={true} onClose={() => {}} />);
    expect(html).toContain('aria-label="Menu"');
    expect(html).toContain("Live on Phoenix + Jupiter");
  });
});

describe("TopBar burger button", () => {
  it("renders a mobile-only hamburger button before the price", () => {
    const html = renderToStaticMarkup(<TopBar />);
    expect(html).toContain('aria-label="Open menu"');
    expect(html).toContain("md:hidden");
    // The drawer starts closed, so no dialog markup is present.
    expect(html).not.toContain('role="dialog"');
  });
});
