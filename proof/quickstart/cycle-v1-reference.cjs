// Ratio proof — full pm-AMM cycle on Solana devnet, no mocks.
//   create (300s) -> buy YES -> wait for endTs -> resolve YES -> claim winnings
// Prints every tx signature. Devnet only. Wallet: ./devnet-wallet.json (gitignored).
const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scan = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;

function loadWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`created ${WALLET_FILE} (devnet only — never reuse on mainnet)`);
  return kp;
}

async function withRetry(fn, label, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); }
    catch (e) {
      const msg = String(e && e.message || e);
      if (i === tries - 1) throw e;
      console.log(`  [retry ${label} ${i + 1}/${tries}] ${msg.slice(0, 120)}`);
      await sleep(3000 * (i + 1));
    }
  }
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try { return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount); }
  catch { return 0; }
}

async function ensureUsdc(conn, owner) {
  if ((await usdcBalance(conn, owner)) >= 50) return "already-funded";
  console.log("claiming 1,000 mUSDC from the faucet…");
  const res = await fetch(`${APP}/api/faucet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json().catch(() => ({}));
  console.log(`faucet HTTP ${res.status}: ${JSON.stringify(body)}`);
  if (!res.ok) {
    const err = new Error(`faucet ${res.status}: ${body.error || "unknown"}`);
    err.faucetStatus = res.status;
    throw err;
  }
  await withRetry(() => conn.confirmTransaction(body.signature, "confirmed"), "confirm faucet");
  if (body.sol) console.log(`faucet also sent ${body.sol} devnet SOL`);
  return body;
}

async function ensureSol(conn, pubkey) {
  const bal = await withRetry(() => conn.getBalance(pubkey), "getBalance");
  if (bal >= 0.05 * LAMPORTS_PER_SOL) return bal;
  console.log("requesting a devnet SOL airdrop…");
  const sig = await withRetry(() => conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL), "airdrop");
  await withRetry(() => conn.confirmTransaction(sig, "confirmed"), "confirm airdrop");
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
  const conn = new Connection(RPC, "confirmed");
  const kp = loadWallet();
  console.log(`wallet  ${kp.publicKey.toBase58()}`);
  console.log(`time    ${new Date().toISOString()} (UTC) / ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT`);

  const faucet = await ensureUsdc(conn, kp.publicKey);
  console.log(`faucet  ${JSON.stringify(faucet)}`);
  const sol = await ensureSol(conn, kp.publicKey);
  console.log(`balance ${(sol / LAMPORTS_PER_SOL).toFixed(3)} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // 1. CREATE — 300 s minimum duration so resolve can be tested in-script.
  const { marketId, marketPda, signature: createSig } = await withRetry(() => client.send.createMarket({
    name: `Ratio proof ${new Date().toISOString().slice(0, 16)}`,
    durationSecs: 300,
    initialPriceBps: 5000,
    depositUsdc: 50,
  }), "createMarket");
  const market = new PublicKey(marketPda);
  console.log(`CREATE  marketPda=${marketPda} marketId=${marketId}`);
  console.log(`CREATE  sig=${createSig} ${scan(createSig)}`);

  let m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  const before = marketState(m);
  console.log(`PRICE   YES ${(before.price * 100).toFixed(2)}% endTs=${before.endTs} (ends in ${before.endTs - Math.floor(Date.now() / 1000)}s)`);

  // 2. TRADE — buy YES with 5 mUSDC (raw units; 2% fee, 1% slippage bound).
  const amountIn = 5_000_000;
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = Math.floor(output * 0.99);
  const swapSig = await withRetry(() => client.send.swap(market, "usdcToYes", amountIn, minOut), "swap");
  console.log(`SWAP    sig=${swapSig} ${scan(swapSig)}`);
  await sleep(1000);
  m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  const yesBal = await withRetry(() => conn.getTokenAccountBalance(
    getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey)), "yesBalance");
  console.log(`BOUGHT  ${yesBal.value.uiAmountString} YES for 5 mUSDC → YES now ${(marketState(m).price * 100).toFixed(2)}%`);

  // 3. WAIT for endTs, then RESOLVE as market authority (keeper-style script call).
  const endTs = m.endTs.toNumber();
  let waitMs = (endTs - Math.floor(Date.now() / 1000) + 5) * 1000;
  console.log(`WAIT    ${Math.ceil(waitMs / 1000)}s until endTs+5s…`);
  await sleep(waitMs);
  const resolveSig = await withRetry(() => client.send.resolveMarket(market, "yes"), "resolveMarket");
  console.log(`RESOLVE sig=${resolveSig} ${scan(resolveSig)}`);
  m = await withRetry(() => client.fetchMarket(market), "fetchMarket");
  console.log(`RESOLVED winningSide=${m.winningSide} (0=unresolved 1=YES 2=NO)`);

  // 4. CLAIM winnings (1 mUSDC per winning YES token).
  const claimSig = await withRetry(() => client.send.claimWinnings(market), "claimWinnings");
  console.log(`CLAIM   sig=${claimSig} ${scan(claimSig)}`);
  const yesAfter = await withRetry(() => conn.getTokenAccountBalance(
    getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey)), "yesBalance");
  console.log(`FINAL   YES=${yesAfter.value.uiAmountString} mUSDC=${await usdcBalance(conn, kp.publicKey)} SOL=${((await withRetry(() => conn.getBalance(kp.publicKey), "getBalance")) / LAMPORTS_PER_SOL).toFixed(3)}`);
  console.log(`LINK    ${APP}/market/${marketId}`);
  console.log("CYCLE COMPLETE: create → trade → resolve → claim");
}

main().catch((e) => { console.error("CYCLE FAILED:", e); process.exit(1); });
