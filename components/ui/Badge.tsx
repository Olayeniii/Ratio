import type { ReactNode } from "react";

/**
 * Badge — pill (rounded-full) status labels. Colour is never the sole
 * indicator: every badge carries text (LIVE / DEMO / SHORT / 6.7x) and,
 * where it matters, an icon or a dot beside it.
 */
type Tone = "live" | "demo" | "danger" | "gold" | "neutral";

const tones: Record<Tone, string> = {
  live: "border border-molten/60 text-molten",
  demo: "border border-gold/60 text-gold",
  danger: "border border-lava/60 text-lava",
  gold: "border border-gold/60 text-gold",
  neutral: "border border-line text-dim",
};

export default function Badge({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${tones[tone]} ${className}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}
