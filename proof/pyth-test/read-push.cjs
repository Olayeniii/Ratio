// Ratio proof — read the SOL/USD Pyth push price account on Solana devnet.
// No Hermes key needed: the sponsored push feed account is read on-chain.
// PDA derivation replicated from @pythnetwork/pyth-solana-receiver's own
// getPriceFeedAccountForProgram (address.ts / PythSolanaReceiver.cjs):
//   seeds = [shardId as u16 LE (2 bytes), feedId (32 bytes)]
//   program = DEFAULT_PUSH_ORACLE_PROGRAM_ID pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT
// (The SDK's CJS entry itself fails to load under Node 24 here —
//  rpc-websockets subpath export error — so the derivation is inlined;
//  the program ID and seeds are copied verbatim from the installed SDK.)
const { Connection, PublicKey } = require("@solana/web3.js");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const SOL_USD_FEED_ID_HEX = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const PUSH_ORACLE_PROGRAM_ID = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const DEVNET_RECEIVER = "gSbePebfvPy7tRqimPoVecS2UsBvYv46ynrzWocc92s"; // docs.pyth.network

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, label, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); }
    catch (e) {
      if (i === tries - 1) throw e;
      console.log(`  [retry ${label} ${i + 1}/${tries}] ${String(e.message).slice(0, 140)}`);
      await sleep(4000 * (i + 1));
    }
  }
}

async function main() {
  const feedId = Buffer.from(SOL_USD_FEED_ID_HEX, "hex");
  const shardBuffer = Buffer.alloc(2);
  shardBuffer.writeUInt16LE(0, 0); // shard 0 = shard Pyth's crank keeps updated for popular feeds
  const [feedAccount] = PublicKey.findProgramAddressSync(
    [shardBuffer, feedId], PUSH_ORACLE_PROGRAM_ID);
  console.log(`feedId (hex)   ${SOL_USD_FEED_ID_HEX}`);
  console.log(`feedId (b58)   H6ARHf6YXhGYeQfUzQNGk6rDNnLBQKrenN712K4AQJEG`);
  console.log(`push program   ${PUSH_ORACLE_PROGRAM_ID.toBase58()}`);
  console.log(`push feed acct ${feedAccount.toBase58()}  (shard 0)`);
  console.log(`solscan        https://solscan.io/account/${feedAccount.toBase58()}?cluster=devnet`);

  const conn = new Connection(RPC, "confirmed");
  const info = await withRetry(() => conn.getAccountInfo(feedAccount), "getAccountInfo");
  if (!info) { console.log("RESULT: account does NOT exist on devnet — no sponsored push feed for SOL/USD shard 0"); process.exit(2); }
  console.log(`owner          ${info.owner.toBase58()} (devnet receiver program: ${DEVNET_RECEIVER})`);
  console.log(`data length    ${info.data.length} bytes, lamports ${info.lamports}`);

  // PriceUpdateV2 layout (Anchor): discriminator 8 | write_authority 32 |
  // verification_level u8 | PriceFeedMessage: feed_id 32 | price i64 @73 |
  // conf u64 @81 | exponent i32 @89 | publish_time i64 @93 | prev_publish_time
  // i64 @101 | ema_price i64 @109 | ema_conf u64 @117 | posted_slot u64 @125
  const dv = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
  const feedIdInAcct = Buffer.from(info.data.subarray(41, 73)).toString("hex");
  const price = dv.getBigInt64(73, true);
  const conf = dv.getBigUint64(81, true);
  const expo = dv.getInt32(89, true);
  const publishTime = dv.getBigInt64(93, true);
  const emaPrice = dv.getBigInt64(109, true);
  const postedSlot = dv.getBigUint64(125, true);
  const now = Math.floor(Date.now() / 1000);
  console.log(`feed_id in acct ${feedIdInAcct} (match: ${feedIdInAcct === SOL_USD_FEED_ID_HEX})`);
  console.log(`price raw      ${price}  conf ${conf}  expo ${expo}`);
  console.log(`SOL/USD        $${Number(price) * Math.pow(10, expo)}  (±$${Number(conf) * Math.pow(10, expo)})`);
  console.log(`EMA price      $${Number(emaPrice) * Math.pow(10, expo)}`);
  console.log(`publish_time   ${publishTime} (${new Date(Number(publishTime) * 1000).toISOString()}, age ${now - Number(publishTime)}s)`);
  console.log(`posted_slot    ${postedSlot}`);
  console.log(`RESULT: on-chain push read WORKS on devnet, price is ${now - Number(publishTime)}s old`);
}

main().catch((e) => { console.error("PYTH PUSH READ FAILED:", e.message); process.exit(1); });
