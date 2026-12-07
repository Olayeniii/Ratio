import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import WalletConnectButton from "../components/WalletConnectButton";
import WalletConnectModal from "../components/WalletConnectModal";
import { decodeUnsignedTx } from "./wallet-tx";
import { truncAddress } from "./liquidation";

/**
 * Wallet wiring tests — provider wiring pinned 2026-12-07 after Esta
 * picked "Wire wallet adapter, Phantom and Solflare, keep burner for
 * demo" (17:47 WAT). The adapter is mocked at the module boundary
 * (no wallet extension in the test env); effects never run under
 * renderToStaticMarkup, so these pin the rendered states, and the
 * decodeUnsignedTx unit tests pin the client-side guard that runs
 * before any prepared tx reaches the wallet for signing.
 */
const mockWallet = vi.hoisted(() => ({
  publicKey: null as import("@solana/web3.js").PublicKey | null,
  connected: false,
  connecting: false,
  wallet: null as { adapter: { name: string } } | null,
  wallets: [] as {
    adapter: { name: string; icon: string; url: string };
    readyState: WalletReadyState;
  }[],
}));

vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => ({
    publicKey: mockWallet.publicKey,
    connected: mockWallet.connected,
    connecting: mockWallet.connecting,
    disconnect: vi.fn(),
    wallets: mockWallet.wallets,
    select: vi.fn(),
    connect: vi.fn(),
    wallet: mockWallet.wallet,
    sendTransaction: vi.fn(),
  }),
  useConnection: () => ({ connection: {} }),
}));

function phantomRow(readyState: WalletReadyState) {
  return {
    adapter: { name: "Phantom", icon: "data:image/svg+xml,phantom", url: "https://phantom.com/download" },
    readyState,
  };
}

function solflareRow(readyState: WalletReadyState) {
  return {
    adapter: { name: "Solflare", icon: "data:image/svg+xml,solflare", url: "https://solflare.com/download" },
    readyState,
  };
}

describe("WalletConnectButton", () => {
  it("renders a Connect wallet button when disconnected", () => {
    mockWallet.publicKey = null;
    mockWallet.connected = false;
    mockWallet.connecting = false;
    mockWallet.wallet = null;
    mockWallet.wallets = [];
    const html = renderToStaticMarkup(<WalletConnectButton />);
    expect(html).toContain("Connect wallet");
    expect(html).not.toContain("Disconnect");
  });

  it("shows the truncated address and Disconnect when connected", () => {
    const kp = Keypair.generate();
    mockWallet.publicKey = kp.publicKey;
    mockWallet.connected = true;
    mockWallet.connecting = false;
    mockWallet.wallet = { adapter: { name: "Phantom" } };
    mockWallet.wallets = [phantomRow(WalletReadyState.Installed)];
    const html = renderToStaticMarkup(<WalletConnectButton />);
    expect(html).toContain("Phantom");
    expect(html).toContain(truncAddress(kp.publicKey.toBase58(), 4, 4));
    expect(html).toContain("Disconnect");
    expect(html).not.toContain("Connect wallet");
  });
});

describe("WalletConnectModal", () => {
  it("shows the designed no-wallet state with install links when nothing is detected", () => {
    mockWallet.wallets = [phantomRow(WalletReadyState.NotDetected), solflareRow(WalletReadyState.NotDetected)];
    const html = renderToStaticMarkup(<WalletConnectModal open onClose={() => {}} />);
    expect(html).toContain("No Solana wallet detected");
    expect(html).toContain("Install Phantom");
    expect(html).toContain("Install Solflare");
    expect(html).toContain("Judge Demo Mode");
  });

  it("offers Connect for a detected wallet and never offers other wallets", () => {
    mockWallet.wallets = [phantomRow(WalletReadyState.Installed), solflareRow(WalletReadyState.NotDetected)];
    const html = renderToStaticMarkup(<WalletConnectModal open onClose={() => {}} />);
    expect(html).toContain("Phantom");
    expect(html).toContain("Detected in this browser");
    expect(html).toContain("Connect");
    expect(html).not.toContain("No Solana wallet detected");
  });

  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(<WalletConnectModal open={false} onClose={() => {}} />);
    expect(html).toBe("");
  });
});

describe("decodeUnsignedTx", () => {
  function unsignedTxB64() {
    const payer = Keypair.generate();
    const tx = new Transaction();
    tx.feePayer = payer.publicKey;
    tx.recentBlockhash = "11111111111111111111111111111111";
    tx.add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: Keypair.generate().publicKey,
        lamports: 1,
      }),
    );
    return { payer, b64: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
  }

  it("decodes a valid unsigned tx for the expected feePayer", () => {
    const { payer, b64 } = unsignedTxB64();
    const tx = decodeUnsignedTx(b64, payer.publicKey);
    expect(tx.feePayer?.equals(payer.publicKey)).toBe(true);
    expect(tx.instructions.length).toBe(1);
  });

  it("refuses a tx whose feePayer is a different wallet", () => {
    const { b64 } = unsignedTxB64();
    expect(() => decodeUnsignedTx(b64, Keypair.generate().publicKey)).toThrow(/feePayer does not match/);
  });

  it("refuses an already-signed tx", () => {
    const payer = Keypair.generate();
    const tx = new Transaction();
    tx.feePayer = payer.publicKey;
    tx.recentBlockhash = "11111111111111111111111111111111";
    tx.add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: Keypair.generate().publicKey,
        lamports: 1,
      }),
    );
    tx.partialSign(payer);
    const b64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    expect(() => decodeUnsignedTx(b64, payer.publicKey)).toThrow(/already signed/);
  });

  it("refuses garbage and instruction-less transactions", () => {
    const payer = Keypair.generate();
    expect(() => decodeUnsignedTx("not-base64!!!", payer.publicKey)).toThrow();
    const empty = new Transaction();
    empty.feePayer = payer.publicKey;
    empty.recentBlockhash = "11111111111111111111111111111111";
    const b64 = empty.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    expect(() => decodeUnsignedTx(b64, payer.publicKey)).toThrow(/no instructions/);
  });
});
