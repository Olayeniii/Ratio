"use client";

import { Wallet } from "lucide-react";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { IconLiquidation, IconSurvive } from "@/components/icons";
import { rawToShares, type OutcomeBalancesState } from "@/lib/outcome-balances";
import type { MarketMeta } from "@/lib/markets";

/**
 * Your position in this market — read from chain, not from session.
 *
 * The market page used to show only the last trade of the current
 * session (lastTrade). Refresh and it was gone. The outcome tokens
 * are real SPL tokens in the connected wallet, so this card reads
 * them back: REKT (YES) and SURVIVE (NO) shares, and what they are
 * worth — open: what each side pays if it wins; resolved: the claim
 * on the winning side. Loading and RPC failure are honest states,
 * never a silent 0.
 */
export default function YourPosition({
  state,
  resolved,
  onRetry,
}: {
  state: OutcomeBalancesState;
  resolved: MarketMeta["resolved"];
  onRetry: () => void;
}) {
  const balances = state.status === "ready" ? state.balances : null;
  const yes = balances ? rawToShares(balances.yesRaw) : 0;
  const no = balances ? rawToShares(balances.noRaw) : 0;
  const hasHoldings = yes > 0 || no > 0;

  return (
    <Card aria-label="Your position in this market" className="mt-4 p-4 sm:p-5">
      <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider">
        <Wallet className="h-4 w-4 text-molten" />
        Your position
      </p>
      {state.status === "loading" && (
        <div role="status" aria-label="Reading your on-chain position" className="mt-3 space-y-2">
          <div aria-hidden className="h-4 w-48 animate-pulse rounded-lg bg-line" />
          <div aria-hidden className="h-3 w-64 animate-pulse rounded-lg bg-line" />
          <p className="font-mono text-[11px] text-dim">Reading your on-chain position…</p>
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" className="mt-3">
          <p className="font-mono text-[12px] leading-relaxed text-lava">
            Couldn&apos;t read your position from chain.
          </p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">{state.error}</p>
          <div className="mt-3">
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </div>
      )}
      {state.status === "ready" && !hasHoldings && (
        <p className="mt-2 font-mono text-[12px] leading-relaxed text-dim">
          You hold no REKT or SURVIVE in this market yet — bet above to open a position.
        </p>
      )}
      {state.status === "ready" && hasHoldings && (
        <div className="mt-3 space-y-2">
          {yes > 0 && (
            <p className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
              <span className="flex items-center gap-1.5 font-bold text-lava">
                <IconLiquidation className="h-4 w-4" /> {yes.toFixed(2)} REKT
              </span>
              <span className="text-dim">
                {resolved
                  ? resolved.winner === "yes"
                    ? `· claim ${yes.toFixed(2)} mUSDC`
                    : "· lost — 0"
                  : `· worth ${yes.toFixed(2)} mUSDC if REKT wins`}
              </span>
            </p>
          )}
          {no > 0 && (
            <p className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
              <span className="flex items-center gap-1.5 font-bold text-molten">
                <IconSurvive className="h-4 w-4" /> {no.toFixed(2)} SURVIVE
              </span>
              <span className="text-dim">
                {resolved
                  ? resolved.winner === "no"
                    ? `· claim ${no.toFixed(2)} mUSDC`
                    : "· lost — 0"
                  : `· worth ${no.toFixed(2)} mUSDC if SURVIVE wins`}
              </span>
            </p>
          )}
          {!resolved && (
            <p className="font-mono text-[11px] leading-relaxed text-dim">
              Read from your wallet on chain — survives a refresh. Winning shares pay 1 mUSDC each at claim.
            </p>
          )}
        </div>
      )}
      {resolved && state.status === "ready" && hasHoldings && (
        <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
          Claim the winning side in the keeper section below.
        </p>
      )}
    </Card>
  );
}
