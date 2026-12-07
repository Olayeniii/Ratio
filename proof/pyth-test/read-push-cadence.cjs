// Ratio v2 proof — measure the Pyth SOL/USD push feed update cadence on devnet.
// Reads the PriceUpdateV2 account N times, ~15 s apart, and logs publish_time
// each time. Read-only, no key, no transactions. Used to set a realistic
// polling interval for the Rekt Card live distance.
const { Connection, PublicKey } = require("@solana/web3.js");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const FEED_ACCT = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
const READS = Number(process.env.READS || 5);
const GAP_MS = Number(process.env.GAP_MS || 15000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readOnce(conn) {
  const info = await conn.getAccountInfo(FEED_ACCT);
  if (!info) throw new Error("push feed account missing");
  const dv = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
  const price = dv.getBigInt64(73, true);
  const expo = dv.getInt32(89, true);
  const publishTime = Number(dv.getBigInt64(93, true));
  const slot = dv.getBigUint64(125, true);
  return { price: Number(price) * Math.pow(10, expo), publishTime, slot: slot.toString() };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  let prev = null;
  for (let i = 0; i < READS; i++) {
    const r = await readOnce(conn);
    const now = Math.floor(Date.now() / 1000);
    const dt = prev ? r.publishTime - prev.publishTime : null;
    console.log(`read ${i + 1}/${READS} now=${new Date().toISOString()} price=$${r.price.toFixed(4)} publish_time=${r.publishTime} (${new Date(r.publishTime * 1000).toISOString()}, age ${now - r.publishTime}s) slot=${r.slot}${dt === null ? "" : `  Δpublish=${dt}s${dt === 0 ? " (SAME publish_time — no new push since last read)" : ""}`}`);
    prev = r;
    if (i < READS - 1) await sleep(GAP_MS);
  }
  console.log("CADENCE DONE");
}

main().catch((e) => { console.error("CADENCE FAILED:", e.message); process.exit(1); });
