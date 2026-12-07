import type { ReactNode } from "react";

/**
 * Badge — small rectangular status labels (Pressure Terminal: square
 * corners, mono uppercase). Colour is never the sole indicator: every
 * badge carries text (LIVE / DEMO / SHORT / 6.7x) and, where it matters,
 * an icon or a dot beside it.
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
  title,
  children,
  className = "",
}: {
  tone?: Tone;
  dot?: boolean;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${tones[tone]} ${className}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}
