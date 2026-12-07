// Ratio proof — faucet test for a FRESH burner wallet (task 4).
// Generates a brand-new keypair, POSTs it to the pm-AMM faucet, records the
// exact response. Run AFTER the daily cap lifts (the cycle loop funds the
// quickstart wallet first). Never reuses a funded wallet: the 1/hour limit
// is per wallet, so a fresh pubkey is the honest burner test.
const { Keypair } = require("@solana/web3.js");

const APP = "https://pm-amm-devnet.vercel.app";

async function main() {
  const kp = Keypair.generate();
  const pubkey = kp.publicKey.toBase58();
  console.log(`fresh burner pubkey: ${pubkey}`);
  console.log(`time: ${new Date().toISOString()} (UTC)`);
  const res = await fetch(`${APP}/api/faucet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey }),
  });
  const body = await res.json().catch(() => ({}));
  console.log(`faucet HTTP ${res.status}: ${JSON.stringify(body)}`);
  if (res.ok) {
    console.log(`RESULT: fresh burner funded — ${body.amount} mUSDC + ${body.sol} SOL, sig ${body.signature}`);
    console.log(`solscan: https://solscan.io/tx/${body.signature}?cluster=devnet`);
  } else {
    console.log(`RESULT: faucet refused fresh burner — ${res.status} ${body.error || ""}`);
  }
}

main().catch((e) => { console.error("FAILED:", e); process.exit(1); });
