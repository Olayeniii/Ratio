"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Session sparkline — real Pyth push ticks observed in this session only,
 * polled from /api/price (the same source as TopBar and LiveFeed).
 * No invented history: until at least two ticks exist it says it is
 * collecting ticks. Ember line, faint volcanic fill, no axes, no labels.
 *
 * Fix 2026-12-07 17:43: the first version polled every 15s from mount and
 * needed 2 ticks before drawing anything, so for the first ~15s of any
 * fresh page load the right rail showed a bare pulsing box that read as a
 * blank/broken sparkline in screenshots (seen 2026-12-07 17:41, commit
 * eb25967). Now it collects fast (every 2s) until it can draw the line,
 * then drops to the normal 15s cadence, and the collecting state carries
 * visible text so it never reads as an empty box.
 */
export default function Sparkline() {
  const [prices, setPrices] = useState<number[]>([]);
  const countRef = useRef(0);
  const attemptsRef = useRef(0);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      attemptsRef.current += 1;
      try {
        const res = await fetch("/api/price");
        if (!res.ok) return;
        const j = await res.json();
        if (!alive || typeof j.price !== "number") return;
        setPrices((p) => {
          const next = [...p, j.price].slice(-24);
          countRef.current = next.length;
          return next;
        });
      } catch {
        /* best-effort */
      }
    };
    const schedule = () => {
      // Fast while we still cannot draw (max ~30s of 2s attempts, so a
      // dead API is not hammered forever), then the normal 15s cadence.
      const fast = countRef.current < 2 && attemptsRef.current <= 15;
      timer = setTimeout(async () => {
        if (!alive) return;
        await load();
        if (alive) schedule();
      }, fast ? 2000 : 15000);
    };
    load();
    schedule();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  if (prices.length < 2) {
    return (
      <div
        className="mt-2 flex h-12 items-center justify-between rounded-lg bg-line px-3"
        role="status"
        aria-label="Collecting price ticks for the sparkline"
      >
        <span className="text-xs text-dim">Collecting ticks…</span>
        <span className="h-2 w-16 animate-pulse rounded bg-bone/20" aria-hidden="true" />
      </div>
    );
  }
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const w = 280;
  const h = 48;
  const pts = prices.map((p, i) => {
    const x = (i / (prices.length - 1)) * w;
    const y = h - 4 - ((p - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(" ")} ${w},${h}`;
  const up = prices[prices.length - 1] >= prices[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 w-full" role="img" aria-label="SOL price, this session">
      <polygon points={area} fill={up ? "#FFAD43" : "#C93620"} fillOpacity="0.12" />
      <polyline points={pts.join(" ")} fill="none" stroke={up ? "#FFAD43" : "#C93620"} strokeWidth="1.5" />
    </svg>
  );
}
