# Ratio v2 — Submission

**STATUS: ON HOLD — DO NOT SUBMIT.**

- No live market / trade / resolve exists yet. The pm-AMM faucet daily
  cap blocks all on-chain actions until ≈19:07 WAT 2026-12-07. There are
  no tx signatures to put in a submission.
- The full create → trade → resolve → claim cycle is queued behind the
  cap lift (`proof/quickstart/cycle-whale.cjs`, ready, unrun on-chain).
- No deployment, no demo video yet.

## When the hold lifts

1. Faucet cap lifts → run the full cycle once (proof script) → record tx
   signatures in `proof/PROOF.md` + `CLAIM_LEDGER.md`.
2. Deploy the app (Vercel or equivalent) with `HELIUS_RPC_URL` (+
   `MAINNET_RPC_URL`) and `PAYER_SECRET_KEY` from env — never in the repo.
3. Record the demo video following `DEMO-SCRIPT.md` (live hunt + Rekt
   Card + real market/trade/resolve, or the honest capped fallback).
4. Fill in the submission checklist below and re-verify every link opens.

## Submission checklist (unfilled — do not submit as-is)

- [ ] Project title + short description
- [ ] Problem + target user
- [ ] What was built (whale-liquidation betting on pm-AMM)
- [ ] Track + sponsor alignment (main track + PREDICT Spark $1,000 Best use of pm-AMM)
- [ ] Required technology usage (pm-AMM, Pyth push, Phoenix)
- [ ] Repository URL + access (no remote yet — local git only)
- [ ] Live demo URL
- [ ] Video URL + duration
- [ ] Setup + reproduction instructions (README)
- [ ] Team + contributor details
- [ ] Required declarations + forms
- [ ] License + IP
- [ ] Deadline + timezone: Tue 8 Dec 2026, 4pm ET (22:00 WAT)
- [ ] Every link opens for a judge
- [ ] Prior art disclosed: Pulse (pm-AMM price market) — v2 pivots to
      whale-liquidation betting; Perp Guard / Funding Markets not built
