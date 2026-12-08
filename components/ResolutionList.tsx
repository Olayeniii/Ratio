import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { MarketMeta } from "@/lib/markets";
import {
  evidenceSource,
  explorerTxUrl,
  formatUsd,
  outcomeOf,
  shortMarketId,
  shortSignature,
  shortWallet,
  windowEvidence,
} from "@/lib/resolutions";
import Badge from "@/components/ui/Badge";
import { IconKeeper, IconLiquidation, IconSurvive } from "@/components/icons";

/**
 * Resolution list — one card per resolved market.
 *
 * Honesty rule: a market whose resolution never recorded window evidence
 * says "Window evidence not recorded" — the list never invents a range.
 * The proven 2026-12-07 record, for example, was resolved on a Pyth
 * push price alone. Liquidation prices are estimates, labelled as such.
 */

/** Deterministic UTC date, e.g. "07 Dec 2026". */
function shortDate(iso: string): string {
  return new Date(iso).toUTCString().slice(5, 16);
}

function OutcomeBadge({ market }: { market: MarketMeta }) {
  const outcome = outcomeOf(market);
  if (outcome === "REKT") {
    return (
      <Badge tone="danger">
        <IconLiquidation className="h-3.5 w-3.5" aria-hidden />
        REKT
      </Badge>
    );
  }
  return (
    <Badge tone="gold">
      <IconSurvive className="h-3.5 w-3.5" aria-hidden />
      SURVIVE
    </Badge>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-mono text-[10px] uppercase tracking-wider text-dim">{label}</p>
      <p className="mt-0.5 truncate font-mono text-[13px] font-bold text-bone">{children}</p>
    </div>
  );
}

export default function ResolutionList({ markets }: { markets: MarketMeta[] }) {
  if (markets.length === 0) {
    return (
      <div className="mt-6 rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5" role="status">
        <p className="flex items-center gap-2 text-[13px] font-bold">
          <IconKeeper className="h-4 w-4 text-molten" aria-hidden />
          No resolutions yet.
        </p>
        <p className="mt-1.5 font-mono text-[12px] leading-relaxed text-dim">
          Nothing has settled yet. When a market resolves, its outcome, window and resolve tx
          land here — verifiable, not taken on trust.
        </p>
        <Link
          href="/top-whales"
          className="mt-3 inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption hover:text-molten"
        >
          See the live board <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <ul className="mt-6 space-y-3">
      {markets.map((m) => {
        const window = windowEvidence(m);
        const sig = m.resolved!.txSignature;
        return (
          <li key={m.marketId} className="rounded-xl border border-line bg-panel p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="font-mono text-[12px] text-dim">
                Market <span className="font-bold text-bone">{shortMarketId(m)}</span>
                {" · "}
                <span className="text-bone">{shortWallet(m.walletAddress)}</span>
                {" · "}
                {m.symbol} {m.side} · ended {shortDate(m.deadline)}
              </p>
              <OutcomeBadge market={m} />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
              <Fact label="Liquidation price (est.)">{formatUsd(m.liquidation)}</Fact>
              <Fact label="Resolve price">{formatUsd(m.resolved!.price)}</Fact>
              <Fact label="Window low">
                {window ? formatUsd(window.low) : "Not recorded"}
              </Fact>
              <Fact label="Window high">
                {window ? formatUsd(window.high) : "Not recorded"}
              </Fact>
            </div>

            {!window && (
              <p className="mt-3 font-mono text-[11px] leading-relaxed text-dim">
                Window evidence not recorded — this market was resolved on the push price at
                resolve time, so no window range exists to show.
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3">
              <p className="font-mono text-[11px] text-dim">
                Evidence: <span className="text-bone">{evidenceSource(m)}</span>
              </p>
              <a
                href={explorerTxUrl(sig)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[12px] font-bold text-eruption hover:text-molten"
              >
                Resolve tx {shortSignature(sig)}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
