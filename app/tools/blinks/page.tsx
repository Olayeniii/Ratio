import Link from "next/link";
import { ArrowLeft, Share2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

/**
 * Blinks — bet on a whale market from a link.
 *
 * Every open market has a Solana Action at
 * /api/actions/market/[id]. Share its dial.to link anywhere Blinks
 * unfurl (X, Discord, Telegram) and it becomes REKT / SURVIVE buttons
 * that hand the wallet an unsigned bet transaction to sign — the same
 * prepare path as the in-app wallet trade, no duplicate swap logic.
 *
 * Beta: the action endpoint is tested locally (metadata, open-market
 * gating, unsigned-tx build with mocked chain data), but the dial.to
 * unfurl against the deployed action is not yet verified — that needs
 * the action live on ratio.iyforge.xyz first.
 */
const SITE = "https://ratio.iyforge.xyz";

export default function BlinksPage() {
  return (
    <main>
      <Link
        href="/tools"
        className="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-dim hover:text-bone"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to Tools
      </Link>
      <header className="mt-3">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">Tools · Blinks</p>
        <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-tight">
          <span className="text-bone">Bet from</span> <span className="text-eruption">a link.</span>
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Every open market is a Solana Action. Share the link, and anyone can bet REKT or SURVIVE
          without opening the app.
        </p>
        <p className="mt-3">
          <Badge tone="gold" dot>
            Beta
          </Badge>
        </p>
      </header>

      <div className="mt-6 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>How it works</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="list-decimal space-y-2 pl-5 font-mono text-[12px] leading-relaxed text-ash">
              <li>
                <span className="text-bone">Share the Blink.</span> On any open market, hit
                “Share as Blink” — it copies a dial.to link for that market.
              </li>
              <li>
                <span className="text-bone">It unfurls into buttons.</span> Where Blinks are
                supported, the link becomes REKT / SURVIVE buttons for 5, 25 or 100 mUSDC, plus a
                custom amount.
              </li>
              <li>
                <span className="text-bone">The wallet signs.</span> The action returns an
                unsigned transaction; the bettor&apos;s wallet signs and sends it. Ratio never
                sees their keys and never sends a trade itself.
              </li>
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>The link</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-[12px] leading-relaxed text-ash">
              The shareable link wraps the action URL:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-ink p-3 font-mono text-[11px] leading-relaxed text-bone">
              {`https://dial.to/?action=solana-action:${SITE}/api/actions/market/<market-id>`}
            </pre>
            <p className="mt-3 font-mono text-[12px] leading-relaxed text-ash">
              The action itself lives at{" "}
              <span className="text-bone">/api/actions/market/[id]</span> — GET for the metadata,
              POST with an account for the transaction. Clients discover it via{" "}
              <span className="text-bone">/actions.json</span> at the site root.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What you can bet</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 font-mono text-[12px] leading-relaxed text-ash">
              <li>
                <span className="font-bold text-lava">REKT</span> — the whale gets liquidated
                before the deadline (YES side).
              </li>
              <li>
                <span className="font-bold text-molten">SURVIVE</span> — the whale survives to the
                deadline (NO side).
              </li>
              <li>Preset sizes: 5, 25 or 100 mUSDC. Custom amounts: 1–1000 mUSDC.</li>
              <li>Solana devnet · mUSDC stakes, no real money.</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rules</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 font-mono text-[12px] leading-relaxed text-ash">
              <li>
                <span className="text-bone">Open markets only.</span> A resolved or expired
                market returns an error, never a transaction.
              </li>
              <li>
                <span className="text-bone">Same prepare path.</span> Blinks build bets through
                the same unsigned-tx builder as the in-app wallet trade.
              </li>
              <li>
                <span className="text-bone">No sending.</span> The action endpoint only builds
                transactions. Nothing is recorded until the signed tx confirms on-chain.
              </li>
            </ul>
            <p className="mt-4 flex items-center gap-2 font-mono text-[12px] text-dim">
              <Share2 className="h-4 w-4 text-eruption" aria-hidden />
              Find the button on any open market card.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
