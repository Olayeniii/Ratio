/**
 * Shared Vercel KV (Upstash Redis) access for Ratio.
 *
 * Same env-var pattern as lib/markets.ts: Vercel KV (legacy) sets
 * KV_REST_API_URL / KV_REST_API_TOKEN; an Upstash Redis store created
 * via the Vercel Marketplace sets UPSTASH_REDIS_REST_URL /
 * UPSTASH_REDIS_REST_TOKEN instead. Prefer the KV_* pair when both are
 * present. KV is always optional: getKvStore() returns null when the vars
 * are missing, and callers must fall back to in-memory behaviour — a
 * request is never crashed by KV being unavailable.
 */
import { createClient } from "@vercel/kv";

/** Minimal KV surface the app needs (get / set / delete). */
export interface KvStore {
  get(key: string): Promise<unknown>;
  /** Returns "OK" when the write landed, null when an NX write was refused.
   * Options are exactly the lease shape (both fields always present). */
  set(key: string, value: string, opts?: { ex: number; nx: true }): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

/** True when either KV connection env var pair is present. */
export function kvConfigured(): boolean {
  return Boolean(
    (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) ||
      (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
  );
}

/** The KV store, or null when it is not configured. Never throws. */
export function getKvStore(): KvStore | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const client = createClient({ url, token });
  return {
    get: (key) => client.get(key),
    set: (key, value, opts) =>
      opts ? client.set(key, value, opts) : client.set(key, value),
    del: (key) => client.del(key),
  };
}
