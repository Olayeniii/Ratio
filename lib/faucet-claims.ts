/**
 * Rate limits for the connected-wallet faucet (/api/faucet).
 *
 * 10 mUSDC + 0.01 SOL per claim, one claim per wallet per 24 h, and a
 * 100 mUSDC/day global total. The faucet wallet holds ~470 mUSDC and
 * also funds burner trades (10 mUSDC each), so the daily cap keeps a
 * reserve for burners. KV (Upstash Redis) is the source of truth when
 * configured; otherwise in-memory + data/faucet-claims.json, following
 * the lib/markets.ts persistence pattern. A KV failure falls back to
 * the local store for that call — a request is never crashed by KV
 * being unavailable. All amounts are raw mUSDC (6 dp).
 */
import fs from "fs";
import path from "path";
import { FAUCET_CLAIM_USDC_RAW } from "./constants";
import { getKvStore } from "./kv";

export const FAUCET_CLAIM_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const FAUCET_DAILY_CAP_RAW = 100_000_000; // 100 mUSDC/day

const DAY_KEY = (now: number) => `faucet:day:${new Date(now).toISOString().slice(0, 10)}`;
const WALLET_KEY = (wallet: string) => `faucet:claim:${wallet}`;

export type ClaimCheck =
  | { allowed: true }
  | { allowed: false; error: string; retryAfterMs?: number };

type ClaimStore = { claims: Record<string, number>; days: Record<string, number> };

let store: ClaimStore = { claims: {}, days: {} };
let loaded = false;

function filePath(): string | null {
  try {
    return path.join(process.cwd(), "data", "faucet-claims.json");
  } catch {
    return null;
  }
}

function loadFromFile() {
  if (loaded) return;
  loaded = true;
  const fp = filePath();
  if (!fp) return;
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as ClaimStore;
      if (parsed && typeof parsed === "object") {
        store = { claims: parsed.claims ?? {}, days: parsed.days ?? {} };
      }
    }
  } catch {
    // Corrupt/empty file: start empty rather than crash.
  }
}

function saveToFile() {
  const fp = filePath();
  if (!fp) return;
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(store, null, 2));
  } catch {
    // Read-only filesystem (e.g. serverless): in-memory store still works.
  }
}

/** Test-only reset of the in-memory store (tests delete the file too). */
export function resetClaimStore() {
  store = { claims: {}, days: {} };
  loaded = false;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function formatRetry(ms: number): string {
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `${mins} m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} m`;
}

async function readState(wallet: string, now: number): Promise<{ lastClaim: number | null; dayTotal: number }> {
  const kv = getKvStore();
  if (kv) {
    try {
      const [last, total] = await Promise.all([
        kv.get(WALLET_KEY(wallet)),
        kv.get(DAY_KEY(now)),
      ]);
      return { lastClaim: toNumber(last), dayTotal: toNumber(total) ?? 0 };
    } catch {
      // KV failed: fall through to the local store.
    }
  }
  loadFromFile();
  return { lastClaim: store.claims[wallet] ?? null, dayTotal: store.days[DAY_KEY(now)] ?? 0 };
}

export async function checkClaim(wallet: string, now: number = Date.now()): Promise<ClaimCheck> {
  const { lastClaim, dayTotal } = await readState(wallet, now);
  if (lastClaim !== null && now - lastClaim < FAUCET_CLAIM_COOLDOWN_MS) {
    const retryAfterMs = FAUCET_CLAIM_COOLDOWN_MS - (now - lastClaim);
    return {
      allowed: false,
      error: `Already claimed — next claim in ${formatRetry(retryAfterMs)}.`,
      retryAfterMs,
    };
  }
  if (dayTotal + FAUCET_CLAIM_USDC_RAW > FAUCET_DAILY_CAP_RAW) {
    return { allowed: false, error: "The faucet hit its daily cap — try again tomorrow." };
  }
  return { allowed: true };
}

/**
 * Reserve a claim (per-wallet timestamp + daily total). Returns false
 * when another request already reserved this wallet — the caller maps
 * that to 429. The KV wallet key uses NX so two concurrent claims for
 * the same wallet cannot both reserve. The daily total is
 * read-modify-write (not atomic); a race can overshoot the cap by one
 * claim at most — acceptable for devnet play money.
 */
export async function reserveClaim(wallet: string, amountRaw: number, now: number = Date.now()): Promise<boolean> {
  const kv = getKvStore();
  if (kv) {
    try {
      const leaseSeconds = Math.ceil(FAUCET_CLAIM_COOLDOWN_MS / 1000);
      const written = await kv.set(WALLET_KEY(wallet), String(now), { ex: leaseSeconds, nx: true });
      if (written === null) return false;
      const total = toNumber(await kv.get(DAY_KEY(now))) ?? 0;
      await kv.set(DAY_KEY(now), String(total + amountRaw), { ex: 48 * 3600 });
      return true;
    } catch {
      // KV failed mid-reserve: fall through to the local store.
    }
  }
  loadFromFile();
  if (store.claims[wallet] !== undefined && now - store.claims[wallet] < FAUCET_CLAIM_COOLDOWN_MS) return false;
  store.claims[wallet] = now;
  const day = DAY_KEY(now);
  store.days[day] = (store.days[day] ?? 0) + amountRaw;
  saveToFile();
  return true;
}

/** Undo a reservation after a failed transfer, so the wallet can retry. */
export async function releaseClaim(wallet: string, amountRaw: number, now: number = Date.now()): Promise<void> {
  const kv = getKvStore();
  if (kv) {
    try {
      await kv.del(WALLET_KEY(wallet));
      const total = toNumber(await kv.get(DAY_KEY(now))) ?? 0;
      await kv.set(DAY_KEY(now), String(Math.max(0, total - amountRaw)), { ex: 48 * 3600 });
      return;
    } catch {
      // KV failed: fall through to the local store.
    }
  }
  loadFromFile();
  delete store.claims[wallet];
  const day = DAY_KEY(now);
  store.days[day] = Math.max(0, (store.days[day] ?? 0) - amountRaw);
  saveToFile();
}
