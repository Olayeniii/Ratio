import { afterEach, describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import {
  checkClaim,
  releaseClaim,
  reserveClaim,
  resetClaimStore,
} from "./faucet-claims";
import { FAUCET_CLAIM_USDC_RAW } from "./constants";

/**
 * Faucet rate limits (2026-12-09): 10 mUSDC per claim, one claim per
 * wallet per 24 h, 100 mUSDC/day total. The tests run with no KV env
 * vars, so they exercise the in-memory + file fallback — the same
 * store the production route falls back to when KV is unavailable.
 * These tests write data/faucet-claims.json (gitignored); remove it
 * afterwards.
 */
const FILE = path.join(process.cwd(), "data", "faucet-claims.json");
const HOUR = 60 * 60 * 1000;

afterEach(() => {
  resetClaimStore();
  try {
    fs.unlinkSync(FILE);
  } catch {
    // Already gone.
  }
});

describe("faucet claims", () => {
  it("allows a first claim", async () => {
    expect(await checkClaim("walletA", 1_000_000)).toEqual({ allowed: true });
  });

  it("denies a second claim within 24 h with a retry time", async () => {
    const now = 1_000_000;
    expect(await reserveClaim("walletA", FAUCET_CLAIM_USDC_RAW, now)).toBe(true);
    const result = await checkClaim("walletA", now + HOUR);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.error).toMatch(/Already claimed — next claim in 23 h/);
      expect(result.retryAfterMs).toBe(23 * HOUR);
    }
  });

  it("allows a claim after 24 h", async () => {
    const now = 1_000_000;
    expect(await reserveClaim("walletA", FAUCET_CLAIM_USDC_RAW, now)).toBe(true);
    expect(await checkClaim("walletA", now + 24 * HOUR + 1000)).toEqual({ allowed: true });
  });

  it("denies when the 100 mUSDC daily cap is reached", async () => {
    const now = 1_000_000;
    for (let i = 0; i < 10; i++) {
      expect(await reserveClaim(`wallet${i}`, FAUCET_CLAIM_USDC_RAW, now)).toBe(true);
    }
    const result = await checkClaim("walletX", now + HOUR);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.error).toMatch(/daily cap/);
  });

  it("a release frees the wallet to claim again", async () => {
    const now = 1_000_000;
    expect(await reserveClaim("walletA", FAUCET_CLAIM_USDC_RAW, now)).toBe(true);
    await releaseClaim("walletA", FAUCET_CLAIM_USDC_RAW, now);
    expect(await checkClaim("walletA", now + HOUR)).toEqual({ allowed: true });
  });

  it("a second reserve for the same wallet is refused", async () => {
    const now = 1_000_000;
    expect(await reserveClaim("walletA", FAUCET_CLAIM_USDC_RAW, now)).toBe(true);
    expect(await reserveClaim("walletA", FAUCET_CLAIM_USDC_RAW, now + HOUR)).toBe(false);
  });
});
