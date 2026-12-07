import type { Side } from "@/lib/liquidation";

/**
 * DistanceGauge — the shared distance-to-liquidation hero.
 *
 * One component, three sizes: the Rekt Card's dramatic right-hand gauge
 * (`lg`), the Hunter's result rows (`md`), and the Hunter rail (`sm`).
 * The bar is flat Lava; its width is the signal — it fills as the whale
 * gets closer to rekt (100 − distance%). Red is danger only: the big %
 * turns Lava under 5%, Molten under 15%, and stays Bone otherwise — a
 * healthy position must not look like an emergency.
 *
 * Every number comes from the live mark and the snapshot's liquidation
 * price — nothing here is invented.
 */
export default function DistanceGauge({
  distancePct,
  mark,
  liquidation,
  side,
  size = "lg",
  className = "",
}: {
  /** 0–100, clamped; null while the live mark is still loading. */
  distancePct: number | null;
  mark: number | null;
  liquidation: number;
  side: Side;
  size?: "lg" | "md" | "sm";
  className?: string;
}) {
  const danger = distancePct !== null && distancePct < 5;
  const warm = distancePct !== null && !danger && distancePct < 15;
  const dollarsAway = mark !== null ? Math.abs(mark - liquidation) : null;

  const pctClass =
    size === "lg" ? "text-[56px] sm:text-[64px]" : size === "md" ? "text-[36px] sm:text-[40px]" : "text-[22px]";
  const barClass = size === "lg" ? "h-3" : size === "md" ? "h-2.5" : "h-2";

  return (
    <div className={className}>
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-dim">
        Distance to Liquidation
        {danger && <span className="font-bold text-lava">· Nearly rekt</span>}
      </p>
      <p
        className={`mt-1 font-mono font-bold leading-none ${pctClass} ${
          danger ? "text-lava" : warm ? "text-molten" : "text-bone"
        }`}
      >
        {distancePct !== null ? (
          `${distancePct.toFixed(1)}%`
        ) : (
          <span className="inline-block h-[0.9em] w-24 animate-pulse rounded-lg bg-line align-middle" role="status" aria-label="Loading distance" />
        )}
      </p>
      <div
        className={`mt-3 w-full overflow-hidden rounded-full bg-line ${barClass}`}
        role="progressbar"
        aria-valuenow={distancePct ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Distance to liquidation"
      >
        <div
          className={`h-full volcanic-heat ${danger ? "liq-danger" : ""}`}
          style={{ width: `${distancePct !== null ? Math.max(0, Math.min(100, 100 - distancePct)) : 0}%` }}
        />
      </div>
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
        {dollarsAway !== null && distancePct !== null ? (
          <>
            Mark is{" "}
            <span className="font-bold text-bone">
              ≈ ${dollarsAway.toFixed(2)} {side === "long" ? "above" : "below"}
            </span>{" "}
            the liquidation price — {distancePct.toFixed(1)}% away.
          </>
        ) : (
          "Waiting on the live mark price…"
        )}
        {danger && (
          <>
            {" "}
            <span className="font-bold text-lava">Under 5% — nearly rekt.</span>
          </>
        )}
      </p>
    </div>
  );
}
