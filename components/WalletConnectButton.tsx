"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Wallet, X } from "lucide-react";
import Button from "@/components/ui/Button";
import WalletConnectModal from "@/components/WalletConnectModal";
import { truncAddress } from "@/lib/liquidation";

/**
 * Connect-wallet button — flat Volcanic, no gradients. Disconnected: a
 * "Connect wallet" button that opens the custom modal (the adapter's
 * default modal is NOT used — its styling is generic). Connected: the
 * wallet name + truncated address + Disconnect. The modal lives in
 * WalletConnectModal; this button only owns the open state.
 *
 * Phantom + Solflare only (Esta 2026-12-07 17:47). Judge Demo Mode
 * (burner) is untouched and stays the no-install path.
 */
export default function WalletConnectButton({ size = "md", className = "" }: { size?: "sm" | "md"; className?: string }) {
  const { publicKey, connected, connecting, disconnect, wallet } = useWallet();
  const [modalOpen, setModalOpen] = useState(false);

  if (connected && publicKey) {
    return (
      <span className={`flex shrink-0 items-center gap-2 ${className}`}>
        <span
          className="flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1.5 font-mono text-[12px] text-bone"
          title={`Connected with ${wallet?.adapter.name ?? "wallet"}`}
        >
          <Wallet className="h-3.5 w-3.5 text-molten" aria-hidden />
          <span className="hidden sm:inline">{wallet?.adapter.name ?? "Wallet"}</span>
          <span className="font-bold">{truncAddress(publicKey.toBase58(), 4, 4)}</span>
        </span>
        <button
          type="button"
          onClick={() => void disconnect()}
          aria-label="Disconnect wallet"
          title="Disconnect"
          className="rounded-md p-1.5 text-dim hover:bg-panel2 hover:text-bone focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 sm:hidden"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => void disconnect()}
          className="hidden rounded-md px-2 py-1.5 font-mono text-[12px] text-dim hover:bg-panel2 hover:text-bone focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 sm:block"
        >
          Disconnect
        </button>
      </span>
    );
  }

  return (
    <>
      <Button size={size} variant="secondary" loading={connecting} onClick={() => setModalOpen(true)} className={className}>
        <Wallet className="h-4 w-4 text-molten" aria-hidden />
        {connecting ? "Connecting…" : (
          <>
            <span className="sm:hidden">Connect</span>
            <span className="hidden sm:inline">Connect wallet</span>
          </>
        )}
      </Button>
      <WalletConnectModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
