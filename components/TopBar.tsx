"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity } from "lucide-react";
import Badge from "@/components/ui/Badge";
import WalletConnectButton from "@/components/WalletConnectButton";
import { TopBarSkeleton } from "@/components/ui/Skeleton";
import { tickChange } from "@/lib/position";

/**
 * Top bar: live SOL/USD from the on-chain Pyth push feed, refreshed every 15s.
 * Shows price + age + LIVE badge only. There is NO 24h change source wired
 * (the ChatGPT reference invented "+2.41%") and NO invented wallet address —
 * the reference's "0x4F…9aD" is an Ethereum-style address, not a Solana
 * address. The only address shown is the user's own connected wallet, via
 * WalletConnectButton, truncated from their real public key.
 */
export default function TopBar() {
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
    <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-2.5 shadow-card">
      <span className="flex min-w-0 items-center gap-2 font-mono text-[13px]">
        <Activity className="h-4 w-4 shrink-0 text-molten" aria-hidden />
        <span className="text-ash">SOL/USD</span>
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
          <span key={lastTick?.toISOString() ?? "none"} className="tick-fade font-bold text-bone">
            ${price.toFixed(2)}
          </span>
        )}
        {price !== null && firstPrice !== null && price !== firstPrice && (
          <span className={price >= firstPrice ? "text-molten" : "text-lava"}>
            {tickChange(firstPrice, price)!.pct >= 0 ? "+" : ""}
            {tickChange(firstPrice, price)!.pct.toFixed(2)}% · session
          </span>
        )}
        {ageSecs !== null && <span className="hidden text-[11px] text-dim sm:inline">· {ageSecs}s ago · Pyth push</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <WalletConnectButton size="sm" />
        <Badge tone="live" dot>
          <span className="blink" aria-hidden>
            LIVE
          </span>
        </Badge>
        <span className="hidden rounded-full border border-line px-2 py-1 font-mono text-[11px] text-dim sm:inline">
          SOLANA DEVNET · PLAY MONEY
        </span>
      </span>
    </div>
  );
}
