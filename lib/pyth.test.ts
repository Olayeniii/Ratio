import { describe, expect, it } from "vitest";
import type { Connection } from "@solana/web3.js";
import {
  decodePriceUpdateV2,
  pushPrice,
  pushPubkeyFor,
  readPushPrice,
} from "./pyth";
import { SYMBOL_FEEDS } from "./constants";

/** Build a minimal PriceUpdateV2 buffer for a feed id / price / publish time. */
function makeBlob(feedIdHex: string, price: number, publishTime: number): Buffer {
  const buf = Buffer.alloc(134);
  Buffer.from(feedIdHex.replace(/^0x/, ""), "hex").copy(buf, 41);
  // price as i64 with exponent -8
  buf.writeBigInt64LE(BigInt(Math.round(price * 1e8)), 73);
  buf.writeInt32LE(-8, 89);
  buf.writeBigInt64LE(BigInt(publishTime), 93);
  return buf;
}

function mockConn(data: Buffer | Error) {
  let calls = 0;
  const conn = {
    getAccountInfo: async () => {
      calls++;
      if (data instanceof Error) throw data;
      return { data };
    },
    calls: () => calls,
  };
  return conn as unknown as Connection & { calls: () => number };
}

describe("Pyth push — per-symbol reads", () => {
  const now = Math.floor(Date.now() / 1000);

  it("pushPubkeyFor returns the verified devnet accounts", () => {
    expect(pushPubkeyFor("SOL").toBase58()).toBe("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
    expect(pushPubkeyFor("BTC").toBase58()).toBe("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo");
    expect(pushPubkeyFor("ETH").toBase58()).toBe("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC");
    expect(pushPubkeyFor("DOGE").toBase58()).toBe("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"); // unknown -> SOL
  });

  it("readPushPrice decodes a BTC feed and tags the symbol", async () => {
    const blob = makeBlob(SYMBOL_FEEDS.BTC.feedId, 47581.89, now);
    const p = await readPushPrice(mockConn(blob), "BTC");
    expect(p).not.toBeNull();
    expect(p!.price).toBeCloseTo(47581.89, 2);
    expect(p!.symbol).toBe("BTC");
    expect(p!.source).toBe("pyth-push-devnet");
  });

  it("readPushPrice decodes an ETH feed and tags the symbol", async () => {
    const blob = makeBlob(SYMBOL_FEEDS.ETH.feedId, 1441.9, now);
    const p = await readPushPrice(mockConn(blob), "ETH");
    expect(p).not.toBeNull();
    expect(p!.price).toBeCloseTo(1441.9, 2);
    expect(p!.symbol).toBe("ETH");
  });

  it("readPushPrice refuses a feed mismatch (SOL bytes read as BTC)", async () => {
    const blob = makeBlob(SYMBOL_FEEDS.SOL.feedId, 59.5, now);
    expect(await readPushPrice(mockConn(blob), "BTC")).toBeNull();
    expect(await readPushPrice(mockConn(blob), "ETH")).toBeNull();
    // ...but the same bytes are fine as SOL.
    expect(await readPushPrice(mockConn(blob), "SOL")).not.toBeNull();
  });

  it("readPushPrice refuses a stale publish for any symbol", async () => {
    const blob = makeBlob(SYMBOL_FEEDS.BTC.feedId, 47581.89, now - 120);
    expect(await readPushPrice(mockConn(blob), "BTC")).toBeNull();
  });

  it("pushPrice falls back to the fallback connection for BTC too", async () => {
    const blob = makeBlob(SYMBOL_FEEDS.BTC.feedId, 47581.89, now);
    const primary = mockConn(new Error("fetch failed"));
    const fallback = mockConn(blob);
    const p = await pushPrice(primary, "BTC", fallback);
    expect(p).not.toBeNull();
    expect(p!.price).toBeCloseTo(47581.89, 2);
    expect(p!.symbol).toBe("BTC");
    expect(fallback.calls()).toBe(1);
  });

  it("decodePriceUpdateV2 reads the BTC feed id from a built blob", () => {
    const d = decodePriceUpdateV2(makeBlob(SYMBOL_FEEDS.BTC.feedId, 47581.89, now));
    expect(d!.feedId).toBe(SYMBOL_FEEDS.BTC.feedId);
    expect(d!.price).toBeCloseTo(47581.89, 2);
    expect(d!.publishTime).toBe(now);
  });
});
