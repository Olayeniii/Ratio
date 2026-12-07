"use client";

import { useEffect, useState } from "react";
import { tickChange } from "@/lib/position";
import { LiveFeedSkeleton } from "@/components/ui/Skeleton";

interface Tick {
  at: string;
  price: number;
  change: { delta: number; pct: number } | null;
}

/**
 * Live Feed strip — session price ticks from the on-chain Pyth push feed,
 * polled every 15s, plus the latest hunt scan line. Every entry is real
 * data observed in this session; nothing is invented. (The ChatGPT reference
 * invented "Whale position crossed 15% to liquidation · 2m ago" — this strip
 * only ever shows ticks and hunt facts that actually happened here.)
 */
export default function LiveFeed({ huntLine }: { huntLine: string | null }) {
  const [ticks, setTicks] = useState<Tick[]>([]);

  useEffect(() => {
    let alive = true;
    let prev: number | null = null;
    const load = async () => {
      try {
        const res = await fetch("/api/price");
        if (!res.ok) return;
        const j = await res.json();
        if (!alive || typeof j.price !== "number") return;
        const change = tickChange(prev, j.price);
        prev = j.price;
        const at = new Date().toLocaleTimeString("en-GB");
        setTicks((t) => [{ at, price: j.price, change }, ...t].slice(0, 5));
      } catch {
        /* best-effort strip */
      }
    };
    load();
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <section aria-label="Live feed" className="mt-6 overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-molten blink" aria-hidden />
        <h2 className="text-[12px] font-bold uppercase tracking-wider">Live Feed</h2>
        <span className="font-mono text-[11px] text-dim">· Pyth push ticks, this session</span>
      </div>
      <ul className="divide-y divide-line font-mono text-[11px] leading-relaxed">
        {huntLine && (
          <li className="px-4 py-2 text-dim">
            <span className="text-ash">Hunt</span> · {huntLine}
          </li>
        )}
        {ticks.length === 0 && <LiveFeedSkeleton />}
        {ticks.map((t, i) => (
          <li key={`${t.at}-${i}`} className="flex items-center gap-2 px-4 py-2">
            <span className="text-dim">{t.at}</span>
            <span className="text-bone">SOL ${t.price.toFixed(2)}</span>
            {t.change && (
              <span className={t.change.delta >= 0 ? "text-molten" : "text-lava"}>
                {t.change.delta >= 0 ? "+" : ""}
                {t.change.delta.toFixed(2)} ({t.change.pct >= 0 ? "+" : ""}
                {t.change.pct.toFixed(2)}%)
              </span>
            )}
            {i === 0 && <span className="ml-auto text-dim">latest</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
