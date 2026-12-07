// Ratio v2 proof — diagnostic: why did the whale hunt return 0 candidates?
// For N recent SOL fills, resolve the trader authority and print EVERY open
// position (all symbols) with size + liquidation price. Read-only, no key.
const { Connection } = require("@solana/web3.js");
const PHX = "https://perp-api.phoenix.trade";
const MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

async function main() {
  const n = Number(process.argv[2] || 25);
  const fillsRes = await fetch(`${PHX}/v1/trades/SOL/fills?limit=${n}`);
  const fills = await fillsRes.json();
  const sigs = [...new Set((fills.data || [])
    .filter((f) => f.instructionType === "PlaceMarketOrder")
    .map((f) => f.transactionSignature))];
  console.log(`fills=${(fills.data || []).length} placeMarketOrder sigs=${sigs.length}`);
  const conn = new Connection(MAINNET_RPC, "confirmed");
  const seen = new Set();
  let withAnyPos = 0, withSolPos = 0;
  for (const sig of sigs) {
    let tx;
    try { tx = await conn.getTransaction(sig, { encoding: "json", maxSupportedTransactionVersion: 0 }); }
    catch (e) { console.log(`  ${sig.slice(0, 8)} tx ERR ${String(e.message).slice(0, 80)}`); continue; }
    if (!tx) { console.log(`  ${sig.slice(0, 8)} tx null`); continue; }
    const msg = tx.transaction.message;
    // Versioned txs: web3.js exposes staticAccountKeys (PublicKey objects);
    // legacy/raw JSON exposes accountKeys (strings or {pubkey} objects).
    const keys = msg.staticAccountKeys || msg.accountKeys || [];
    if (!keys.length) { console.log(`  ${sig.slice(0, 8)} tx has 0 accountKeys`); continue; }
    const first = keys[0];
    const authority = typeof first === "string" ? first
      : first && first.pubkey ? (typeof first.pubkey === "string" ? first.pubkey : first.pubkey.toBase58())
      : first && first.toBase58 ? first.toBase58() : null;
    if (!authority) { console.log(`  ${sig.slice(0, 8)} first key has no pubkey`); continue; }
    if (seen.has(authority)) { console.log(`  ${short(authority)} dup`); continue; }
    seen.add(authority);
    let state;
    try {
      const r = await fetch(`${PHX}/v1/trader/state/${authority}`);
      if (!r.ok) { console.log(`  ${short(authority)} state HTTP ${r.status}`); continue; }
      state = await r.json();
    } catch (e) { console.log(`  ${short(authority)} state ERR`); continue; }
    const rows = [];
    for (const sa of state.snapshot.subaccounts || []) {
      const pm = (sa.margin && sa.margin.positions) || {};
      for (const pos of sa.positions || []) {
        const m = pm[pos.symbol];
        rows.push(`${pos.symbol} ${Number(pos.basePositionLots) >= 0 ? "long" : "short"} entry $${pos.entryPriceUsd} posVal ${m ? m.positionValue.ui : "?"} liq ${m ? m.liquidationPrice.ui : "?"}`);
      }
    }
    if (rows.length) withAnyPos++;
    if (rows.some((r) => r.startsWith("SOL"))) withSolPos++;
    console.log(`  ${short(authority)} positions: ${rows.length ? rows.join(" | ") : "NONE"}`);
    // Full address on record for qualifying SOL whales (|posVal| >= $1000, liq != -1).
    for (const sa of state.snapshot.subaccounts || []) {
      const pm = (sa.margin && sa.margin.positions) || {};
      for (const pos of sa.positions || []) {
        if (pos.symbol !== "SOL") continue;
        const m = pm.SOL;
        if (m && Number(m.liquidationPrice.ui) > 0 && Math.abs(Number(m.positionValue.ui)) >= 1000) {
          console.log(`  QUALIFYING WHALE full address: ${authority} | ${Number(pos.basePositionLots) >= 0 ? "long" : "short"} entry $${pos.entryPriceUsd} liq $${m.liquidationPrice.ui} posVal $${m.positionValue.ui}`);
        }
      }
    }
    await sleep(300);
  }
  console.log(`SUMMARY distinct traders=${seen.size} withAnyPosition=${withAnyPos} withSolPosition=${withSolPos}`);
}
main().catch((e) => { console.error("DIAG FAILED:", e); process.exit(1); });
