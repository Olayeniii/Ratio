"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import Button from "@/components/ui/Button";
import { decodeUnsignedTx } from "@/lib/wallet-tx";

/**
 * Claim winnings for the connected wallet — shared by the market page
 * and My Bets.
 *
 * The claim transaction burns ALL of the wallet's outcome tokens in
 * the market (winning + losing) and pays the winning side 1 mUSDC per
 * share; the losing side pays nothing. The server prepares it unsigned
 * (/api/claim/prepare), the wallet signs it — Ratio never sees keys.
 * The button takes the claim amount only for its label; the program
 * pays whatever the wallet actually holds, so the amount shown must
 * come from an on-chain read, never from a stale session value.
 */
export default function ClaimButton({
  marketId,
  amountUsdc,
  disabled = false,
  onClaimed,
}: {
  marketId: string;
  amountUsdc: number;
  disabled?: boolean;
  onClaimed?: (sig: string) => void;
}) {
  const { publicKey, connected, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimTx, setClaimTx] = useState<string | null>(null);

  const claim = async () => {
    if (!publicKey || !connected) {
      setClaimError("Connect your wallet first.");
      return;
    }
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
      onClaimed?.(sig);
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : String(e));
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div>
      {claimTx ? (
        <p className="font-mono text-[12px] leading-relaxed text-dim">
          Claimed ·{" "}
          <a
            className="text-bone underline"
            href={`https://solscan.io/tx/${claimTx}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
          >
            claim tx (Solscan devnet)
          </a>
        </p>
      ) : (
        <Button size="md" onClick={() => void claim()} disabled={disabled || claiming} loading={claiming}>
          {claiming ? "Waiting for your wallet…" : `Claim ${amountUsdc.toFixed(2)} mUSDC to your wallet`}
        </Button>
      )}
      {claimError && (
        <p role="alert" className="mt-2 rounded-xl border border-lava/50 p-3 font-mono text-[12px] leading-relaxed text-lava">
          Claim failed: {claimError}
        </p>
      )}
    </div>
  );
}
