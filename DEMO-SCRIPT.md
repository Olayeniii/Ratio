# Ratio v2 — Demo Script

For the hackathon demo (2–3 min). Devnet only, play money. The full
on-chain loop needs the pm-AMM faucet cap lifted (≈19:07 WAT 2026-12-07);
until then, demo the live hunt + Rekt Card and be explicit about the cap.

## 0. Before the demo

- `npm install && cp .env.example .env.local` (payer key = devnet only).
- `npm test && npm run build` — then `npm run start` (do NOT run build
  while a dev server is running; it corrupts `.next`).
- Check the faucet: `curl -X POST https://pm-amm-devnet.vercel.app/api/faucet
  -d '{"wallet":"<fresh burner>"}'`. If 429, say so on camera and demo
  the read-only path (steps 1–2) + the honest 502 on step 3.

## 1. The problem (15s)

"Whales get liquidated in public and everyone watches. Nobody lets you
bet on it." Show the Hunter: live SOL price in the ticker, Top Whales
ranked closest to rekt first — real Phoenix positions, LIVE badges.

## 2. The Rekt Card (45s)

Click the top whale (EfMw… short, ~$200k, ~19% to liq). Show: entry
$83.66, liquidation $72.43, the pulsing distance bar. Wait for a price
tick — point at the tick time changing and the distance recomputing live.
Pick the deadline: Friday 8pm UTC for the real question, or Demo 6 min
to see a resolve inside the demo.

## 3. Open the market (30s)

Click **Open Ratio Market** → "Deploying to Solana…" → Betting Floor.
If the faucet is capped, this shows the real error ("This account may not
be used to pay transaction fees" / 503 without payer) — say so plainly:
no fake market is ever shown. If the cap has lifted, the market deploys
and the floor shows live REKT/SURVIVE prices.

## 4. Bet + traction (45s, needs a live market)

- **1-Click Bet REKT · 5 mUSDC**: fresh burner, auto-funded, real swap.
  Show the tx signature + Solscan link and the recomputed claim
  ("Claim if REKT: X mUSDC · pending on-chain resolve").
- **Simulate Traction**: two opposing burner trades; Vol updates live.
- Read the resolve rule aloud: "REKT if SOL hits the whale's liquidation
  price before the deadline, otherwise SURVIVE." Plus the early-close line.

## 5. Auto-resolve (30s–6 min, needs a live market + Demo 6 min deadline)

After the trade, the keeper counts down 5s ("Pyth Keeper Polling Margin
Ratio…") then polls every 15s. With the 6-minute demo deadline, the
market genuinely resolves after the deadline on the on-chain Pyth push
price — REKT if SOL touched $72.43, else SURVIVE — and the claim
recomputes from the actual trade. Show the resolve tx on Solscan.

## 6. Honest limits (15s)

- Devnet only, play money (mUSDC).
- Settlement is the price crossing the snapshot liquidation threshold —
  a proxy, not proof the whale was actually liquidated (post-hoc check
  vs Phoenix liquidation-history is planned).
- Whale board is usually 2–3 whales; when the hunt finds none, the
  labelled DEMO fallback shows instead of invented positions.
- Hermes does not work (403 with the trial key) — settlement is the
  on-chain Pyth push feed, staleness-gated at 60s.
- Helius Developer month (50 RPS) ends ~2027-01-07; the app's polling
  budget fits the free tier after that.

## Fallback if the faucet is still capped

Demo steps 1–2 (live hunt + Rekt Card) plus the API error paths on
camera (`/api/whales` live, `/api/price` live, create-market 503/502).
Do NOT fake a market, trade, or resolve on screen.
