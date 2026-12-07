import type { ReactNode } from "react";

/**
 * Stat — one labelled number, the unit Hyperliquid / dYdX / Jupiter all
 * build their position rows from: a small uppercase label, one big
 * value, an optional hint. Label + value + hint, never a bare number.
 */
export default function Stat({
  label,
  value,
  hint,
  valueClassName = "text-bone",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  valueClassName?: string;
}) {
  return (
    <span className="min-w-0">
      <span className="block font-mono text-[10px] uppercase tracking-widest text-dim">{label}</span>
      <span className={`mt-1 block truncate font-mono text-[19px] font-bold leading-none ${valueClassName}`}>
        {value}
      </span>
      {hint !== undefined && (
        <span className="mt-1 block font-mono text-[10px] text-dim">{hint}</span>
      )}
    </span>
  );
}
