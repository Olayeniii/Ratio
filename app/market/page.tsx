"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Check, Wallet } from "lucide-react";
import { IconBurner, IconHunt, IconKeeper, IconLiquidation, IconSurvive, IconTraction } from "@/components/icons";
import { MarketSkeleton } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import WalletConnectButton from "@/components/WalletConnectButton";
import { decodeUnsignedTx } from "@/lib/wallet-tx";
import { claimIfWins, deadlineLabel, distancePct, truncAddress } from "@/lib/liquidation";

interface MarketMeta {
  marketId: string;
  question: string;
  walletAddress: string;
  symbol: string;
  side: "long" | "short";
  entry: number;
  liquidation: number;
  leverage: number;
  deadline: string;
  volumeUsdc: number;
  trades: number;
  resolved: { winner: "yes" | "no"; txSignature: string; price: number; priceSource: string } | null;
  yesPrice?: number;
  noPrice?: number;
  secondsLeft?: number;
  live?: boolean;
  liveError?: string;
}

interface TradeResult {
  txSignature: string;
  explorerUrl: string;
  side: "yes" | "no";
  sideLabel: string;
  amountUsdc: number;
  sharesBought: number;
  claimIfSideWinsUsdc: number;
  /** Which wallet acted — never mixed: burner winnings sit in the burner wallet, wallet winnings in the connected wallet. */
  source: "burner" | "wallet";
  burnerWallet?: string;
  wallet?: string;
}

function fmtUsd(n: number) {
  return `$${n.toFixed(2)}`;
}

function fmtLeft(secs: number | undefined): string {
  if (secs === undefined) return "—";
  if (secs <= 0) return "ended";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function MarketPage() {
  return (
    <Suspense fallback={<MarketSkeleton />}>
      <MarketInner />
    </Suspense>
  );
}

function MarketInner() {
  const router = useRouter();
  const params = useSearchParams();
  const marketId = params.get("marketId") ?? "";

  const [meta, setMeta] = useState<MarketMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [mark, setMark] = useState<number | null>(null);
  const [tradeSide, setTradeSide] = useState<"yes" | "no">("yes");
  const [trading, setTrading] = useState(false);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [lastTrade, setLastTrade] = useState<TradeResult | null>(null);
  const [traction, setTraction] = useState(false);
  const [tractionLog, setTractionLog] = useState<string[]>([]);
  const [keeper, setKeeper] = useState<{ status: string; detail: string } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [resolved, setResolved] = useState<MarketMeta["resolved"]>(null);
  const [walletTrading, setWalletTrading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimTx, setClaimTx] = useState<string | null>(null);
  const { publicKey, connected, sendTransaction, wallet } = useWallet();
  const { connection } = useConnection();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadMeta = useCallback(async () => {
    if (!marketId) return;
    try {
      const res = await fetch(`/api/market/${encodeURIComponent(marketId)}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `market ${res.status}`);
      setMeta(j);
      setMetaError(null);
      if (j.resolved) setResolved(j.resolved);
    } catch (e) {
      setMetaError(e instanceof Error ? e.message : String(e));
    }
  }, [marketId]);

  const retryLoad = useCallback(async () => {
    setRetrying(true);
    try {
      await loadMeta();
    } finally {
      setRetrying(false);
    }
  }, [loadMeta]);

  useEffect(() => {
    loadMeta();
    const t = setInterval(() => {
      if (!document.hidden) loadMeta();
    }, 15000);
    return () => clearInterval(t);
  }, [loadMeta]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/price");
        if (!res.ok) return;
        const j = await res.json();
        if (alive) setMark(j.price);
      } catch {
        /* ticker is best-effort here */
      }
    };
    load();
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const pollKeeper = useCallback(async () => {
    if (!marketId || document.hidden) return;
    try {
      const res = await fetch("/api/resolve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marketId }),
      });
      const j = await res.json();
      if (j.resolved || j.alreadyResolved) {
        setResolved({ winner: j.winner, txSignature: j.txSignature, price: j.price, priceSource: j.priceSource });
        setKeeper({ status: "RESOLVED", detail: j.reason ?? `Resolved ${j.winner === "yes" ? "REKT" : "SURVIVE"}.` });
        if (pollRef.current) clearInterval(pollRef.current);
        loadMeta();
      } else {
        setKeeper({ status: "KEEPER CHECK", detail: j.reason ?? "Keeper checked — not resolved yet." });
      }
    } catch (e) {
      setKeeper({ status: "KEEPER CHECK", detail: `Keeper poll failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }, [marketId, loadMeta]);

  // After a trade: 5s countdown, then keeper polling every 15s.
  const startKeeperWatch = useCallback(() => {
    setCountdown(5);
    const c = setInterval(() => {
      setCountdown((n) => {
        if (n === null) return null;
        if (n <= 1) {
          clearInterval(c);
          setKeeper({ status: "KEEPER POLLING", detail: "Pyth Keeper polling margin ratio…" });
          void pollKeeper();
          pollRef.current = setInterval(() => {
            if (!document.hidden) void pollKeeper();
          }, 15000);
          return null;
        }
        return n - 1;
      });
    }, 1000);
  }, [pollKeeper]);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const doTrade = async (side: "yes" | "no"): Promise<TradeResult> => {
    const res = await fetch("/api/trade", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ marketId, side, amountUsdc: 5, demoMode: true }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error ?? `trade failed (${res.status})`);
    return j as TradeResult;
  };

  const oneClickBet = async () => {
    setTrading(true);
    setTradeError(null);
    try {
      const t = await doTrade(tradeSide);
      setLastTrade({ ...t, source: "burner" });
      setTradeSide(t.side);
      startKeeperWatch();
      loadMeta();
    } catch (e) {
      setTradeError(e instanceof Error ? e.message : String(e));
    } finally {
      setTrading(false);
    }
  };

  /**
   * Wallet bet (Esta 2026-12-07 17:47): the connected wallet signs the
   * trade itself. Server prepares the unsigned tx (/api/trade/prepare),
   * decodeUnsignedTx re-checks it client-side (feePayer + unsigned),
   * the wallet signs + sends, then /api/trade/record verifies the tx
   * on-chain before any volume is counted. Winnings claim back to this
   * wallet — never mixed with the burner path.
   */
  const walletBet = async () => {
    if (!publicKey || !connected) {
      setWalletError("Connect your wallet first.");
      return;
    }
    setWalletTrading(true);
    setWalletError(null);
    try {
      const prepRes = await fetch("/api/trade/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marketId, side: tradeSide, amountUsdc: 5, wallet: publicKey.toBase58() }),
      });
      const prep = await prepRes.json();
      if (!prepRes.ok) throw new Error(prep.error ?? `prepare failed (${prepRes.status})`);
      const tx = decodeUnsignedTx(prep.txBase64, publicKey);
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      const recRes = await fetch("/api/trade/record", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marketId, amountUsdc: 5, txSignature: sig, wallet: publicKey.toBase58() }),
      });
      const rec = await recRes.json().catch(() => ({}));
      if (!recRes.ok) throw new Error(rec.error ?? `record failed (${recRes.status})`);
      setLastTrade({
        txSignature: sig,
        explorerUrl: `https://solscan.io/tx/${sig}?cluster=devnet`,
        side: tradeSide,
        sideLabel: tradeSide === "yes" ? "REKT" : "SURVIVE",
        amountUsdc: 5,
        sharesBought: prep.sharesBought,
        claimIfSideWinsUsdc: prep.claimIfSideWinsUsdc,
        source: "wallet",
        wallet: publicKey.toBase58(),
      });
      startKeeperWatch();
      loadMeta();
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
    } finally {
      setWalletTrading(false);
    }
  };

  /** Wallet claim after the keeper resolves: prepare unsigned claim tx, wallet signs, done. */
  const walletClaim = async () => {
    if (!publicKey || !connected || !lastTrade) return;
    setClaiming(true);
    setClaimError(null);
    try {
      const prepRes = await fetch("/api/claim/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marketId, wallet: publicKey.toBase58() }),
      });
      const prep = await prepRes.json();
      if (!prepRes.ok) throw new Error(prep.error ?? `prepare failed (${prepRes.status})`);
      const tx = decodeUnsignedTx(prep.txBase64, publicKey);
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      setClaimTx(sig);
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : String(e));
    } finally {
      setClaiming(false);
    }
  };

  const simulateTraction = async () => {
    setTraction(true);
    setTradeError(null);
    setTractionLog([]);
    try {
      const a = await doTrade("yes");
      setTractionLog((l) => [...l, `+5 mUSDC REKT · ${a.txSignature.slice(0, 8)}…`]);
      loadMeta();
      const b = await doTrade("no");
      setTractionLog((l) => [...l, `+5 mUSDC SURVIVE · ${b.txSignature.slice(0, 8)}…`]);
      loadMeta();
      startKeeperWatch();
    } catch (e) {
      setTradeError(e instanceof Error ? e.message : String(e));
    } finally {
      setTraction(false);
    }
  };

  if (!marketId) {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <Card className="p-5" role="status">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <IconHunt className="h-5 w-5 text-eruption" />
            No market selected.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
            Markets are created from a Rekt Card — hunt a whale first, open its card, then deploy the market.
          </p>
          <div className="mt-4">
            <Button size="md" onClick={() => router.push("/")}>
              Hunt a whale
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  if (metaError && !meta) {
    return (
      <main className="mx-auto w-full max-w-[720px] pt-6">
        <Card className="p-5" role="alert">
          <p className="flex items-center gap-2 text-[15px] font-bold text-ember">
            <IconLiquidation className="h-5 w-5" />
            Market not found.
          </p>
          <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">{metaError}</p>
          <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
            The market may not exist yet, or the on-chain read failed. Retrying re-reads the market from the chain.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="md" onClick={() => void retryLoad()} loading={retrying}>
              {retrying ? "Retrying…" : "Retry"}
            </Button>
            <Button size="md" variant="secondary" onClick={() => router.push("/")}>
              Back to Hunter
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  if (!meta) {
    return <MarketSkeleton />;
  }

  const yesPct = meta?.yesPrice !== undefined ? Math.round(meta.yesPrice * 100) : 50;
  const noPct = 100 - yesPct;
  const dist = mark !== null && meta ? distancePct(mark, meta.liquidation, meta.side) : null;
  const claim = lastTrade && resolved ? claimIfWins(lastTrade.sharesBought * 1_000_000, resolved.winner, lastTrade.side) : null;

  return (
    <main className="mx-auto w-full max-w-[720px] pt-6">
      <button onClick={() => router.push("/")} className="font-mono text-[12px] text-dim hover:text-bone">
        ← Hunter
      </button>

      <header className="mt-3">
        <p className="font-mono text-[11px] uppercase tracking-wider text-dim">
          Betting floor · {meta?.symbol ?? "SOL"}/USD · {meta ? `${meta.leverage}x ${meta.side}` : "…"}
        </p>
        <h1 className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight">
          Will {meta ? truncAddress(meta.walletAddress, 6, 6) : "…"} get liquidated by{" "}
          {meta ? deadlineLabel(new Date(meta.deadline)) : "…"}?
        </h1>
        {meta && (
          <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
            {truncAddress(meta.walletAddress)} · entry {fmtUsd(meta.entry)} · liquidation{" "}
            <span className="text-ember">{fmtUsd(meta.liquidation)}</span> · ends in {fmtLeft(meta.secondsLeft)}
            {mark !== null && dist !== null && (
              <> · mark {fmtUsd(mark)} · {dist.toFixed(1)}% to liq</>
            )}
          </p>
        )}
      </header>

      {/* Resolve rule — stated exactly, including the early-close case. */}
      <Card aria-label="Resolve rule" className="mt-4 p-4">
        <p className="text-[13px] font-bold leading-snug">
          REKT if SOL hits the whale&apos;s liquidation price before the deadline, otherwise SURVIVE.
        </p>
        <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
          If the whale closes early, the price rule still decides: if SOL hit the liquidation price
          before the deadline, REKT — even if the whale closed early. If it never hit, SURVIVE.
        </p>
      </Card>

      {/* Live prices */}
      <section aria-label="Prices" className="mt-5 grid grid-cols-2 gap-2">
        <button
          onClick={() => setTradeSide("yes")}
          aria-pressed={tradeSide === "yes"}
          className={`rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${tradeSide === "yes" ? "border-blood bg-blood/15 shadow-card" : "border-line bg-panel shadow-card hover:bg-panel2"}`}
        >
          <span className="flex items-center gap-1.5 text-[13px] font-extrabold tracking-wide text-ember">
            <IconLiquidation className="h-4 w-4" /> REKT
          </span>
          <span className="mt-1 block font-mono text-[26px] font-bold leading-none text-bone">{yesPct}%</span>
          <span className="mt-1 block font-mono text-[11px] text-dim">YES · whale gets liquidated</span>
        </button>
        <button
          onClick={() => setTradeSide("no")}
          aria-pressed={tradeSide === "no"}
          className={`rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${tradeSide === "no" ? "border-gold bg-gold/10 shadow-card" : "border-line bg-panel shadow-card hover:bg-panel2"}`}
        >
          <span className="flex items-center gap-1.5 text-[13px] font-extrabold tracking-wide text-gold">
            <IconSurvive className="h-4 w-4" /> SURVIVE
          </span>
          <span className="mt-1 block font-mono text-[26px] font-bold leading-none text-bone">{noPct}%</span>
          <span className="mt-1 block font-mono text-[11px] text-dim">NO · whale survives to deadline</span>
        </button>
      </section>
      <p className="mt-2 flex items-center justify-between font-mono text-[11px] text-dim">
        <span>
          Vol {(meta?.volumeUsdc ?? 0).toFixed(1)} mUSDC · {meta?.trades ?? 0} trades
          {meta?.live === false ? " · on-chain read failed, showing stored state" : ""}
        </span>
        <span>{meta ? `market ${truncAddress(meta.marketId, 4, 4)}` : ""}</span>
      </p>

      {/* Your wallet — real custody path. Burner stays the demo path below; never mixed. */}
      <Card aria-label="Bet with your wallet" className="mt-5 p-4 sm:p-5">
        <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider">
          <Wallet className="h-4 w-4 text-molten" />
          Bet with your wallet
        </p>
        {!connected || !publicKey ? (
          <>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
              Winnings land in your wallet, not a burner. Connect Phantom or Solflare — your wallet signs
              every trade, Ratio never sees your keys.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <WalletConnectButton />
              <span className="font-mono text-[11px] text-dim">No wallet? Judge Demo Mode below needs no install.</span>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
              Acting wallet: <span className="text-bone">{wallet?.adapter.name ?? "Wallet"} · {truncAddress(publicKey.toBase58())}</span> ·
              this wallet signs, and winnings claim back to it.
            </p>
            <div className="mt-3">
              <Button
                size="lg"
                onClick={walletBet}
                disabled={walletTrading || trading || traction || !!resolved}
                loading={walletTrading}
                className="w-full"
              >
                {walletTrading ? "Waiting for your wallet…" : `Bet ${tradeSide === "yes" ? "REKT" : "SURVIVE"} · 5 mUSDC with your wallet`}
              </Button>
            </div>
            <p className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
              The server only prepares the transaction — your wallet approves it in Phantom/Solflare.
            </p>
          </>
        )}
        {walletError && (
          <p role="alert" className="mt-3 rounded-xl border border-blood/50 p-3 font-mono text-[12px] leading-relaxed text-ember">
            Wallet trade failed: {walletError}
          </p>
        )}
      </Card>

      {/* Judge Demo Mode */}
      <Card aria-label="Judge demo mode" className="mt-5 p-4 sm:p-5">
        <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider">
          <IconBurner className="h-4 w-4 text-ember" />
          Judge Demo Mode
        </p>
        <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
          1-click bet: a fresh burner wallet is generated, auto-funded on devnet, and trades
          5 mUSDC on <span className={tradeSide === "yes" ? "text-ember" : "text-gold"}>{tradeSide === "yes" ? "REKT" : "SURVIVE"}</span>.
          No wallet install, no popups.
        </p>
        <div className="mt-3 flex gap-2">
          <Button
            size="lg"
            onClick={oneClickBet}
            disabled={trading || traction || !!resolved}
            loading={trading}
            className="flex-1"
          >
            {trading ? "Betting…" : `1-Click Bet ${tradeSide === "yes" ? "REKT" : "SURVIVE"} · 5 mUSDC`}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={simulateTraction}
            disabled={trading || traction || !!resolved}
            loading={traction}
            className="flex-1"
          >
            {traction ? "Trading…" : (
              <span className="flex items-center gap-2">
                <IconTraction className="h-4 w-4" />
                Simulate Traction
              </span>
            )}
          </Button>
        </div>
        {tradeError && (
          <p role="alert" className="mt-3 rounded-xl border border-blood/50 p-3 font-mono text-[12px] leading-relaxed text-ember">
            Trade failed: {tradeError}
          </p>
        )}
        {tractionLog.length > 0 && (
          <ul className="mt-3 space-y-1 font-mono text-[11px] text-ash">
            {tractionLog.map((l, i) => (
              <li key={i} className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-gold" aria-hidden /> {l}
              </li>
            ))}
          </ul>
        )}
        {lastTrade && (
          <div className="mt-3 rounded-xl border border-line bg-ink p-3 font-mono text-[12px] leading-relaxed">
            <p className="text-bone">
              Bought {lastTrade.sharesBought.toFixed(2)} {lastTrade.sideLabel} shares for {lastTrade.amountUsdc} mUSDC.
            </p>
            <p className="mt-1 break-all text-dim">
              tx{" "}
              <a className="text-bone underline" href={lastTrade.explorerUrl} target="_blank" rel="noreferrer">
                {lastTrade.txSignature.slice(0, 16)}… (Solscan devnet)
              </a>
            </p>
            <p className="mt-1 text-dim">
              {lastTrade.source === "wallet" && lastTrade.wallet
                ? <>your wallet {truncAddress(lastTrade.wallet)} · claim if {lastTrade.sideLabel}: </>
                : <>burner {lastTrade.burnerWallet ? truncAddress(lastTrade.burnerWallet) : "…"} · claim if {lastTrade.sideLabel}: </>}
              <span className="text-bone">{lastTrade.claimIfSideWinsUsdc.toFixed(2)} mUSDC</span>
              {resolved === null && " · Claim: pending on-chain resolve"}
            </p>
          </div>
        )}
      </Card>

      {/* Keeper */}
      <Card aria-label="Auto-resolve keeper" className="mt-4 p-4 sm:p-5">
        <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider">
          <IconKeeper className="h-4 w-4 text-gold" />
          Auto-resolve · Pyth Keeper
        </p>
        {countdown !== null && (
          <p className="mt-2 font-mono text-[13px] text-bone">
            Pyth Keeper Polling Margin Ratio… {countdown}s
          </p>
        )}
        {countdown === null && !keeper && !resolved && (
          <p className="mt-2 font-mono text-[12px] leading-relaxed text-dim">
            No manual resolve button exists. After your first trade the keeper starts polling the
            on-chain Pyth push price and resolves REKT/SURVIVE automatically after the deadline.
          </p>
        )}
        {keeper && !resolved && (
          <p className="mt-2 font-mono text-[12px] leading-relaxed">
            <span className="text-ash">{keeper.status}: </span>
            <span className="text-dim">{keeper.detail}</span>
          </p>
        )}
        {resolved && (
          <div className="mt-2">
            <p className={`text-[18px] font-extrabold ${resolved.winner === "yes" ? "text-ember" : "text-gold"}`}>
              {resolved.winner === "yes" ? "RESOLVED — REKT" : "RESOLVED — SURVIVE"}
            </p>
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-dim">
              SOL/USD ${resolved.price.toFixed(2)} at resolve · source {resolved.priceSource} ·{" "}
              <a className="text-bone underline" href={`https://solscan.io/tx/${resolved.txSignature}?cluster=devnet`} target="_blank" rel="noreferrer">
                resolve tx (Solscan devnet)
              </a>
            </p>
            {lastTrade && claim !== null && (
              <p className="mt-2 font-mono text-[13px] text-bone">
                Your claim: <span className="font-bold">{claim.toFixed(2)} mUSDC</span>{" "}
                {claim > 0 ? "(your side won)" : "(your side lost — 0)"}
              </p>
            )}
            {lastTrade && lastTrade.source === "wallet" && claim !== null && claim > 0 && !claimTx && (
              <div className="mt-3">
                <Button size="md" onClick={walletClaim} disabled={claiming} loading={claiming}>
                  {claiming ? "Waiting for your wallet…" : `Claim ${claim.toFixed(2)} mUSDC to your wallet`}
                </Button>
              </div>
            )}
            {lastTrade && lastTrade.source === "wallet" && claim !== null && claim === 0 && (
              <p className="mt-2 font-mono text-[12px] text-dim">Your side lost — nothing to claim.</p>
            )}
            {lastTrade && lastTrade.source === "burner" && claim !== null && claim > 0 && (
              <p className="mt-2 font-mono text-[12px] text-dim">
                Burner winnings sit in the throwaway burner wallet — claim is wired for connected wallets only.
              </p>
            )}
            {claimTx && (
              <p className="mt-2 font-mono text-[12px] leading-relaxed text-dim">
                Claimed ·{" "}
                <a className="text-bone underline" href={`https://solscan.io/tx/${claimTx}?cluster=devnet`} target="_blank" rel="noreferrer">
                  claim tx (Solscan devnet)
                </a>
              </p>
            )}
            {claimError && (
              <p role="alert" className="mt-2 rounded-xl border border-blood/50 p-3 font-mono text-[12px] leading-relaxed text-ember">
                Claim failed: {claimError}
              </p>
            )}
            {lastTrade === null && (
              <p className="mt-2 font-mono text-[12px] text-dim">No trade was placed from this session, so there is no claim to show.</p>
            )}
          </div>
        )}
      </Card>
    </main>
  );
}
