"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Activity, Menu } from "lucide-react";
import Badge from "@/components/ui/Badge";
import MobileDrawer from "@/components/MobileDrawer";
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
 * a devnet stakes pill next to it, on every viewport. On phones the
 * pill shortens to "Devnet · mUSDC stakes" and Connect shortens to
 * "Connect" so the two share one row instead of stacking. When a wallet is
 * connected, it moves up to row 1, right of LIVE (address + × to
 * disconnect on phones), and Connect leaves row 2.
 */
export default function TopBar() {
  const { connected } = useWallet();
  const [drawerOpen, setDrawerOpen] = useState(false);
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
    <>
    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-line bg-panel px-3 py-2.5 shadow-card sm:gap-x-3 sm:px-4">
      {/* Burger — mobile only (md:hidden). The bottom tab bar keeps its 5
          tabs; this opens the overflow drawer for what the bar cannot fit
          (above all "How it works", which is otherwise unreachable on
          phones). Left of the logo so it is thumb-reachable and obvious. */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label="Open menu"
        aria-expanded={drawerOpen}
        aria-controls="mobile-drawer"
        className="flex shrink-0 items-center justify-center rounded-lg border border-line bg-panel2 p-2 text-bone hover:bg-panel focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 md:hidden"
      >
        <Menu className="h-[22px] w-[22px]" aria-hidden />
      </button>
      {/* Logo at the top left of the bar on phones only — the sidebar is
          hidden below sm, so the bar is the only chrome. Symbol only (the
          full lockup + price + LIVE do not fit one 390px row); the sidebar
          keeps the full lockup on sm+. */}
      <a href="/" aria-label="Ratio — home" className="flex shrink-0 items-center sm:hidden">
        <img src="/ratio-symbol-dark.svg" alt="Ratio" className="h-7 w-7" />
      </a>
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap font-mono text-[13px]">
        <Activity className="h-4 w-4 shrink-0 text-molten" aria-hidden />
        <span className="shrink-0 font-bold uppercase tracking-wider text-ash">SOL/USD</span>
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
        {price !== null && firstPrice !== null && price !== firstPrice && (
          <span className={`shrink-0 ${price >= firstPrice ? "text-molten" : "text-lava"}`}>
            {tickChange(firstPrice, price)!.pct >= 0 ? "+" : ""}
            {tickChange(firstPrice, price)!.pct.toFixed(2)}%
            <span className="hidden min-[420px]:inline"> · session</span>
          </span>
        )}
        {ageSecs !== null && <span className="hidden shrink-0 text-[11px] text-dim sm:inline">· {ageSecs}s ago · Pyth push</span>}
      </span>
      {/* LIVE = live price DATA. "DATA" hides below 420px so the connected
          wallet fits on row 1 next to it on phones. */}
      <Badge tone="live" dot title="Live price data — Solana devnet, mUSDC stakes only">
        <span className="blink" aria-hidden>
          LIVE
        </span>
        <span className="hidden min-[420px]:inline"> DATA</span>
      </Badge>
      {/* Connected wallet lives on row 1, right of LIVE (Esta 2026-12-07
          22:33) — address + a compact × to disconnect on phones, full
          Disconnect text on sm+. When disconnected, nothing renders here;
          the Connect button stays on row 2 next to the devnet pill. */}
      {connected && (
        <span className="flex w-auto shrink-0">
          <WalletConnectButton size="sm" className="w-auto" />
        </span>
      )}
      {/* Line break on phones only: the devnet pill + Connect always start
          row 2 on mobile (logo + price + LIVE + wallet own row 1), so the
          row can never overflow under the LIVE badge. Hidden on sm+, where
          the bar is a single row. */}
      <div className="basis-full sm:hidden" aria-hidden />
      {/* DEVNET pill: inline, sized to content, on the SAME row as Connect
          on phones — shortened to "Devnet · mUSDC stakes" below sm so the
          two fit side by side at 360–430px. Full text returns on sm+.
          It never hides and never takes a full-width row. */}
      <span className="flex w-auto">
        <span className="rounded-full border border-eruption/60 bg-eruption/10 px-2 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-eruption">
          <span className="sm:hidden">Devnet · mUSDC stakes</span>
          <span className="hidden sm:inline">Solana devnet · mUSDC stakes</span>
        </span>
      </span>
      {/* Connect (disconnected only): compact, sized to content, next to the
          devnet pill — never a full-width row on phones (the old full-width
          button stacked the bar into three tall rows). On sm+ it stays on
          the top row. The extra ml-2 keeps it a touch further from the pill
          than the container gap alone. When connected, this renders nothing;
          the wallet sits on row 1 instead. */}
      {!connected && (
        <span className="ml-2 flex w-auto">
          <WalletConnectButton size="sm" className="w-auto" />
        </span>
      )}
    </div>
    <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </>
  );
}
