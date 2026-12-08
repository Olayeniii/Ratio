import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Keypair, PublicKey } from "@solana/web3.js";
import GetMusdcButton from "../components/GetMusdcButton";
import { claimMusdc } from "./faucet";

/**
 * "Get mUSDC" tests (Esta 2026-12-08, rewired 2026-12-09). Connected
 * wallets had no way to get mUSDC in the app — the faucet was only
 * mentioned in How it works. The button is the connected-wallet
 * equivalent of the burner's automatic faucet claim. Since 2026-12-09
 * it sends from Ratio's own faucet wallet (the shared pm-AMM faucet
 * is down): 10 mUSDC + a 0.01 SOL fee top-up, 1 claim per wallet per
 * day, 100 mUSDC/day total. Render states are pinned via
 * renderToStaticMarkup (effects never run there); the claim helper is
 * unit-tested with a mocked fetch, and the route is tested with mocked
 * solana + claims modules — no network, no keys in any test.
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

const mockLoadFaucetWallet = vi.hoisted(() => vi.fn());
const mockSendUsdcFromFaucet = vi.hoisted(() => vi.fn());
const mockGetConnection = vi.hoisted(() => vi.fn());
vi.mock("@/lib/solana", () => ({
  FAUCET_CLAIM_USDC_RAW: 10_000_000,
  loadFaucetWallet: mockLoadFaucetWallet,
  sendUsdcFromFaucet: mockSendUsdcFromFaucet,
  getConnection: mockGetConnection,
}));

const mockCheckClaim = vi.hoisted(() => vi.fn());
const mockReserveClaim = vi.hoisted(() => vi.fn());
const mockReleaseClaim = vi.hoisted(() => vi.fn());
vi.mock("@/lib/faucet-claims", () => ({
  checkClaim: mockCheckClaim,
  reserveClaim: mockReserveClaim,
  releaseClaim: mockReleaseClaim,
}));

import { POST as faucetPOST } from "../app/api/faucet/route";

function postRequest(body: unknown) {
  return new Request("http://localhost/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCheckClaim.mockResolvedValue({ allowed: true });
  mockReserveClaim.mockResolvedValue(true);
  mockReleaseClaim.mockResolvedValue(undefined);
  mockLoadFaucetWallet.mockReturnValue(Keypair.generate());
  mockSendUsdcFromFaucet.mockResolvedValue({
    status: "sent",
    signature: "sig",
    solTopUpLamports: 10_000_000,
  });
  mockGetConnection.mockReturnValue({});
});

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
    expect(html).toContain("Get mUSDC · 10 free");
    expect(html).toContain("Your mUSDC balance");
    expect(html).toContain("10 mUSDC + 0.01 SOL for fees per claim");
  });
});

describe("claimMusdc", () => {
  const wallet = Keypair.generate().publicKey.toBase58();

  it("returns success with the claimed amount and SOL top-up", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, amountUsdc: 10, solTopUpLamports: 10_000_000 }), { status: 200 }),
    ) as unknown as typeof fetch;
    const result = await claimMusdc(wallet, fetchFn);
    expect(result).toEqual({ ok: true, amountUsdc: 10, solTopUpLamports: 10_000_000 });
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/faucet",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ wallet }) }),
    );
  });

  it("passes a 429 daily-cap message through verbatim", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ error: "The faucet hit its daily cap — try again tomorrow." }), { status: 429 }),
    ) as unknown as typeof fetch;
    const result = await claimMusdc(wallet, fetchFn);
    expect(result).toEqual({
      ok: false,
      error: "The faucet hit its daily cap — try again tomorrow.",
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
    expect(mockSendUsdcFromFaucet).not.toHaveBeenCalled();
  });

  it("returns 503 FAUCET_NOT_CONFIGURED when the faucet wallet is missing", async () => {
    mockLoadFaucetWallet.mockReturnValue(null);
    const wallet = Keypair.generate().publicKey.toBase58();
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe("FAUCET_NOT_CONFIGURED");
    expect(mockReserveClaim).not.toHaveBeenCalled();
    expect(mockSendUsdcFromFaucet).not.toHaveBeenCalled();
  });

  it("returns 429 when the wallet already claimed in the last 24 h", async () => {
    mockCheckClaim.mockResolvedValue({
      allowed: false,
      error: "Already claimed — next claim in 23 h.",
      retryAfterMs: 23 * 60 * 60 * 1000,
    });
    const wallet = Keypair.generate().publicKey.toBase58();
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Already claimed — next claim in 23 h.");
    expect(mockSendUsdcFromFaucet).not.toHaveBeenCalled();
  });

  it("returns 429 when the reserve is refused (concurrent claim)", async () => {
    mockReserveClaim.mockResolvedValue(false);
    const wallet = Keypair.generate().publicKey.toBase58();
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(429);
    expect(mockSendUsdcFromFaucet).not.toHaveBeenCalled();
  });

  it("releases the reservation and returns 502 when the transfer fails", async () => {
    mockSendUsdcFromFaucet.mockResolvedValue({ status: "error", error: "insufficient lamports" });
    const wallet = Keypair.generate().publicKey.toBase58();
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("insufficient lamports");
    expect(mockReleaseClaim).toHaveBeenCalledWith(wallet, 10_000_000);
  });

  it("returns 10 mUSDC + SOL top-up on a successful claim", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const res = await faucetPOST(postRequest({ wallet }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      amountUsdc: 10,
      solTopUpLamports: 10_000_000,
      signature: "sig",
      wallet,
    });
    expect(mockReserveClaim).toHaveBeenCalledWith(wallet, 10_000_000);
    expect(mockSendUsdcFromFaucet).toHaveBeenCalledWith({}, expect.anything(), 10_000_000, expect.anything());
  });
});
