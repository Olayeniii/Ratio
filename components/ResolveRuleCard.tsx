import { Card } from "@/components/ui/Card";

/**
 * Resolve rule — stated exactly, including the early-close case.
 *
 * The settlement line is the honesty half: the market settles on its own
 * symbol's price crossing the snapshot liquidation price, a proxy for
 * liquidation — not on the liquidation event itself. A whale can add
 * collateral, close, or reverse before the price ever gets there.
 */
export default function ResolveRuleCard({ symbol = "SOL" }: { symbol?: string }) {
  return (
    <Card aria-label="Resolve rule" className="mt-4 p-4">
      <p className="text-[13px] font-bold leading-snug">
        REKT if {symbol} hits the whale&apos;s liquidation price before the deadline, otherwise SURVIVE.
      </p>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
        Whale closing early changes nothing — the price rule decides.
      </p>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
        Settlement is a proxy: {symbol} crossing the snapshot liquidation price — not the liquidation
        itself. The whale can still add collateral, close, or reverse.
      </p>
    </Card>
  );
}
