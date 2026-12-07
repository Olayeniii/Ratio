"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";

/**
 * Methodology behind a closed toggle — never visible by default.
 * Esta 2026-12-07: no paragraph-length caveats on screen; the data and
 * one-word labels (est., LIVE, leaderboard only) carry the honesty, and
 * the method sits one tap away.
 */
export default function MethodNote({ label = "How this works", children }: { label?: string; children: ReactNode }) {
  return (
    <details className="mt-1">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-mono text-[11px] text-dim hover:text-bone [&::-webkit-details-marker]:hidden">
        <Info className="h-3 w-3" aria-hidden />
        {label}
      </summary>
      <div className="mt-1 font-mono text-[11px] leading-relaxed text-dim">{children}</div>
    </details>
  );
}
