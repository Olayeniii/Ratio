import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Keypair, PublicKey } from "@solana/web3.js";
import GetMusdcButton from "../components/GetMusdcButton";
import { claimMusdc } from "./faucet";

/**
 * "Get mUSDC" tests (Esta 2026-12-08). Connected wallets had no way to
 * get mUSDC in the app — the faucet was only mentioned in How it works.
 * The button is the connected-wallet equivalent of the burner's
 * automatic faucet claim. Render states are pinned via
 * renderToStaticMarkup (effects never run there); the claim helper is
 * unit-tested with a mocked fetch, including the faucet's real 429
 * daily-cap message — the UI must show it verbatim, never invent a
 * success.
 */
const mockWallet = vi.hoisted(() => ({
  publicKey: null as PublicKey | null,
  connected: false,
}));

const mockConnection = vi.hoisted(() => ({
  getTokenAccountBalance: vi.fn(async () => ({ value: { uiAmount: 250 } })),
}));

vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => ({ publicKey: mockWallet.publicKey, connected: mockWallet.connected }),
  useConnection: () => ({ connection: mockConnection }),
}));

const mockFundViaFaucet = vi.hoisted(() => vi.fn());
vi.mock("@/lib/solana", () => ({ fundViaFaucet: mockFundViaFaucet }));

import { POST as faucetPOST } from "../app/api/faucet/route";

function postRequest(body: unknown) {
  return new Request("http://localhost/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GetMusdcButton", () => {
  it("renders nothing when no wallet is connected", () => {
    mockWallet.publicKey = null;
    mockWallet.connected = false;
    expect(renderToStaticMarkup(<GetMusdcButton />)).toBe("");
  });

  it("renders the button and balance line when a wallet is connected", () => {
    mockWallet.publicKey = Keypair.generate().publicKey;
    mockWallet.connected = true;
    const html = renderToStaticMarkup(<GetMusdcButton />);
    expect(html).toContain("Get mUSDC");
    expect(html).toContain("Your mUSDC balance");
    expect(html).toContain("1,000 mUSDC per claim");
  });
});

describe("claimMusdc", () => {
  const wallet = Keypair.generate().publicKey.toBase58();

  it("returns success with the claimed amount", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, amountUsdc: 1000 }), { status: 200 }),
    ) as unknown as typeof fetch;
    const result = await claimMusdc(wallet, fetchFn);
    expect(result).toEqual({ ok: true, amountUsdc: 1000 });
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/faucet",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ wallet }) }),
    );
  });

  it("passes the faucet's 429 daily-cap message through verbatim", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ error: "The faucet hit its daily cap — try again in 10 h" }), { status: 429 }),
    ) as unknown as typeof fetch;
    const result = await claimMusdc(wallet, fetchFn);
    expect(result).toEqual({
      ok: false,
      error: "The faucet hit its daily cap — try again in 10 h",
      status: 429,
    });
  });

  it("returns a plain error when the network fails", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    const result = await claimMusdc(wallet, fetchFn);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("fetch failed");
  });
});

describe("POST /api/faucet", () => {
  it("rejects an invalid wallet address with 400", async () => {
    const res = await faucetPOST(postRequest({ wallet: "not-an-address" }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/valid Solana wallet address/);
    expect(mockFundViaFaucet).not.toHaveBeenCalled();
  });

  it("returns 1,000 mUSDC on a successful claim", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    mockFundViaFaucet.mockResolvedValueOnce({ ok: true, signature: "sig", status: 200 });
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, amountUsdc: 1000, wallet });
    expect(mockFundViaFaucet).toHaveBeenCalledWith(wallet);
  });

  it("passes a faucet 429 through as 429 with the faucet's message", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    mockFundViaFaucet.mockResolvedValueOnce({
      ok: false,
      error: "The faucet hit its daily cap — try again in 10 h",
      status: 429,
    });
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("The faucet hit its daily cap — try again in 10 h");
  });
});
