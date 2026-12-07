// Ratio v2 proof — WHALE cycle on Solana devnet, no mocks.
//   hunt (read-only, Phoenix, no key) -> fund -> create whale market (600s)
//   -> buy YES (REKT) + buy NO (SURVIVE) -> wait for endTs
//   -> resolve on Pyth push SOL/USD vs snapshot liquidation price -> claim
//
// UNRUN — do not execute the on-chain part until the pm-AMM faucet daily cap
// lifts (reset ~19:07 WAT 2026-12-07) and fresh funding is confirmed.
// `--hunt-only` runs ONLY the read-only whale hunt + distance ranking and
// exits before any funding or on-chain call. No faucet loop anywhere.
//
// Market question: "Will <whale> get liquidated by <time>?"
//   YES = REKT (liquidated), NO = SURVIVE (not liquidated).
// Settlement rule (fixed at creation, snapshot in the log + market name):
//   LONG  -> REKT if Pyth SOL/USD <= liquidationPrice at endTs
//   SHORT -> REKT if Pyth SOL/USD >= liquidationPrice at endTs
// The threshold is the Phoenix-estimated liquidation price SNAPSHOTTED at
// market creation. It is a proxy, not a verified on-chain liquidation:
// the whale can add collateral, close, or reverse before endTs, and the
// live Phoenix liquidation price moves. After resolve, the script checks
// Phoenix /v1/users/{whale}/liquidation-history (read-only) and records
// whether the whale was ACTUALLY liquidated — informational only, it does
// not change the resolve. Any demo whale that is not a real live Phoenix
// position MUST be labelled DEMO in the market name and the log.
//
// Whale hunt (ranking = distance to liquidation, closest to rekt first):
//   1. GET /v1/trades/SOL/fills (public) -> recent PlaceMarketOrder txs.
//   2. getTransaction (mainnet public RPC) -> first signer = trader authority.
//   3. GET /v1/trader/state/{authority} (public) -> open SOL position +
//      margin.positions.SOL.liquidationPrice; GET /v1/market/SOL/mark-price.
//   4. distancePct = |mark - liqPrice| / mark * 100. Rank ascending.
//   5. Pick the closest-to-rekt SOL position with |positionValue| >= $1,000
//      and a computable liquidation price (liq != -1).
//   Env override: WHALE=<base58 authority> skips the hunt (still verifies
//   the position live first — never trust a stale address).
//   Only SOL positions: settlement is Pyth SOL/USD push only (v2 scope).
//
// Wallet: ./devnet-wallet.json (devnet only, gitignored — created on first run).
const fs = require("fs");
const { Connection, Keypair, PublicKey, Transaction, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const MAINNET_RPC = process.env.MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PHX = "https://perp-api.phoenix.trade";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";
const HUNT_ONLY = process.argv.includes("--hunt-only");
const HUNT_SAMPLE = Number(process.env.HUNT_SAMPLE || 20); // candidate traders examined
const MIN_POSITION_USD = Number(process.env.MIN_POSITION_USD || 1000);
const SOL_USD_FEED_ID_HEX = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const PUSH_ORACLE_PROGRAM_ID = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const PUSH_FEED_ACCT = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scan = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// ---------- generic helpers ----------
async function withRetry(fn, label, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); }
    catch (e) {
      const msg = String((e && e.message) || e);
      if (i === tries - 1) throw e;
      console.log(`  [retry ${label} ${i + 1}/${tries}] ${msg.slice(0, 120)}`);
      await sleep(3000 * (i + 1));
    }
  }
}

async function getJson(url, label) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${label} HTTP ${res.status}`);
  return res.json();
}

// ---------- Pyth push read (inlined parse, same as proof/pyth-test/read-push.cjs) ----------
async function readPythSol(conn) {
  const info = await withRetry(() => conn.getAccountInfo(PUSH_FEED_ACCT), "pythPush");
  if (!info) throw new Error("Pyth push feed account missing on devnet");
  const dv = new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength);
  const feedIdInAcct = Buffer.from(info.data.subarray(41, 73)).toString("hex");
  if (feedIdInAcct !== SOL_USD_FEED_ID_HEX) throw new Error(`Pyth feed id mismatch: ${feedIdInAcct}`);
  const price = dv.getBigInt64(73, true);
  const expo = dv.getInt32(89, true);
  const publishTime = Number(dv.getBigInt64(93, true));
  const slot = dv.getBigUint64(125, true);
  return {
    price: Number(price) * Math.pow(10, expo),
    publishTime,
    slot: slot.toString(),
    ageSec: Math.floor(Date.now() / 1000) - publishTime,
  };
}

// ---------- Phoenix whale hunt (read-only, no key) ----------
async function phoenixMarkPrice(symbol) {
  const j = await getJson(`${PHX}/v1/market/${symbol}/mark-price`, `mark-price ${symbol}`);
  return Number(j.markPrice.price);
}

async function traderSolPosition(authority) {
  const state = await getJson(`${PHX}/v1/trader/state/${authority}`, `trader-state ${short(authority)}`);
  const out = [];
  for (const sa of state.snapshot.subaccounts || []) {
    const margin = sa.margin || {};
    const posMargins = margin.positions || {};
    for (const pos of sa.positions || []) {
      if (pos.symbol !== "SOL") continue;
      const pm = posMargins.SOL;
      const liq = pm ? Number(pm.liquidationPrice.ui) : -1;
      const posValue = pm ? Number(pm.positionValue.ui) : null;
      out.push({
        authority,
        subaccountIndex: sa.subaccountIndex,
        side: Number(pos.basePositionLots) >= 0 ? "long" : "short",
        baseLots: Number(pos.basePositionLots),
        entryPriceUsd: Number(pos.entryPriceUsd),
        positionValueUsd: posValue,
        liquidationPrice: liq,
        collateralUsd: Number(sa.collateral) / 1e6,
        riskState: margin.riskState || null,
        riskTier: margin.riskTier || null,
      });
    }
  }
  return out;
}

async function huntWhale() {
  const mark = await phoenixMarkPrice("SOL");
  console.log(`PHX mark SOL $${mark}`);
  // Candidate authorities: signers of recent SOL PlaceMarketOrder fills.
  // Widened 2026-12-07 (Esta: 25 fills found 2 tiny positions): 100 fills,
  // biggest trades first by |quoteQty| — a whale's fills are big.
  const fills = await getJson(`${PHX}/v1/trades/SOL/fills?limit=100`, "SOL fills");
  const sigs = [...new Set((fills.data || [])
    .filter((f) => f.instructionType === "PlaceMarketOrder")
    .sort((a, b) => Math.abs(Number(b.quoteQty ?? 0)) - Math.abs(Number(a.quoteQty ?? 0)))
    .map((f) => f.transactionSignature))].slice(0, HUNT_SAMPLE);
  console.log(`HUNT ${sigs.length} candidate fill txs`);
  const mainnet = new Connection(MAINNET_RPC, "confirmed");
  const ranked = [];
  const seen = new Set();
  for (const sig of sigs) {
    let tx;
    try {
      tx = await withRetry(() => mainnet.getTransaction(sig, { encoding: "json", maxSupportedTransactionVersion: 0 }), `getTx ${sig.slice(0, 8)}`, 3);
    } catch (e) { console.log(`  skip ${sig.slice(0, 8)}: tx lookup failed (${String(e.message).slice(0, 80)})`); continue; }
    if (!tx) continue;
    const msg = tx.transaction.message;
    // Versioned txs: web3.js exposes staticAccountKeys (PublicKey objects);
    // legacy/raw JSON exposes accountKeys (strings or {pubkey} objects).
    const keys = msg.staticAccountKeys || msg.accountKeys || [];
    const first = keys[0];
    const authority = typeof first === "string" ? first
      : first && first.pubkey ? (typeof first.pubkey === "string" ? first.pubkey : first.pubkey.toBase58())
      : first && first.toBase58 ? first.toBase58() : null;
    if (!authority || seen.has(authority)) continue;
    seen.add(authority);
    let positions;
    try { positions = await traderSolPosition(authority); }
    catch (e) { console.log(`  skip ${short(authority)}: trader-state failed (${String(e.message).slice(0, 80)})`); continue; }
    for (const p of positions) {
      if (p.liquidationPrice <= 0) { console.log(`  skip ${short(authority)}: no computable liquidation price`); continue; }
      if (p.positionValueUsd === null || Math.abs(p.positionValueUsd) < MIN_POSITION_USD) {
        console.log(`  skip ${short(authority)}: SOL position $${p.positionValueUsd} < $${MIN_POSITION_USD} min`); continue;
      }
      const distancePct = Math.abs(mark - p.liquidationPrice) / mark * 100;
      ranked.push({ ...p, markPrice: mark, distancePct });
      console.log(`  CANDIDATE ${short(authority)} ${p.side} entry $${p.entryPriceUsd} liq $${p.liquidationPrice} pos $${p.positionValueUsd} mark $${mark} distance ${distancePct.toFixed(2)}%`);
    }
    await sleep(400); // be polite to the public API
  }
  ranked.sort((a, b) => a.distancePct - b.distancePct);
  console.log(`RANKED ${ranked.length} qualifying SOL positions, closest to rekt first:`);
  ranked.forEach((r, i) => console.log(`  #${i + 1} ${short(r.authority)} ${r.side} liq $${r.liquidationPrice} distance ${r.distancePct.toFixed(2)}% pos $${r.positionValueUsd}`));
  return ranked[0] || null;
}

// ---------- pm-AMM funding / cycle (v1 pattern, NOT RUN until faucet cap lifts) ----------
function loadWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`created ${WALLET_FILE} (devnet only — never reuse on mainnet)`);
  return kp;
}

// Confirm via HTTP polling, NOT conn.confirmTransaction(sig, "confirmed"):
// the string-signature path subscribes over websocket, and wss to the
// public devnet RPC is broken from this sandbox (egress proxy returns
// plain HTTP to the TLS handshake -> EPROTO "wrong version number", the
// ws client retries forever and confirmTransaction never resolves).
// getSignatureStatus is plain HTTPS and works. SDK/Anchor sends use the
// blockhash strategy (HTTP block-height polling), so they are unaffected.
async function confirmSig(conn, sig, label) {
  for (let i = 0; i < 30; i++) {
    const st = await conn.getSignatureStatus(sig, { searchTransactionHistory: true });
    const s = st && st.value;
    if (s && s.err) throw new Error(`${label} failed on-chain: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return s;
    await sleep(3000);
  }
  throw new Error(`${label} not confirmed after ~90s of polling`);
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try { return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount); }
  catch { return 0; }
}

async function ensureUsdc(conn, owner) {
  if ((await usdcBalance(conn, owner)) >= 60) return "already-funded";
  console.log("claiming 1,000 mUSDC from the faucet (single attempt, no loop)…");
  const res = await fetch(`${APP}/api/faucet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json().catch(() => ({}));
  console.log(`faucet HTTP ${res.status}: ${JSON.stringify(body)}`);
  if (!res.ok) {
    throw new Error(`faucet ${res.status}: ${body.error || "unknown"} — STOP, rerun after the cap lifts (~19:07 WAT 2026-12-07). Do NOT loop.`);
  }
  await withRetry(() => confirmSig(conn, body.signature, "confirm faucet"), "confirm faucet");
  if (body.sol) console.log(`faucet also sent ${body.sol} devnet SOL`);
  return body;
}

async function ensureSol(conn, pubkey) {
  const bal = await withRetry(() => conn.getBalance(pubkey), "getBalance");
  if (bal >= 0.05 * LAMPORTS_PER_SOL) return bal;
  console.log("requesting a devnet SOL airdrop…");
  const sig = await withRetry(() => conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL), "airdrop");
  await withRetry(() => confirmSig(conn, sig, "confirm airdrop"), "confirm airdrop");
  return withRetry(() => conn.getBalance(pubkey), "getBalance");
}

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff), endTs };
}

async function main() {
  console.log(`time ${new Date().toISOString()} (UTC) / ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT`);
  console.log(`mode ${HUNT_ONLY ? "HUNT-ONLY (read-only, no funding, no on-chain calls)" : "FULL WHALE CYCLE"}`);

  // 0. HUNT — real Phoenix whale, ranked by distance to liquidation.
  let whale = null;
  if (process.env.WHALE) {
    const authority = process.env.WHALE;
    console.log(`WHALE override ${authority} — verifying live…`);
    const positions = await traderSolPosition(authority);
    const mark = await phoenixMarkPrice("SOL");
    const cands = positions
      .filter((p) => p.liquidationPrice > 0 && p.positionValueUsd !== null && Math.abs(p.positionValueUsd) >= MIN_POSITION_USD)
      .map((p) => ({ ...p, markPrice: mark, distancePct: Math.abs(mark - p.liquidationPrice) / mark * 100 }))
      .sort((a, b) => a.distancePct - b.distancePct);
    whale = cands[0] || null;
    if (!whale) throw new Error(`WHALE ${authority} has no qualifying open SOL position live — abort, do not invent one`);
  } else {
    whale = await huntWhale();
  }
  if (!whale) throw new Error("no qualifying whale found live — abort, do not invent a whale or use a DEMO whale unlabeled");
  console.log(`WHALE ${whale.authority} ${whale.side} entry $${whale.entryPriceUsd} liq $${whale.liquidationPrice} pos $${whale.positionValueUsd} mark $${whale.markPrice} distance ${whale.distancePct.toFixed(2)}% risk ${whale.riskState}/${whale.riskTier}`);

  if (HUNT_ONLY) {
    console.log("HUNT-ONLY DONE — no funding, no market, no transactions. Full cycle still unrun.");
    return;
  }

  // 1. FUND — single faucet attempt; 429 means stop, not loop.
  const conn = new Connection(RPC, "confirmed");
  const kp = loadWallet();
  console.log(`wallet  ${kp.publicKey.toBase58()}`);
  const faucet = await ensureUsdc(conn, kp.publicKey);
  console.log(`faucet  ${JSON.stringify(faucet)}`);
  const sol = await ensureSol(conn, kp.publicKey);
  console.log(`balance ${(sol / LAMPORTS_PER_SOL).toFixed(3)} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // Override the SDK's send path: PmAmmClient.sendIxs() calls
  // provider.sendAndConfirm() -> connection.confirmTransaction(), whose
  // subscription path needs a working websocket — broken from this sandbox
  // (see confirmSig note above), so every send "times out" at 30 s even
  // though the tx finalizes on-chain, and the retry loop then creates
  // DUPLICATE markets/trades. Every SDK send.* routes through sendIxs,
  // so replacing this one method fixes create/swap/resolve/claim alike:
  // build the tx, sign with the cycle keypair, sendRawTransaction (HTTPS),
  // confirm by HTTP polling. Same instructions, same signers, same result.
  client.sendIxs = async (ixs, signers = []) => {
    const tx = new Transaction().add(...ixs);
    tx.feePayer = kp.publicKey;
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    if (signers && signers.length) tx.partialSign(...signers);
    tx.sign(kp);
    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    await confirmSig(conn, sig, "sendIxs");
    return sig;
  };

  // 2. CREATE — 600 s. NOT 300 s: the program enforces market duration
  // >= 300 s (llms.txt: "Market duration >= 300 s"), and endTs is computed
  // from wall-clock Date.now() at build time; by execution the on-chain
  // duration is a few seconds shorter, so exactly 300 s simulates as
  // ~296-299 s and fails with InvalidDuration (6012) in initialize_market.
  // 600 s clears the floor with margin and still resolves in 10 min.
  // YES = REKT, NO = SURVIVE.
  const endDate = new Date(Date.now() + 600 * 1000);
  const endLabel = endDate.toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });
  const marketName = `Will ${short(whale.authority)} get REKT by ${endLabel}?`;
  const snapshot = {
    whale: whale.authority, side: whale.side, entryPriceUsd: whale.entryPriceUsd,
    liquidationPrice: whale.liquidationPrice, positionValueUsd: whale.positionValueUsd,
    markPriceAtCreation: whale.markPrice, distancePctAtCreation: whale.distancePct,
    collateralUsd: whale.collateralUsd, riskState: whale.riskState, riskTier: whale.riskTier,
    settlement: "Pyth push SOL/USD 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE; LONG rekt if price <= liq, SHORT rekt if price >= liq",
    createdAtUtc: new Date().toISOString(), marketName,
  };
  const { marketId, marketPda, signature: createSig } = await withRetry(() => client.send.createMarket({
    name: marketName, durationSecs: 600, initialPriceBps: 5000, depositUsdc: 50,
  }), "createMarket");
  const market = new PublicKey(marketPda);
  snapshot.marketId = marketId; snapshot.marketPda = marketPda; snapshot.createSig = createSig;
  console.log(`CREATE  marketPda=${marketPda} marketId=${marketId}`);
  console.log(`CREATE  sig=${createSig} ${scan(createSig)}`);
  console.log(`CREATE  name="${marketName}" liq=$${whale.liquidationPrice} (${whale.side})`);

  let m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  const before = marketState(m);
  console.log(`PRICE   YES ${(before.price * 100).toFixed(2)}% endTs=${before.endTs} (ends in ${before.endTs - Math.floor(Date.now() / 1000)}s)`);

  // 3. TRADE — buy 5 mUSDC YES (REKT) and 5 mUSDC NO (SURVIVE).
  for (const [dir, label] of [["usdcToYes", "YES=REKT"], ["usdcToNo", "NO=SURVIVE"]]) {
    const amountIn = 5_000_000;
    const st = marketState(await withRetry(() => client.fetchMarket(market), "fetchMarket"));
    const { output } = estimateSwapOutput(st.x, st.y, st.lEff, amountIn * 0.98, dir === "usdcToYes" ? "yes" : "no");
    const minOut = Math.floor(output * 0.99);
    const swapSig = await withRetry(() => client.send.swap(market, dir, amountIn, minOut), `swap ${dir}`);
    console.log(`SWAP ${label} sig=${swapSig} ${scan(swapSig)}`);
    await sleep(1000);
  }
  m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  console.log(`BOUGHT  5 mUSDC YES + 5 mUSDC NO → YES now ${(marketState(m).price * 100).toFixed(2)}%`);

  // 4. WAIT for endTs, then RESOLVE by the snapshot rule on Pyth push price.
  const endTs = m.endTs.toNumber();
  const waitMs = (endTs - Math.floor(Date.now() / 1000) + 5) * 1000;
  console.log(`WAIT    ${Math.ceil(waitMs / 1000)}s until endTs+5s…`);
  await sleep(waitMs);
  const pyth = await readPythSol(conn);
  console.log(`PYTH    SOL/USD $${pyth.price} publish_time ${new Date(pyth.publishTime * 1000).toISOString()} (age ${pyth.ageSec}s) slot ${pyth.slot}`);
  const rekt = whale.side === "long" ? pyth.price <= whale.liquidationPrice : pyth.price >= whale.liquidationPrice;
  const winningSide = rekt ? "yes" : "no";
  console.log(`SETTLE  ${whale.side} liq $${whale.liquidationPrice} vs Pyth $${pyth.price} → ${rekt ? "REKT (YES wins)" : "SURVIVE (NO wins)"}`);
  snapshot.settlePrice = pyth.price; snapshot.settlePublishTime = pyth.publishTime;
  snapshot.winningSide = winningSide;
  const resolveSig = await withRetry(() => client.send.resolveMarket(market, winningSide), "resolveMarket");
  console.log(`RESOLVE sig=${resolveSig} ${scan(resolveSig)}`);
  m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  console.log(`RESOLVED winningSide=${m.winningSide} (0=unresolved 1=YES 2=NO)`);
  snapshot.resolveSig = resolveSig;

  // 5. CLAIM winnings (1 mUSDC per winning YES/NO token).
  const claimSig = await withRetry(() => client.send.claimWinnings(market), "claimWinnings");
  console.log(`CLAIM   sig=${claimSig} ${scan(claimSig)}`);
  snapshot.claimSig = claimSig;
  console.log(`FINAL   mUSDC=${await usdcBalance(conn, kp.publicKey)} SOL=${((await withRetry(() => conn.getBalance(kp.publicKey), "getBalance")) / LAMPORTS_PER_SOL).toFixed(3)}`);
  console.log(`LINK    ${APP}/market/${marketId}`);

  // 6. REALITY CHECK (read-only): was the whale actually liquidated on Phoenix?
  try {
    const liqHist = await getJson(`${PHX}/v1/users/${whale.authority}/liquidation-history?limit=5`, "liquidation-history");
    snapshot.phoenixLiquidationHistory = liqHist;
    console.log(`REALITY Phoenix liquidation-history for ${short(whale.authority)}: ${JSON.stringify(liqHist).slice(0, 500)}`);
    console.log("NOTE: resolve followed the fixed price-crossing rule, not this history. If they disagree, record the gap in PROOF.md — the market settles on the snapshot threshold, which is a proxy for liquidation, not the liquidation event itself.");
  } catch (e) {
    console.log(`REALITY liquidation-history check failed (informational only): ${String(e.message).slice(0, 120)}`);
  }
  fs.writeFileSync(`./whale-market-${marketId}.json`, JSON.stringify(snapshot, null, 2));
  console.log(`SNAPSHOT saved ./whale-market-${marketId}.json`);
  console.log("WHALE CYCLE COMPLETE: hunt -> create -> trade REKT + SURVIVE -> resolve -> claim");
}

main().catch((e) => { console.error("WHALE CYCLE FAILED:", e); process.exit(1); });
