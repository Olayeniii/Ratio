"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import ClaimButton from "@/components/ClaimButton";
import { IconLiquidation, IconSurvive } from "@/components/icons";
import { deadlineLabel, truncAddress } from "@/lib/liquidation";
import type { BetSummary } from "@/lib/outcome-balances";

/**
 * One bet on the My Bets view — presentational, no fetching. The
 * numbers come from betSummary (market metadata + the wallet's
 * on-chain outcome-token balances). A resolved market with winning
 * shares offers the claim button; an open one shows what each side
 * is worth if it wins; a lost one says so plainly.
 */

function fmtLeft(deadline: string, now: number): string {
  const secs = Math.max(0, Math.floor((new Date(deadline).getTime() - now) / 1000));
  if (secs <= 0) return "ended";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m left`;
  return `${secs}s left`;
}

export default function MyBetRow({ bet, now }: { bet: BetSummary; now: number }) {
  const router = useRouter();
  const open = () => router.push(`/market?marketId=${encodeURIComponent(bet.marketId)}`);
  const status =
    bet.status === "won"
      ? { label: "WON", cls: "bg-molten/10 text-molten" }
      : bet.status === "lost"
        ? { label: "LOST", cls: "bg-panel2 text-dim" }
        : bet.status === "ended"
          ? { label: "ENDED · CLAIM PENDING", cls: "bg-panel2 text-dim" }
          : { label: "LIVE", cls: "bg-eruption/15 text-eruption" };

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <button onClick={open} className="text-left">
          <span className="text-[15px] font-extrabold leading-snug hover:underline">{bet.question}</span>
        </button>
        <span className={`shrink-0 self-start rounded-md px-2 py-1 font-mono text-[10px] font-bold tracking-wider ${status.cls}`}>
          {status.label}
        </span>
      </div>
      <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
        {truncAddress(bet.walletAddress)} · {bet.side} · {bet.symbol}/USD ·{" "}
        {bet.resolved ? <>ended {deadlineLabel(new Date(bet.deadline))}</> : <>ends {deadlineLabel(new Date(bet.deadline))} · {fmtLeft(bet.deadline, now)}</>}
      </p>
      <div className="mt-3 space-y-1.5">
        {bet.yesShares > 0 && (
          <p className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
            <span className="flex items-center gap-1.5 font-bold text-lava">
              <IconLiquidation className="h-4 w-4" /> {bet.yesShares.toFixed(2)} REKT
            </span>
            <span className="text-dim">
              {bet.resolved
                ? bet.resolved.winner === "yes"
                  ? `· claim ${bet.yesShares.toFixed(2)} mUSDC`
                  : "· lost — 0"
                : `· worth ${bet.yesShares.toFixed(2)} mUSDC if REKT wins`}
            </span>
          </p>
        )}
        {bet.noShares > 0 && (
          <p className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
            <span className="flex items-center gap-1.5 font-bold text-molten">
              <IconSurvive className="h-4 w-4" /> {bet.noShares.toFixed(2)} SURVIVE
            </span>
            <span className="text-dim">
              {bet.resolved
                ? bet.resolved.winner === "no"
                  ? `· claim ${bet.noShares.toFixed(2)} mUSDC`
                  : "· lost — 0"
                : `· worth ${bet.noShares.toFixed(2)} mUSDC if SURVIVE wins`}
            </span>
          </p>
        )}
      </div>
      {bet.resolved && (
        <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
          Settled ${bet.resolved.price.toFixed(2)} {bet.symbol}/USD · {bet.resolved.priceSource}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {bet.status === "won" && bet.claimUsdc > 0 && (
          <ClaimButton marketId={bet.marketId} amountUsdc={bet.claimUsdc} />
        )}
        {bet.status === "lost" && (
          <span className="font-mono text-[11px] text-dim">Your side lost — nothing to claim.</span>
        )}
        {bet.status === "ended" && (
          <span className="font-mono text-[11px] text-dim">
            Deadline passed — claim opens once the keeper resolves it.
          </span>
        )}
        <span className="ml-auto">
          <Button size="sm" variant="secondary" onClick={open}>
            Open market →
          </Button>
        </span>
      </div>
    </Card>
  );
}
