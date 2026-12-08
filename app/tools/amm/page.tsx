import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { pickDefaultMarket } from "@/lib/amm";
import { listMarketsWithProven } from "@/lib/markets";
import AmmExplorer from "@/components/AmmExplorer";

/**
 * Market Maker View — the pm-AMM behind every Ratio market.
 *
 * Default market: the first open market, otherwise the proven
 * historical record (shown closed). The live curve, liquidity and
 * slippage simulator live in AmmExplorer; this page only picks the
 * market list and renders the intro.
 */
export default async function AmmPage() {
  const markets = await listMarketsWithProven();
  const def = pickDefaultMarket(markets);
  return (
    <main>
      <Link
        href="/tools"
        className="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Back to Tools
      </Link>
      <header className="mt-3">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Tools · Market Maker View
        </p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">The market</span>{" "}
          <span className="text-eruption">maker.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Every Ratio market is seeded and priced by our own pm-AMM.
        </p>
      </header>

      <AmmExplorer markets={markets} defaultId={def?.marketId ?? null} />
    </main>
  );
}
