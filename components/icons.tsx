/**
 * Ratio icons — custom SVG, one system, not a mix of Lucide defaults.
 *
 * Every icon: 24×24 viewBox, stroke 1.75, round caps/joins, currentColor.
 * One size scale (h-4 w-4 default in context), one colour system (Ash
 * neutral, Molten Gold live, Lava danger). No emoji as icons.
 *
 * These are the icons whose meaning is Ratio-specific — hunt, liquidation,
 * survive, distance, keeper, burner wallet, traction. Lucide stays only
 * where it is genuinely the right icon (navigation arrows, Check, the
 * loading spinner, TrendingUp/TrendingDown for long/short direction,
 * Activity for the live price pulse, ListOrdered for the ranked list,
 * Wrench for the not-yet-built Tools nav).
 *
 * The logo/mark is NOT here — the final logo is the ChatGPT production
 * package (Pressure Mark, refinement B, landed 2026-12-07 17:18): see
 * public/ratio-logo-dark.svg, public/ratio-symbol-dark.svg, app/icon.svg.
 * The interim R mark is retired and deleted.
 */

interface IconProps {
  className?: string;
  /** Set false only when the icon carries meaning on its own. */
  decorative?: boolean;
}

function Base({
  className = "h-4 w-4",
  decorative = true,
  label,
  children,
}: IconProps & { label?: string; children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
    >
      {children}
    </svg>
  );
}

/** Hunt — a crosshair target cut by the breach slash, top-right. */
export function IconHunt(props: IconProps) {
  return (
    <Base {...props} label="Hunt">
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <path d="M17.2 6.8 21 3" />
    </Base>
  );
}

/**
 * Liquidation — a bold arrow crashes straight down through the floor,
 * which is broken where the arrow passes. The breach is the point:
 * the price did not stop at the floor, it went through it.
 * Redrawn 2026-12-08: the old crash-line was too thin to read at 16px.
 */
export function IconLiquidation(props: IconProps) {
  return (
    <Base {...props} label="Liquidation">
      <path d="M3 18h6M15 18h6" />
      <path d="M12 3v10" />
      <path d="M8 13l4 6 4-6" />
    </Base>
  );
}

/** Survive — the price dips to the floor, touches it, and springs back up. */
export function IconSurvive(props: IconProps) {
  return (
    <Base {...props} label="Survive">
      <path d="M3 19h18" />
      <path d="M4 5l5 10 3 4 3-4 5-10" />
    </Base>
  );
}

/** Distance to liquidation — the gap between two levels, measured. */
export function IconDistance(props: IconProps) {
  return (
    <Base {...props} label="Distance to liquidation">
      <path d="M4 6h16M4 18h16" />
      <path d="M12 8v8" />
      <path d="M10 10l2-2 2 2M10 14l2 2 2-2" />
    </Base>
  );
}

/** Keeper — a radar sweep polling the ring: auto-resolve, no human. */
export function IconKeeper(props: IconProps) {
  return (
    <Base {...props} label="Keeper">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 6 2.6" />
      <path d="M12 12l6-5.4" />
      <circle cx="18" cy="6.6" r="1.2" fill="currentColor" stroke="none" />
    </Base>
  );
}

/**
 * Burner wallet — a wallet with a timer badge: ephemeral, funded for one
 * demo session, then thrown away. The timer is the point, not the wallet.
 */
export function IconBurner(props: IconProps) {
  return (
    <Base {...props} label="Burner wallet">
      <rect x="2.5" y="8" width="19" height="11" rx="2.5" />
      <path d="M2.5 12.5H8" />
      <circle cx="18" cy="4.5" r="3" />
      <path d="M18 2.8v1.7l1.4 1" />
    </Base>
  );
}

/** Traction — two opposing trades: one buys, one sells. */
export function IconTraction(props: IconProps) {
  return (
    <Base {...props} label="Simulate traction">
      <path d="M8 19V6M5.5 8.5L8 6l2.5 2.5" />
      <path d="M16 5v13M13.5 15.5L16 18l2.5-2.5" />
    </Base>
  );
}

/** Collapse chevron — sidebar toggle, points toward the rail's edge. */
export function IconChevronLeft(props: IconProps) {
  return (
    <Base {...props} label="Collapse sidebar">
      <path d="M14.5 5.5 8.5 12l6 6.5" />
    </Base>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <Base {...props} label="Expand sidebar">
      <path d="M9.5 5.5 15.5 12l-6 6.5" />
    </Base>
  );
}
