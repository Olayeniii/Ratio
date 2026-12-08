"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { Droplets } from "lucide-react";
import Button from "@/components/ui/Button";
import { USDC_MINT } from "@/lib/constants";
import { claimMusdc } from "@/lib/faucet";

/**
 * "Get mUSDC" for connected wallets (Esta 2026-12-08). Judges and users
 * who connect a wallet with no mUSDC could not test anything — the
 * faucet was only mentioned in How it works. This is the connected-
 * wallet equivalent of the burner's automatic faucet claim: one click,
 * 10 mUSDC + a 0.01 SOL fee top-up from Ratio's own faucet wallet
 * (the shared pm-AMM faucet is down since 2026-12-08). 1 claim per
 * wallet per day, 100 mUSDC/day total. Hidden entirely when no wallet
 * is connected. A refusal (already claimed, daily cap) is shown
 * verbatim. Flat Volcanic, narrow, sized to content.
 */
export default function GetMusdcButton() {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [balance, setBalance] = useState<number | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState<{ amountUsdc: number; solTopUpLamports?: number } | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  const refreshBalance = useCallback(async () => {
    if (!publicKey || typeof connection?.getTokenAccountBalance !== "function") return;
    try {
      const ata = await getAssociatedTokenAddress(USDC_MINT, publicKey);
      const info = await connection.getTokenAccountBalance(ata);
      setBalance(info.value.uiAmount ?? 0);
    } catch {
      // No token account yet — the wallet simply holds 0 mUSDC.
      setBalance(0);
    }
  }, [publicKey, connection]);

  useEffect(() => {
    if (connected && publicKey) void refreshBalance();
  }, [connected, publicKey, refreshBalance]);

  if (!connected || !publicKey) return null;

  async function onClaim() {
    setClaiming(true);
    setClaimError(null);
    setClaimed(null);
    const result = await claimMusdc(publicKey!.toBase58());
    setClaiming(false);
    if (!result.ok) {
      setClaimError(result.error);
      return;
    }
    setClaimed({ amountUsdc: result.amountUsdc, solTopUpLamports: result.solTopUpLamports });
    // The faucet tx needs a moment to land — refetch so the balance shown is real.
    window.setTimeout(() => void refreshBalance(), 1500);
  }

  return (
    <div className="mt-3 rounded-xl border border-line bg-ink p-3">
      <p className="flex items-center justify-between gap-2 font-mono text-[11px] text-dim">
        <span className="flex items-center gap-1.5">
          <Droplets className="h-3.5 w-3.5 text-molten" aria-hidden />
          Your mUSDC balance
        </span>
        <span className="font-bold text-bone">
          {balance === null ? "…" : `${balance.toLocaleString("en-US")} mUSDC`}
        </span>
      </p>
      <div className="mt-2.5">
        <Button size="sm" variant="secondary" onClick={onClaim} loading={claiming} disabled={claiming}>
          {claiming ? "Claiming…" : "Get mUSDC · 10 free"}
        </Button>
      </div>
      {claimed && (
        <p role="status" className="mt-2 font-mono text-[11px] leading-relaxed text-molten">
          {claimed.amountUsdc} mUSDC claimed
          {claimed.solTopUpLamports ? " + 0.01 SOL for fees" : ""} — play money from the faucet, 1 claim per day.
        </p>
      )}
      {claimError && (
        <p role="alert" className="mt-2 font-mono text-[11px] leading-relaxed text-lava">
          {claimError}
        </p>
      )}
      <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-dim">
        Faucet: 10 mUSDC + 0.01 SOL for fees per claim, 1 per day per wallet.
      </p>
    </div>
  );
}
