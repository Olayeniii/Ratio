"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { ExternalLink, X } from "lucide-react";
import Button from "@/components/ui/Button";

/**
 * Connect-wallet modal — flat Volcanic, no gradients. The wallet
 * adapter's default modal is NOT used: its styling is generic and would
 * break the app's flat design (Esta 2026-12-07 16:43: no explicit
 * gradients anywhere). This modal is built from the app's own
 * Card/Button tokens instead.
 *
 * Phantom + Solflare are the configured adapters (Esta 2026-12-07
 * 17:47), but the modal offers every wallet the adapter knows about —
 * including any Wallet Standard wallet installed in the browser (Jupiter,
 * Backpack, …). The old Phantom/Solflare-only filter hid those, so after
 * disconnecting one, the modal showed nothing else. Nothing auto-connects;
 * a wallet connects only when picked here and approved.
 * No-wallet case is a designed empty state — what it means + Install
 * links — never a dead button or a raw error.
 */
export default function WalletConnectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wallets, select, connect } = useWallet();
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (!open) return null;

  // Every wallet the adapter knows about: Phantom + Solflare first (the
  // configured adapters), then any Wallet Standard wallet the browser has
  // installed, in the order the adapter reports them. The old
  // Phantom/Solflare-only filter hid installed wallets like Jupiter.
  const rank = (name: string) => (name === "Phantom" ? 0 : name === "Solflare" ? 1 : 2);
  const offered = [...wallets].sort((a, b) => rank(a.adapter.name) - rank(b.adapter.name));
  const noneDetected =
    offered.length > 0 && offered.every((w) => w.readyState === WalletReadyState.NotDetected);

  const connectWallet = async (name: string) => {
    setModalError(null);
    setBusy(name);
    try {
      await select(name as never);
      await connect();
      onClose();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Connect your wallet"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] rounded-2xl border border-line bg-panel p-5 shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-extrabold tracking-tight text-bone">Connect your wallet</h2>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
              Devnet only — you stake mUSDC play money, never real cash. Your wallet signs every trade; Ratio never sees your keys.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-dim hover:bg-panel2 hover:text-bone focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {noneDetected && (
          <div role="status" className="mt-4 rounded-xl border border-gold/40 bg-gold/10 p-3">
            <p className="text-[13px] font-bold text-bone">No Solana wallet detected in this browser.</p>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-dim">
              Install a Solana wallet — Phantom or Solflare, for example — to bet with your own wallet,
              or use Judge Demo Mode on the Betting Floor instead, no install needed.
            </p>
          </div>
        )}

        <ul className="mt-4 space-y-2">
          {offered.map(({ adapter, readyState }) => {
            const installed =
              readyState === WalletReadyState.Installed || readyState === WalletReadyState.Loadable;
            const isBusy = busy === adapter.name;
            return (
              <li key={adapter.name}>
                <div className="flex items-center gap-3 rounded-xl border border-line bg-ink p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={adapter.icon} alt="" className="h-8 w-8 shrink-0 rounded-lg" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-bold text-bone">{adapter.name}</span>
                    <span className="block font-mono text-[11px] text-dim">
                      {installed ? "Detected in this browser" : "Not installed"}
                    </span>
                  </span>
                  {installed ? (
                    <Button size="sm" loading={isBusy} disabled={busy !== null} onClick={() => void connectWallet(adapter.name)}>
                      {isBusy ? "Connecting…" : "Connect"}
                    </Button>
                  ) : (
                    <a
                      href={adapter.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-ink px-3 text-[12px] font-extrabold tracking-wide text-bone hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60"
                    >
                      Install {adapter.name}
                      <ExternalLink className="h-3.5 w-3.5 text-dim" aria-hidden />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {modalError && (
          <p role="alert" className="mt-3 rounded-xl border border-blood/50 p-3 font-mono text-[12px] leading-relaxed text-ember">
            Couldn&apos;t connect: {modalError}
          </p>
        )}
        <p className="mt-4 font-mono text-[11px] leading-relaxed text-dim">
          No wallet? Judge Demo Mode on the Betting Floor generates a throwaway burner wallet — no install,
          no popups.
        </p>
      </div>
    </div>
  );
}
