import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { listMarketsWithProven } from "@/lib/markets";
import { resolvedMarkets } from "@/lib/resolutions";
import MethodNote from "@/components/MethodNote";
import ResolutionList from "@/components/ResolutionList";

/**
 * Resolution Explorer — every resolved market, verifiable.
 *
 * One card per resolved market: outcome (REKT = the whale was
 * liquidated, SURVIVE = the position held past the deadline),
 * liquidation price (an estimate, labelled as such), the window
 * low/high the outcome was decided on, the evidence source, and the
 * resolve tx on Solana Explorer (devnet).
 */
export default async function ResolutionsPage() {
  const markets = resolvedMarkets(await listMarketsWithProven());
  return (
    <main>
      <Link href="/tools" className="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Back to Tools
      </Link>
      <header className="mt-3">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Tools · Resolution Explorer
        </p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Every outcome,</span>{" "}
          <span className="text-eruption">verifiable.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Resolved markets, with the evidence behind each outcome — liquidation price, window,
          source, and the resolve tx.
        </p>
      </header>

      <ResolutionList markets={markets} />

      {markets.length > 0 && (
        <div className="mt-6">
          <MethodNote label="How a resolution is evidenced">
            Liquidation prices are venue-reported or derived estimates, not exchange-confirmed
            triggers. The window low/high come from Pyth Pro History 1m candles over the market
            window when the keeper recorded them; a market resolved on a push price alone says
            so instead of showing a range. The resolve tx is on Solana devnet.
          </MethodNote>
        </div>
      )}
    </main>
  );
}
