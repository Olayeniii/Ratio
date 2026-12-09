"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Wallet } from "lucide-react";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import MyBetRow from "@/components/MyBetRow";
import { MarketSkeleton } from "@/components/ui/Skeleton";
import WalletConnectButton from "@/components/WalletConnectButton";
import { betSummary, getOutcomeBalances, type BetSummary } from "@/lib/outcome-balances";
import { truncAddress } from "@/lib/liquidation";
import type { MarketMeta } from "@/lib/markets";

/**
 * My Bets — every market where the connected wallet holds outcome
 * tokens, read from chain.
 *
 * The app never stored per-wallet positions, so this page reads the
 * truth: for each market the app knows, it derives the REKT/SURVIVE
 * mints and reads the wallet's token accounts. Only markets with a
 * non-zero holding are listed. Loading, RPC failure and empty are
 * honest states — a failed balance read never shows as 0, and a
 * wallet with no bets gets a designed empty state, not a blank hole.
 */
export default function MyBetsPage() {
  const router = useRouter();
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [bets, setBets] = useState<BetSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedMarkets, setFailedMarkets] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!publicKey || !connected) return;
    setLoadError(null);
    setFailedMarkets(0);
    try {
      const res = await fetch("/api/markets");
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `markets ${res.status}`);
      const markets = j.markets as MarketMeta[];
      const results = await Promise.all(
        markets.map(async (m) => {
          try {
            const balances = await getOutcomeBalances(connection, publicKey, m.marketId);
            return betSummary(m, balances);
          } catch {
            return null;
          }
        }),
      );
      const failed = results.filter((r) => r === null).length;
      const found = (results.filter((r) => r !== null) as BetSummary[]).filter((b) => b.hasHoldings);
      if (failed > 0 && found.length === 0 && markets.length > 0) {
        throw new Error("Could not read your positions from chain — the RPC read failed for every market.");
      }
      setFailedMarkets(failed);
      setBets(found.sort((a, b) => b.deadline.localeCompare(a.deadline)));
    } catch (e) {
      setBets(null);
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [publicKey, connected, connection]);

  useEffect(() => {
    if (!connected || !publicKey) {
      setBets(null);
      setLoadError(null);
      return;
    }
    setBets(null);
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
      setNow(Date.now());
    }, 30000);
    return () => clearInterval(t);
  }, [connected, publicKey, load]);

  const claimable = (bets ?? []).reduce((t, b) => t + (b.status === "won" ? b.claimUsdc : 0), 0);

  return (
    <main className="mx-auto w-full max-w-[880px] pt-6">
      <header>
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">Pressure Terminal · My Bets</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">My Bets</h1>
          <span className="rounded-md border border-line bg-panel px-2 py-1 font-mono text-[10px] font-bold tracking-wider text-molten">
            SOLANA DEVNET · mUSDC STAKES
          </span>
        </div>
        <p className="mt-2 max-w-[640px] font-mono text-[12px] leading-relaxed text-dim">
          Your REKT and SURVIVE shares, read from your wallet on chain — not from this browser session.
          Winning shares pay 1 mUSDC each at claim.
        </p>
      </header>

      {!connected || !publicKey ? (
        <Card className="mt-6 p-5" role="status">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <Wallet className="h-5 w-5 text-molten" />
            Connect your wallet to see your bets.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
            Your bets live in your wallet as REKT and SURVIVE tokens. Connect the wallet you bet with
            and they show up here — even after a refresh.
          </p>
          <div className="mt-4">
            <WalletConnectButton />
          </div>
        </Card>
      ) : loadError && !bets ? (
        <Card className="mt-6 p-5" role="alert">
          <p className="text-[15px] font-bold text-lava">Couldn&apos;t load your bets.</p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">{loadError}</p>
          <div className="mt-4">
            <Button size="md" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </Card>
      ) : !bets ? (
        <div className="mt-6" role="status" aria-label="Loading your bets">
          <MarketSkeleton />
        </div>
      ) : (
        <>
          <p className="mt-6 font-mono text-[11px] font-bold uppercase tracking-wider text-dim">
            {bets.length} {bets.length === 1 ? "bet" : "bets"}
            {claimable > 0 && (
              <>
                {" · "}
                <span className="text-molten">{claimable.toFixed(2)} mUSDC ready to claim</span>
              </>
            )}
            {" · "}
            <span className="text-ash">{truncAddress(publicKey.toBase58())}</span>
          </p>
          {failedMarkets > 0 && (
            <p role="alert" className="mt-3 rounded-xl border border-lava/50 p-3 font-mono text-[12px] leading-relaxed text-lava">
              {failedMarkets} {failedMarkets === 1 ? "market" : "markets"} couldn&apos;t be read from chain —{" "}
              {failedMarkets === 1 ? "it is" : "they are"} left out of this list, not shown as empty.{" "}
              <button type="button" className="underline" onClick={() => void load()}>
                Retry
              </button>
            </p>
          )}
          {bets.length === 0 ? (
            <Card className="mt-3 p-5" role="status">
              <p className="text-[15px] font-bold">No bets yet.</p>
              <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
                This wallet holds no REKT or SURVIVE tokens. Hunt a whale and open a market to place
                your first bet — it will show up here.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="md" onClick={() => router.push("/")}>
                  Hunt a whale
                </Button>
                <Button size="md" variant="secondary" onClick={() => router.push("/market")}>
                  Betting Floor
                </Button>
              </div>
            </Card>
          ) : (
            <div className="mt-3 space-y-3">
              {bets.map((b) => (
                <MyBetRow key={b.marketId} bet={b} now={now} />
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
