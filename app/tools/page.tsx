import Link from "next/link";
import { ArrowRight, LineChart, Share2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { IconKeeper, IconLiquidation } from "@/components/icons";

/**
 * Tools hub — one card per tool that works. No "coming soon" cards, no
 * placeholders: a tool appears here only once it is live.
 */
export default function ToolsPage() {
  return (
    <main>
      <header className="mt-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">Ratio · Tools</p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Tools.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Live reads on the whale board — what the data says, not what it guesses.
        </p>
      </header>

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link href="/tools/liq-map" className="block rounded-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
          <Card className="h-full transition-colors hover:border-eruption/40 hover:bg-panel2">
            <CardHeader>
              <span className="flex items-center gap-2">
                <IconLiquidation className="h-5 w-5 text-eruption" aria-hidden />
                <CardTitle>Liquidation Map</CardTitle>
              </span>
              <Badge tone="live" dot>
                Live
              </Badge>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Where the whales get rekt — SOL liquidation levels from the live board, sized by
                tracked whale size.
              </CardDescription>
              <span className="mt-3 inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption">
                Open the map <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
        <Link href="/tools/resolutions" className="block rounded-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
          <Card className="h-full transition-colors hover:border-eruption/40 hover:bg-panel2">
            <CardHeader>
              <span className="flex items-center gap-2">
                <IconKeeper className="h-5 w-5 text-eruption" aria-hidden />
                <CardTitle>Resolution Explorer</CardTitle>
              </span>
              <Badge tone="live" dot>
                Live
              </Badge>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Every resolved market, verifiable — outcome, liquidation price, window evidence
                and the resolve tx.
              </CardDescription>
              <span className="mt-3 inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption">
                Check the outcomes <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
        <Link href="/tools/amm" className="block rounded-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
          <Card className="h-full transition-colors hover:border-eruption/40 hover:bg-panel2">
            <CardHeader>
              <span className="flex items-center gap-2">
                <LineChart className="h-5 w-5 text-eruption" aria-hidden />
                <CardTitle>Market Maker View</CardTitle>
              </span>
              <Badge tone="live" dot>
                Live
              </Badge>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Every market is seeded and priced by our own pm-AMM — the live price curve,
                pool liquidity, and what a bet your size does to the price.
              </CardDescription>
              <span className="mt-3 inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption">
                See the curve <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
        <Link href="/tools/blinks" className="block rounded-xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60">
          <Card className="h-full transition-colors hover:border-eruption/40 hover:bg-panel2">
            <CardHeader>
              <span className="flex items-center gap-2">
                <Share2 className="h-5 w-5 text-eruption" aria-hidden />
                <CardTitle>Blinks</CardTitle>
              </span>
              <Badge tone="gold" dot>
                Beta
              </Badge>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Every open market is a shareable Solana Action — paste the link in X or Discord
                and it becomes REKT / SURVIVE buttons. Dial.to unfurl not yet verified on the
                live site.
              </CardDescription>
              <span className="mt-3 inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption">
                Share a market <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </span>
            </CardContent>
          </Card>
        </Link>
      </div>
    </main>
  );
}
