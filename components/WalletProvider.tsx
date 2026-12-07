"use client";

import { useMemo, type ComponentType, type PropsWithChildren } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { RPC_URL } from "@/lib/constants";

/**
 * Solana wallet-adapter provider — DEVNET ONLY, Phantom + Solflare.
 *
 * Esta picked this 2026-12-07 17:47 WAT: "Wire wallet adapter, Phantom
 * and Solflare, keep burner for demo." No Privy, no new API key, no
 * signup — the adapter is free and keyless. The burner (Judge Demo Mode)
 * stays the demo path; this provider only adds the real-custody path.
 *
 * RPC_URL falls back to the public devnet endpoint in the browser
 * (HELIUS_RPC_URL is server-only env, never NEXT_PUBLIC_). Nothing here
 * can reach mainnet: every market, mint and program id in the app is a
 * devnet one, and the UI labels the whole app SOLANA DEVNET · PLAY MONEY.
 */
export default function RatioWalletProvider({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);
  return (
    <ConnectionProviderCompat endpoint={RPC_URL}>
      <WalletProviderCompat wallets={wallets} autoConnect>
        {children}
      </WalletProviderCompat>
    </ConnectionProviderCompat>
  );
}

// wallet-adapter 0.15.40 nests @types/react@19 under its own node_modules,
// so its providers are typed as React 19 FCs (return type includes
// Promise<ReactNode>), which this React 18 / Next 14 project rejects at
// typecheck. Runtime is unaffected — the cast only aligns the types.
// (Applied 2026-12-07 by the Top Whales route builder to unblock `npm run
// build` while the wallet-adapter wiring was in flight; keep or replace
// with the wallet builder's own fix, but do not remove without re-checking
// the build.)
const ConnectionProviderCompat = ConnectionProvider as unknown as ComponentType<
  PropsWithChildren<{ endpoint: string }>
>;
const WalletProviderCompat = WalletProvider as unknown as ComponentType<
  PropsWithChildren<{ wallets: unknown[]; autoConnect?: boolean }>
>;
