"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { Activity, HelpCircle, User } from "lucide-react";
import Badge from "@/components/ui/Badge";
import WalletConnectButton from "@/components/WalletConnectButton";
import { TopBarSkeleton } from "@/components/ui/Skeleton";
import { tickChange } from "@/lib/position";

/**
 * Top bar: live SOL/USD from the on-chain Pyth push feed, refreshed every 15s.
 * Shows price + session change + age + LIVE DATA badge only. There is NO 24h
 * change source wired (the ChatGPT reference invented "+2.41%") and NO
 * invented wallet address — the reference's "0x4F…9aD" is an Ethereum-style
 * address, not a Solana address. The only address shown is the user's own
 * connected wallet, via WalletConnectButton, truncated from their real
 * public key.
 *
 * LIVE means live price DATA, never live money: the bar always carries
 * a devnet stakes pill next to it, on every viewport.
 *
 * Mobile layout (Esta 2026-12-08 08:49, after the drawer proved redundant
 * — 5 of its 6 links were already in the bottom tab bar): no hamburger,
 * no drawer. Row 1 is the main header — logo far left, ? next to
 * Connect far right. Row 2 is a slim sub-header strip — the SOL/USD
 * ticker + LIVE badge + devnet pill on one line, so the page headline
 * is not pushed halfway down the screen. LIVE sits in row 2 on mobile
 * to match desktop (Esta 2026-12-08 09:08), where it sits with the
 * price. The "?" button is the only drawer link that was not in the
 * tab bar (How it works); it sits in row 1 next to Connect. On sm+
 * the sub-header dissolves (contents) and the bar is a single row:
 * price, LIVE, ?, pill, Connect.
 *
 * My Bets lives in row 1 as a profile (User) icon immediately left of
 * the wallet button — connected or not (Esta 2026-12-09: the 7th
 * bottom tab crowded the mobile bar). Same icon-button grammar as "?",
 * Molten when on /my-bets. It never enters the row-2 strip, so the
 * ticker keeps its full width.
 */
export default function TopBar() {
  const { connected } = useWallet();
  const pathname = usePathname();
  const onMyBets = pathname === "/my-bets";
  const myBetsIcon = (
    <a
      href="/my-bets"
      aria-label="My bets"
      aria-current={onMyBets ? "page" : undefined}
      title="My bets"
      className={`flex shrink-0 items-center justify-center rounded-lg border p-1.5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${
        onMyBets ? "border-eruption/60 bg-panel2 text-molten" : "border-line bg-panel2 text-bone hover:bg-panel"
      }`}
    >
      <User className="h-4 w-4" aria-hidden />
    </a>
  );
  const [price, setPrice] = useState<number | null>(null);
  const [ageSecs, setAgeSecs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTick, setLastTick] = useState<Date | null>(null);
  const [firstPrice, setFirstPrice] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/price");
      if (!res.ok) throw new Error("price unavailable");
      const j = await res.json();
      setPrice(j.price);
      setAgeSecs(j.ageSecs ?? null);
      setError(null);
      setLastTick(new Date());
      setFirstPrice((f) => (f === null ? j.price : f));
    } catch {
      setError("SOL price unavailable");
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const guarded = () => {
      if (alive) void load();
    };
    guarded();
    const t = setInterval(() => {
      if (!document.hidden) guarded();
    }, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [load]);

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-line bg-panel px-3 py-2.5 shadow-card sm:gap-x-3 sm:px-4">
      {/* Logo at the top left of the bar on phones only — the sidebar is
          hidden below sm, so the bar is the only chrome. Symbol only (the
          full lockup does not fit one 360px row); the sidebar keeps the
          full lockup on sm+. */}
      <a href="/" aria-label="Ratio — home" className="order-1 flex shrink-0 items-center sm:hidden">
        <img src="/ratio-symbol-dark.svg" alt="Ratio" className="h-7 w-7" />
      </a>
      {/* "?" — How it works, in row 1 next to Connect. This is the one
          drawer link that was not already in the bottom tab bar; the
          drawer itself is gone (redundant with the tab bar). */}
      <a
        href="/how-it-works"
        aria-label="How it works"
        title="How it works"
        className="order-3 flex shrink-0 items-center justify-center rounded-lg border border-line bg-panel2 p-1.5 text-bone hover:bg-panel focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
      >
        <HelpCircle className="h-4 w-4" aria-hidden />
      </a>
      {/* Connect (disconnected) / connected wallet — far right on row 1.
          On phones the address + × sits here; on sm+ it is the last item
          of the single row. The My Bets profile icon sits immediately
          left of the wallet button in both states, same icon-button
          grammar as "?", Molten while on /my-bets. */}
      {connected && (
        <span className="order-4 ml-auto flex w-auto shrink-0 items-center gap-1.5 sm:order-5 sm:ml-0">
          {myBetsIcon}
          <WalletConnectButton size="sm" className="w-auto" />
        </span>
      )}
      {!connected && (
        <span className="order-4 ml-auto flex w-auto shrink-0 items-center gap-1.5 sm:order-5 sm:ml-2">
          {myBetsIcon}
          <WalletConnectButton size="sm" className="w-auto" />
        </span>
      )}
      {/* Sub-header — one slim line on mobile: the SOL/USD ticker +
          LIVE badge + devnet pill, behind a hairline so it reads as a
          status strip rather than a second header row. On sm+ it
          dissolves (contents) and the ticker + LIVE + pill join the
          single row: price, LIVE, ?, pill, Connect. */}
      <div className="order-5 flex min-w-0 basis-full items-center gap-2 border-t border-line pt-2 sm:contents sm:border-0 sm:pt-0">
        <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap font-mono text-[13px] sm:order-1">
          <Activity className="hidden h-4 w-4 shrink-0 text-molten sm:block" aria-hidden />
          {/* The SOL/USD label hides below 420px: with LIVE now in the
              strip, the ticker only gets ~62px at 360px and the price
              itself was clipped (probe 2026-12-08: ticker 62px wide,
              content 114px). The price number is what matters on a
              phone; the label returns at 420px+, and desktop is
              untouched. */}
          <span className="hidden shrink-0 font-bold uppercase tracking-wider text-ash min-[420px]:inline">SOL/USD</span>
          {price === null && !error && <TopBarSkeleton />}
          {price === null && error && (
            <span className="flex items-center gap-2">
              <span className="text-lava">{error}</span>
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-md border border-line px-2 py-0.5 font-mono text-[11px] text-bone hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
              >
                Retry
              </button>
            </span>
          )}
          {price !== null && (
            <span key={lastTick?.toISOString() ?? "none"} className="tick-fade shrink-0 font-bold text-bone">
              ${price.toFixed(2)}
            </span>
          )}
          {/* Session change is sm+ only — the sub-header strip is tight
              at 360px and the price itself is the point. */}
          {price !== null && firstPrice !== null && price !== firstPrice && (
            <span className={`hidden shrink-0 sm:inline ${price >= firstPrice ? "text-molten" : "text-lava"}`}>
              {tickChange(firstPrice, price)!.pct >= 0 ? "+" : ""}
              {tickChange(firstPrice, price)!.pct.toFixed(2)}%
              <span className="hidden min-[420px]:inline"> · session</span>
            </span>
          )}
          {ageSecs !== null && <span className="hidden shrink-0 text-[11px] text-dim sm:inline">· {ageSecs}s ago · Pyth push</span>}
        </span>
        {/* LIVE = live price DATA, in the sub-header strip with the
            price — on mobile and on desktop alike (Esta 2026-12-08
            09:08). "DATA" hides below 420px so the strip fits on
            phones. sm:order-2 keeps the desktop single-row order:
            price, LIVE, ?, pill, Connect. */}
        <Badge tone="live" dot title="Live price data — Solana devnet, mUSDC stakes only" className="shrink-0 sm:order-2">
          <span className="blink" aria-hidden>
            LIVE
          </span>
          <span className="hidden min-[420px]:inline"> DATA</span>
        </Badge>
        {/* DEVNET pill: inline, sized to content — shortened to
            "Devnet · mUSDC stakes" below sm so it fits the strip at
            360px. Full text returns on sm+. It never hides and never
            takes a full-width row. */}
        <span className="flex w-auto shrink-0 sm:order-4">
          <span className="rounded-full border border-eruption/60 bg-eruption/10 px-2 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-eruption">
            <span className="sm:hidden">Devnet · mUSDC stakes</span>
            <span className="hidden sm:inline">Solana devnet · mUSDC stakes</span>
          </span>
        </span>
      </div>
    </div>
  );
}
