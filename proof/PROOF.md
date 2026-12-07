# Ratio — dependency proof (whale liquidation betting)

> Status: **FIRST LIVE WHALE CYCLE COMPLETE — 2026-12-07 19:15–19:26 WAT (18:15–18:26 UTC). See §8.**
> Last updated: Mon 2026-12-07 ~19:35 WAT (18:35 UTC).
> Scope: Ratio pivot — whale liquidation betting on Solana devnet (pm-AMM)
> with live Phoenix Rise whale positions as the market source and Pyth push
> as settlement. Devnet only. No UI built, nothing pushed, nothing submitted.
> v1 proof (price markets, on hold over Pulse overlap) is archived at
> `~/workspace/perps-prediction-markets/ratio-v1-archive/proof/PROOF.md` —
> read it, do not overwrite it. This file is the record of the current build.
> Hackathon-master Phase 10 (dependency proof) + Phase 13 (claim ledger).

## Environment

| Item | Value |
|---|---|
| Date / time | Mon 2026-12-07, work 15:34–15:43 WAT (14:34–14:43 UTC) |
| Node | v24.22.1 |
| OS | Linux (sandbox VM) |
| Devnet RPC | `https://api.devnet.solana.com` (public; rate-limited, scripts retry) |
| Mainnet RPC (Phoenix tx lookups only, read-only) | `https://api.mainnet-beta.solana.com` (public; 429s seen, web3.js auto-retries) |
| Helius RPC | Connected + live (per parent check). **Upgraded 2026-12-07 to Developer $49/mo, FREE for one month: 10M credits/mo, 50 RPS** (was free tier 1M credits/mo, 10 RPS). Key stays in the vault — never in code, chat, or repo. See §7. |
| Phoenix REST | `https://perp-api.phoenix.trade` (public, no key) |
| pm-AMM deps | `@pm-amm/sdk` 0.2.0 (reused from v1 archive `node_modules`; v2 `quickstart/package.json` pins the same) |

## Verified constants (each re-verified live this session)

| Constant | Value | Re-verified |
|---|---|---|
| pm-AMM program ID | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | SDK + v1 archive; no on-chain call this session (faucet capped) |
| Devnet mUSDC mint | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` | v1 archive; not re-read on-chain this session |
| Faucet | `POST https://pm-amm-devnet.vercel.app/api/faucet` | §3: still 429 |
| Pyth SOL/USD feed ID | `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` | §2: feed id inside push account matches |
| Pyth push PriceUpdateV2 account | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` | §2, live read 14:35 UTC |
| Phoenix perps program (from public docs) | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` | search result (solos doc, Ellipsis Labs Rise source); not used on-chain by this proof |
| Phoenix markets | 115 live | §1: `GET /v1/view/exchange/markets` → 115, 14:35 UTC |

## Transaction evidence — what exists and what does not

**No pm-AMM transaction signatures exist in v2.** The faucet daily cap is
still in force, so no market was created, no trade, resolve or claim was
executed, and no signatures or Solscan tx links can be listed. Nothing in
this file should be read as claiming otherwise. The only signatures in this
proof are Phoenix *mainnet* fill transactions cited as the source of trader
addresses (read-only lookups, not transactions sent by this agent).

**UPDATE 18:27 UTC: that paragraph is now historical — the first live cycle
ran 19:15–19:26 WAT (§8). Real pm-AMM signatures now exist (create, 2 swaps,
resolve, claim) and are listed in §8.**

## 1. Whale positions — VERDICT: YES, public per-wallet positions exist, no key

### 1a. The endpoints (docs.phoenix.trade/api, OpenAPI `phoenix-public-api.json`, 85 paths)

| Endpoint | What it returns | Auth |
|---|---|---|
| `GET /v1/users/{user_pubkey}/positions?traderPdaIndex=0&status=open` | Open positions: side, `avgEntryPrice`, `entrySize`, `peakSize`, `realizedPnl`, `netPnl`, `openedAt`, `positionId`, `closeReason` (`liquidated` is a value) | none (`security: []`) |
| `GET /v1/trader/state/{authority_pubkey}` | Full snapshot per subaccount: live positions + HTTP-only `margin.positions[SYMBOL]` incl. **`liquidationPrice`** ("Estimated liquidation price; -1 when no boundary can be computed"), `positionValue`, `riskState`, `riskTier`, collateral, unrealized PnL | none (`security: []`) |
| `GET /v1/market/{symbol}/mark-price` | Live mark price (`{"markPrice":{"price":60.24}}` for SOL, 14:35 UTC) | none |
| `GET /v1/users/{user_pubkey}/liquidation-history` | Past liquidations for a wallet (for post-hoc reality check) | none (not yet called with a real wallet — see §4) |
| `GET /v1/trades/{symbol}/fills` | Recent market fills (price, size, tx signature, `instructionType`) — the discovery feed | none |

All five called live this session, HTTP 200, no key, no session.

### 1b. Live test with a real wallet (14:35 UTC)

Trader `DLwkVqaTFqsWFqA3m2ptuMFibTcyx54AzKuF2P1gGcr7` — the signer of a live
SOL `PlaceMarketOrder` fill (`3ngEKrRUe…`, 14:35:03 UTC) — returned:

- `positions`: BTC short 0.0198 @ $46,126 (opened 14:31:21Z); SOL short 81.76 @ $62.07 (opened 11:14:55Z, 79.7 already exited, ~2.06 SOL left, net PnL +$132.21).
- `trader/state`: collateral $11,947.90, unrealized PnL −$8.84, risk `healthy`/`safe`, BTC `liquidationPrice` **$641,537.00** (over-collateralised short — far boundary, correctly computed, not an error).

### 1c. Distance-to-liquidation ranking — YES, computable and PROVEN live

Per wallet, all three inputs are retrievable, no key:

- **entry** — `positions.avgEntryPrice`
- **liquidation price** — `trader/state → margin.positions[SYMBOL].liquidationPrice.ui`
- **mark price** — `GET /v1/market/SOL/mark-price`

`distancePct = |mark − liqPrice| / mark × 100`, rank ascending = closest to
rekt first. Proven live by `cycle-whale.cjs --hunt-only` (14:42 UTC, log
`whale-hunt-run2.log`), mark SOL $60.84:

| Rank | Whale (full address) | Side / entry | Liq price | Position value | Distance |
|---|---|---|---|---|---|
| #1 | `EfMwzsjP6RgvpzRB6ZN1ZWBDSLHCKm6DUgPiF3vESKne` | short / $83.66 | $72.43 | −$203,110 | **19.05%** |
| #2 | `TEY5zgBjT247DQ5n9EiHrLmHW6TZmxRFRqLqGf4FQNQ` | short / $81.06 | $72.72 | −$199,653 | **19.53%** |
| #3 | `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH` | short / $60.97 | $504.63 | −$4,160 | 729.44% |

(The two leaders are real ~$200k SOL shorts entered at $81–84 while SOL
fell to ~$60. Their liquidation prices moved slightly between runs —
$72.39→$72.43, $72.67→$72.72 — because the liquidation price is a **live
estimate** that moves with mark price/funding. The market must snapshot the
threshold at creation; see §4.)

**Caveats, recorded plainly:**
- `liquidationPrice` is `-1` (no computable boundary) for many positions —
  notably tiny/long positions whose collateral dwarfs the position. Those
  wallets cannot be ranked and are skipped. Longs in the sample mostly
  returned −1.
- The hunt's yield is low per fill: 25 recent SOL fills → 22 sigs → 6–7
  distinct traders (heavy duplication — the same few wallets, including
  delta-neutral market-makers with ~$1–4 positions in 100+ markets, dominate
  SOL fills). A leaderboard scan needs a larger fill window and dedup; the
  `HUNT_SAMPLE` env (default 8, raised to 25 here) controls this.
- Public mainnet RPC 429s during tx lookups (web3.js auto-retried, ~500 ms);
  a production scanner needs backoff and should prefer a keyed RPC.
- **No Phoenix leaderboard / top-traders / largest-positions endpoint
  exists.** The full OpenAPI spec (85 paths, fetched 14:35 UTC) contains no
  leaderboard, ranking, or top-trader route (the only "leaderboard" substring
  hits are stop-loss order paths). Ratio must build its own leaderboard by
  scanning fills → trader-state → ranking by distance. That is the design
  consequence: the leaderboard is Ratio-computed, not Phoenix-published.
- **Drift not probed.** Phoenix already satisfies the dependency, so no
  Drift check was run; a Drift fallback is unproven. Not needed for v2.

### 1d. Real data first — verdict

**Real per-wallet positions ARE retrievable, so v2 uses real Phoenix data.**
No demo whale is needed for the hunt path. Rule going forward: any whale
that is not a real live Phoenix position MUST be labelled **DEMO** in the
market name and the log — the cycle script enforces this by aborting when no
qualifying live whale is found rather than inventing one.

## 2. Pyth push price — re-verified live, and the $60.91 question

### 2a. Live read (14:35:58 UTC, log `pyth-push-run2.log`)

| Item | Value |
|---|---|
| SOL/USD | **$60.50154086** (±$0.02206, expo −8) |
| EMA price | $61.1183402 |
| publish_time | 2026-12-07T14:35:51Z — **7 s old at read** |
| posted_slot | 530494164 |
| feed_id in account | `ef0d8b6f…c280b56d` — **matches SOL/USD** |
| Owner / data length | `rec5EKMG…` / 134 bytes (PriceUpdateV2) |

Fresh (<60 s), feed matches, no key. **On-chain push remains the primary
settlement source. Hermes stays NOT working (401 no key, 403 with Esta's
trial key — v1 evidence, not re-tested this session; do not present Hermes
as working, do not pay for a Pyth plan).**

### 2b. Was v1's $60.91 reading wrong? NO — SOL is genuinely ~$60

Cross-checks at ~14:35–14:41 UTC, all independent:

- Dexscreener (SOL token pairs): Orca $60.40, Raydium $60.37, Orca $60.36.
- Phoenix SOL fills 14:35:00–14:35:13 UTC: $60.29–$60.41.
- Phoenix SOL mark price: $60.24 (14:35), $60.84 (14:42).
- Pyth push: $60.50 (14:35:51), $60.22–$60.35 across the cadence reads.

Pyth $60.50 sits within ~0.2% of every other source. The $60.91 (14:10 UTC)
→ $60.50 (14:35 UTC) move is real price action: the whale found in §1
entered a SOL short at $62.07 at 11:14 UTC and SOL fell through the day.
**Do not present $60.91 as an error; present SOL ≈ $60.2–$60.8 on
2026-12-07 afternoon UTC.**

### 2c. Push cadence / heartbeat — for the live Rekt Card

Measured 14:40:01–14:41:03 UTC, 5 reads 15 s apart (log
`pyth-push-cadence.log`, script `pyth-test/read-push-cadence.cjs`):

| Read | Price | publish_time | Age at read | Δpublish since previous |
|---|---|---|---|---|
| 1 | $60.2150 | 14:39:39 | 22 s | — |
| 2 | $60.2150 | 14:39:39 | 37 s | **0 s (no new push)** |
| 3 | $60.2552 | 14:40:23 | 9 s | 44 s |
| 4 | $60.3490 | 14:40:38 | 9 s | 15 s |
| 5 | $60.3321 | 14:40:51 | 12 s | 13 s |

**There is no fixed heartbeat.** Pushes arrive when the price moves:
gaps of 13–44 s in this window, and a read can be up to ~37 s old.
Builder guidance for the Rekt Card live distance: **poll the push account
every 15 s, always display the price age, and never assume sub-10 s
freshness.** A 15 s poll sees a fresh price on most polls; a 30 s poll is
also defensible, but the card must show "price X s old" so a stale distance
is visible, not silently presented as live. Do not poll faster than ~10 s —
it adds nothing (no new push exists most of the time) and burns public-RPC
quota.

## 3. Faucet status — STILL CAPPED, one check only, STOP

Single check 14:36:03 UTC with a fresh burner wallet
`ALMVZ5dUCEKV2ichrA75mCSZ25scHuTDwzkZAmFmzcZf` (script
`quickstart/faucet-burner-test.cjs`, log `faucet-check-run2.log`):

```text
faucet HTTP 429: {"error":"The faucet hit its daily cap — try again in 4 h"}
RESULT: faucet refused fresh burner — 429 The faucet hit its daily cap — try again in 4 h
```

- **No loop was run, no wait loop exists in v2.** The v1 loop was killed
  14:14:33 UTC and was not restarted.
- Reset: v1's precise `Retry-After: 14577` at 14:04:32 UTC ⇒ **≈18:07 UTC
  ≈ 19:07 WAT**. Today's "try again in 4 h" at 14:36 is consistent (3 h
  31 m remaining rounds to 4 h). No second POST was made to fetch a fresh
  `Retry-After` — one check was the task, and the v1 figure already pins
  the reset.
- The faucet is the sole blocker for the on-chain cycle. No alternative
  mUSDC source exists (mint authority is the faucet operator's key).

**UPDATE — cap lifted 18:07:39 UTC (19:07:39 WAT), verified live:**
single check with a fresh burner `7jxxJu4c3AZmSupwqmdyT7ccMhY9ZvJCvHVcXgdcmzYS`
returned HTTP 200, 1,000 mUSDC + 0.2 SOL,
sig `2JYNHR1yeNvyxyh3yTxTwYbZihCoKS9Az98iMoRJ7JktH4LzT2BV2vFZWuj8QoZifdGEWy6RCbtS9iWmUXb8JZmy`
([Solscan](https://solscan.io/tx/2JYNHR1yeNvyxyh3yTxTwYbZihCoKS9Az98iMoRJ7JktH4LzT2BV2vFZWuj8QoZifdGEWy6RCbtS9iWmUXb8JZmy?cluster=devnet)).
The cycle wallet then claimed 1,000 mUSDC + 0.2 SOL
(sig `8iC3vpzVQS66hTsFZNtNmxjqL3DBPJ5WbZNQXMxxaZUEKwuF2fWokw56K7ugzckyedTfxmvGqCKduoHeYc7c48F`),
and the app payer `3V6z83wNrcStWfnYpsQh8TCWVizX5NNRbm4JtFxV2gVT` claimed
1,000 mUSDC + 0.2 SOL
(sig `4Dci3gVKfAdiAuGRGdvYbnzuTEHndV7Wy8wdgeJthMNhzMRsoEmyXgz8t5ndh4D2a1bwffMdNPJ5iQKs4sBw6deh`).
Faucet rules confirmed by the llms.txt served at the live deployment:
1,000 mUSDC per claim, 1 per wallet per hour, plus a SOL drip to
low-balance wallets. The full cycle then ran (§8).

## 4. Whale cycle script — RUN, first live cycle complete (§8)

`quickstart/cycle-whale.cjs` (syntax-checked, `node --check` clean).
Adapted from v1 `cycle.cjs` (kept as `cycle-v1-reference.cjs`); `package.json`
pins the same deps. **The on-chain part has been executed — first live
cycle complete 2026-12-07 19:15–19:26 WAT (§8).** Runbook for a repeat run:

```bash
cd ~/workspace/perps-prediction-markets/ratio/proof/quickstart
npm install   # @pm-amm/sdk 0.2.0 etc. (v1 node_modules reused for proof only)
# Prefer Helius RPC for the run (see §7): export RPC_URL=<Helius devnet URL>
# and MAINNET_RPC_URL=<Helius mainnet URL> from the vault — never paste the
# key into code, chat, or the repo. Public RPCs remain the fallback.
node cycle-whale.cjs            # full cycle once; single faucet attempt, exits on 429
node cycle-whale.cjs --hunt-only   # read-only hunt + ranking (already proven, §1c)
```

What the full run does (create 300 s whale market → buy 5 mUSDC YES/REKT +
5 mUSDC NO/SURVIVE → wait to endTs+5 s → resolve on Pyth push vs snapshot
liquidation price → claim → reality-check vs Phoenix liquidation-history →
save `./whale-market-<id>.json`):

- Market: `Will <whale-short> get REKT by <HH:MM>?` — YES = REKT, NO = SURVIVE.
- Settlement rule (fixed at creation): LONG rekt iff Pyth SOL/USD ≤ liq
  price; SHORT rekt iff price ≥ liq price. SDK confirms `Side = "yes" |
  "no"`, `swap` accepts `"usdcToNo"`, `resolveMarket(market, side)`,
  `claimWinnings(market)` (checked in installed `@pm-amm/sdk` 0.2.0
  `dist/index.d.ts`).
- Whale hunt ranks by distance-to-liquidation (§1c); `WHALE=<address>`
  env override still verifies the position live first.
- **Honest limitation, built into the script and the market:** the market
  settles on the price crossing the *snapshot* liquidation threshold. That
  is a proxy for liquidation, not the liquidation event itself — the whale
  can add collateral, close, or reverse before endTs, and the live Phoenix
  liquidation price moves (observed §1c). After resolve, the script reads
  `liquidation-history` and records whether the whale was ACTUALLY
  liquidated; if the price rule and the real event disagree, the gap goes
  in PROOF.md. Do not claim the market proves a real liquidation happened.

**Bugs found and fixed during proof (both in the script now):**
1. web3.js v1.99 `getTransaction` on versioned txs exposes
   `staticAccountKeys` (PublicKey objects), not `accountKeys` — the first
   hunt run silently found 0 whales because legacy-tx keys are PublicKey
   objects (no `.pubkey` field) and v0-tx `accountKeys` is undefined.
   Fixed with a shape-tolerant extractor (string / `{pubkey}` / PublicKey).
   The fixed hunt is what produced §1c. Log: `whale-hunt-run1.log` (0,
   buggy) vs `whale-hunt-run2.log` (3 ranked, fixed).
2. Public RPC 429s during tx lookups — tolerated via web3.js retries plus
   a 400 ms politeness delay between trader-state calls.

## 5. Claim ledger (hackathon-master Phase 13)

| Claim | Status | Evidence |
|---|---|---|
| Phoenix exposes per-wallet open perp positions, public, no key | **Integrated** (real dependency exercised) | §1a–1b: live 200s for a real wallet, 14:35 UTC; `phx-positions.json`, `phx-trader-state.json` in /tmp |
| Phoenix returns a per-market estimated liquidation price per wallet | **Integrated** | §1b–1c: `liquidationPrice` in live `trader/state`; BTC $641,537.00; SOL $72.43 / $72.72 / $504.63 |
| Distance-to-liquidation ranking (closest to rekt first) is computable from Phoenix data | **Integrated** | §1c: hunt-only run ranked 3 live whales by distance; `whale-hunt-run2.log` |
| Top Whales list can be sourced from a Phoenix leaderboard | **Planned — NOT available** | No leaderboard/top-trader route in the 85-path OpenAPI spec; leaderboard must be Ratio-computed from fills (see §1c caveats) |
| Pyth push SOL/USD readable on devnet, fresh, no key | **Integrated** | §2a: $60.50, 7 s old, feed id matches; `pyth-push-run2.log` |
| Pyth push cadence measured | **Tested** | §2c: 13–44 s gaps, no fixed heartbeat; `pyth-push-cadence.log` |
| Hermes as settlement source | **NOT working** | v1: 401 no key, 403 with trial key. Not re-tested; do not present as working |
| pm-AMM market create / trade / resolve / claim (whale market) | **Integrated — PROVEN LIVE 2026-12-07 19:15–19:26 WAT (§8)** | create sig `3RExrNCV…`, YES swap `3xb4zv1Y…`, NO swap `2XJALwC…`, resolve `2Mfewm7…`, claim `o1wTtQr…` (full sigs in §8) |
| Whale market created, REKT/SURVIVE traded, resolved, claimed | **Integrated — PROVEN LIVE (§8)** | Market `276309651525111`, "Will J7cQ…NbrH get REKT by 19:25?", 600 s, resolved NO (SURVIVE) on Pyth $60.982798, claim returned the NO winnings; final wallet 750.186351 mUSDC / 0.061 SOL |
| Real whale used (no invented addresses) | **Integrated** | Hunt proven with 3 real whales (§1c); market whale is the real live Phoenix position `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH` (§8) |
| Demo whales labelled DEMO | **Implemented** (rule in script) | `cycle-whale.cjs` aborts rather than inventing a whale; no DEMO whale exists |
| Helius Developer RPC for hunt/keeper (50 RPS, 10M credits/mo) | **Implemented** (env-var support in scripts) / **Planned** (live use) | §7: `RPC_URL` + `MAINNET_RPC_URL` already honoured by `cycle-whale.cjs`; no call made with the key this session — key stays in vault, so live Helius use is unproven |
| Deployed / Demonstrated | **Planned** | No app, no deployment, no demo recording in v2 |
| Faucet daily cap | **Tested** (failure recorded, then **lifted 18:07 UTC**) | §3: 429 at 14:36 UTC, reset ~19:07 WAT; lifted 19:07:39 WAT, 3 claims succeeded (test burner, cycle wallet, app payer) |

## 6. Failure modes seen (this session)

1. Faucet daily cap → HTTP 429 `{"error":"The faucet hit its daily cap — try again in 4 h"}`. Global, not per-wallet (fresh burner). Reset ≈19:07 WAT. No loop run.
2. Whale hunt v1 run returned 0 candidates — caused by the web3.js
   versioned-tx accountKeys bug (§4). Fixed; re-run ranked 3 live whales.
3. Public mainnet RPC 429s during tx lookups — auto-retried by web3.js;
   hunt still completed in ~10 s. Production scanner needs a keyed RPC.
   Mitigation now available: Helius Developer (50 RPS, §7) via
   `MAINNET_RPC_URL` — not yet exercised live (key stays in vault).
4. Pyth push can be 37 s old at read — no fixed heartbeat (§2c). Rekt Card
   must show price age.
5. `liquidationPrice = -1` for many positions (no computable boundary) —
   those wallets are unrankable; the hunt skips them.
6. Hunt yield is low per fill (duplication + dust market-makers) — 25 fills
   → 6–7 distinct traders. A leaderboard scan needs a wider window.

## 7. Helius Developer plan — one-month free upgrade (2026-12-07 15:43 WAT)

Esta upgraded Helius to the **$49/month Developer plan FREE for one month**:
**10M credits/month, 50 RPS** (up from free tier 1M credits/month, 10 RPS).
This is the hackathon free Helius Developer month, claimed by submitting the
project to that bounty with a matching signup email. **It falls back to the
free tier after the month unless Esta pays** — anything built on the higher
limits must still work at 10 RPS / 1M credits, or the downgrade breaks it.
The key is in secure storage; it was not handled, copied, or used by this
proof agent, and it must never appear in code, chat, or the repo.

Where the higher limits matter for Ratio v2 proof/keeper work:

- **Whale hunt (mainnet tx lookups):** the hunt does one `getTransaction`
  per candidate fill plus one Phoenix `trader/state` call per distinct
  trader. On public mainnet RPC this session it hit 429s (§6 failure 3).
  At 50 RPS via `MAINNET_RPC_URL`, a 25-fill hunt (or a wider leaderboard
  scan) runs without throttling. `cycle-whale.cjs` already reads
  `MAINNET_RPC_URL` (and `RPC_URL` for devnet) from the environment — no
  code change needed, just export the vault URLs for the post-cap run (§4).
- **Keeper / Rekt Card polling:** the binding constraint on live distance
  is Pyth's irregular push cadence (13–44 s gaps, §2c), not RPC quota — a
  15 s poll is ~4 reads/min, trivial at either tier. Helius removes the
  *RPC* ceiling (devnet `getAccountInfo` 429s seen on the public endpoint
  in v1), so the keeper can poll every 15 s and run the hunt concurrently
  without sharing a 10 RPS budget. It does NOT make Pyth push faster.
- **Budget sense-check:** 10M credits/month ≈ 333k/day. A 15 s Pyth poll
  is ~5,760 reads/day; a leaderboard scan every 5 min is ~288 scans/day ×
  ~30 calls ≈ 8,640 calls/day. Both fit comfortably inside the Developer
  month — and inside the free 1M/month (33k/day) too, so the fallback does
  not break the design. If the builder adds heavier scanning (e.g. every
  fill for every market), re-check the budget before the month ends.

Status: env-var support **implemented** in the scripts; live Helius use
**not exercised** in this proof session (no key handled). The post-cap
cycle run (§4) is the first live use.

## 8. First live whale cycle — PROVEN LIVE 2026-12-07 19:15–19:26 WAT (18:15–18:26 UTC)

All devnet, all finalized. Snapshot saved at
`proof/quickstart/whale-market-276309651525111.json`. Every signature below
was re-verified on devnet by `getSignatureStatuses` after the run: status
`finalized`, `err: null`. Solscan links are `?cluster=devnet`.

### 8a. Whale — found via ladder step 2 (relaxed SOL)

| Item | Value |
|---|---|
| Whale | `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH` (real live Phoenix position, not invented) |
| Side / entry | short / **$60.56** |
| Liquidation price (snapshot) | **$143.95** (Phoenix live cross-margin estimate at hunt time) |
| Position value | **−$21,230.26** |
| Collateral | $35,991.51 |
| Mark at creation | $60.59 |
| Distance to liquidation at creation | **137.58%** |
| Risk | `healthy` / `safe` |
| Hunt path | Ladder step 1 (strict SOL, min $1,000) found **0** and aborted honestly (run 1); step 2 (relaxed SOL, min $100) found this whale. This is the same wallet as §1c rank #3 (then entry $60.97, liq $504.63, 729% — its liquidation price moved between runs, as §1c warned it would) |

### 8b. Market

| Item | Value |
|---|---|
| marketId | **276309651525111** |
| Market PDA | `G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV` |
| Name | "Will J7cQ…NbrH get REKT by 19:25?" |
| Created | 18:15:58 UTC (snapshot file `createdAtUtc` 18:15:56.8Z) |
| Duration | **600 s** (300 s hit program error 6012 `InvalidDuration` — the floor fails once build latency eats seconds; 600 s is the working minimum) |
| Seed deposit | 50 mUSDC |
| Link | https://pm-amm-devnet.vercel.app/market/276309651525111 |

### 8c. Transactions (all finalized, err null)

| Step | Signature | Slot |
|---|---|---|
| Faucet — cycle wallet (1,000 mUSDC + 0.2 SOL) | `8iC3vpzVQS66hTsFZNtNmxjqL3DBPJ5WbZNQXMxxaZUEKwuF2fWokw56K7ugzckyedTfxmvGqCKduoHeYc7c48F` | 530547695 |
| Create market | `3RExrNCV3KEv7AB4J7PcW99pBQ1mnqbhVbzVHwBMx8qps1mUQ2q2sJBfhvFjHgEYLsiAAcu3ditLyGsC2VBxWyo8` | 530549342 |
| Swap REKT (YES, 5 mUSDC) | `3xb4zv1YcHUrA1CqLQaVSboEP7fNVt2BBoAb5ZHP3dSRazN7v5tSTzrBmQMkeEchC7wxfZo3fKzWHGKuuCeLvj8w` | 530549359 |
| Swap SURVIVE (NO, 5 mUSDC) | `2XJALwCGpBjAWVNGapqevRbN1qSt8b5PWPgNncQsAZVbPsXAKxoUbUX69qa7yYLJx2n2fVb5DP3UuuHLTiC3i5yT` | 530549381 |
| Resolve (NO wins) | `2Mfewm7LRrTjKyVwk7EmcDAPBuCPqGUQXcCFT3y82zCrbgUKRwZ5hAMFrkMWAR2gh7mM57Eh5Ehy51hrL14MC7NQ` | 530551864 |
| Claim (NO winnings) | `o1wTtQrnKvkPF3DKgzCLdrvP5eSD2HucJP22b79SZEcuN9Up8chrM32mxPvbMUPaCquekEbrTqNA4uMrKvbavhb` | 530551884 |
| Faucet — app payer `3V6z83wNrcStWfnYpsQh8TCWVizX5NNRbm4JtFxV2gVT` (0.2 SOL / 1,000 mUSDC) | `4Dci3gVKfAdiAuGRGdvYbnzuTEHndV7Wy8wdgeJthMNhzMRsoEmyXgz8t5ndh4D2a1bwffMdNPJ5iQKs4sBw6deh` | 530549692 |
| Faucet — cap-lift test burner (1,000 mUSDC + 0.2 SOL) | `2JYNHR1yeNvyxyh3yTxTwYbZihCoKS9Az98iMoRJ7JktH4LzT2BV2vFZWuj8QoZifdGEWy6RCbtS9iWmUXb8JZmy` | 530547267 |

Solscan (devnet): https://solscan.io/tx/<signature>?cluster=devnet for each
signature above.

### 8d. Settlement + reality check

- Settle price: Pyth push SOL/USD **$60.982798**, publish_time 18:25:26 UTC
  (epoch 1796667926), **36 s old** at read.
- Rule (short): REKT iff price ≥ $143.95. $60.98 < $143.95 → **SURVIVE
  (NO) wins**, `winningSide = 2` confirmed on-chain (resolve tx above).
- Reality check: Phoenix `liquidation-history` for the whale is **empty**
  (`data: [], hasMore: false` in the snapshot JSON) — the whale was **NOT
  liquidated**, consistent with SURVIVE. The price rule and the real event
  agree here.
- Final cycle-wallet balance: **750.186351 mUSDC / 0.061 SOL** (started
  800 / 0.089; 50 seed + 10 trades out, ~10.19 mUSDC winnings back on NO).
  The 800 start (not 1,000) is the 200 mUSDC parked in the orphan markets
  below.

### 8e. Honest caveats — read these before citing §8

1. **The whale was 137% away and stayed healthy.** This run proves the
   mechanics end to end (create → trade both sides → resolve on Pyth →
   claim → reality check). It is **NOT a close call** and must not be
   presented as one. A near-rekt whale (like the §1c EfMw/TEY5 shorts at
   ~19%) would be a stronger demo; none was live at run time.
2. **Run 2 hung on websocket `confirmTransaction`** — broken from this
   sandbox; fixed with HTTP-polling confirm. Run 1 (strict hunt, 0 found)
   and run 2 produced no market.
3. **Run 4's Anchor `sendAndConfirm` 30 s client timeout created 4 orphan
   markets** (50 mUSDC seed each, un-traded, expiring). All four PDAs
   verified to exist on devnet, owned by the pm-AMM program
   `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, 1,470,325 lamports
   each:
   - `7VtNaRiVKLNQxgKdWpXKujKTFotHXRjHQemNvP6DL82x`
   - `22f5PrYKBhmsbWhQjPCmaZaZEkfAfvMwuPpNu7e5LbLZ`
   - `6UTAQ6ZV6HNcVfVESzcSZaudBEVSpXQjp4kcFKNzJSYL`
   - `4jwohHZS7f388tjdQdjCa7mCyQyRXjtyQNaS3WDdJW48`
   **200 mUSDC parked, recoverable by the creator via
   `withdrawLiquidity` / `claimLpResiduals` after expiry — NOT yet
   recovered.** Do not present the cycle wallet's 750.19 mUSDC as the full
   picture without this 200.
4. **Devnet `requestAirdrop` is closed (410 Gone)** — the pm-AMM faucet's
   SOL drip is the only SOL source on devnet for this flow. The cycle
   wallet and app payer both got their SOL from the faucet (0.2 SOL each).
5. **Backup wallet claimed** (separate fresh wallet, same faucet rules —
   1/hour per wallet): `2FZtbUZpE6Pr56dsrrV4eBAS4YFKezdiCwQWWT29KYzN`,
   **1,000 mUSDC / 0.2 SOL**, keypair saved at
   `proof/quickstart/backup-wallet.json` (devnet only, gitignored pattern).
6. Settlement remains the price-crossing proxy (§4): the market settles on
   the snapshot threshold, not on the liquidation event itself. In this
   run the proxy and the event agreed (both SURVIVE / not liquidated).

## What remains unproven

- Whether the price-crossing resolve matches a real Phoenix liquidation
  event for a whale that DOES get liquidated — §8's reality check agreed
  (both SURVIVE / not liquidated), but the disagreeing case (price rule
  says REKT, whale not actually liquidated, or vice versa) has not been
  observed.
- The 200 mUSDC parked in the 4 orphan markets (§8e.3) — not yet recovered
  via `withdrawLiquidity` / `claimLpResiduals`.
- Live Helius Developer RPC use — env support is in the scripts, but no
  call was made with the key this session; first live use was intended to
  be the post-cap cycle run (§4, §7) and is still unconfirmed.
- Any UI, deployment, or demo — none built in v2 proof scope.

## Files (this proof dir)

- `PROOF.md` — this file
- `quickstart/cycle-whale.cjs` — whale cycle (**RUN on-chain, first live cycle §8**; `--hunt-only` proven)
- `quickstart/whale-market-276309651525111.json` — snapshot of the first live cycle (§8)
- `quickstart/devnet-wallet.json` — cycle wallet keypair (devnet only, gitignored pattern; created on first real run)
- `quickstart/backup-wallet.json` — backup wallet keypair (devnet only, gitignored pattern; 1,000 mUSDC / 0.2 SOL, §8e.5)
- `quickstart/cycle-v1-reference.cjs` — v1 cycle, reference only
- `quickstart/faucet-burner-test.cjs` — single faucet check (used §3)
- `quickstart/whale-hunt-diag.cjs` — hunt diagnostic (all-symbols positions)
- `quickstart/package.json` — deps for the post-cap run (`npm install` first)
- `pyth-test/read-push.cjs` — Pyth push read (used §2a)
- `pyth-test/read-push-cadence.cjs` — cadence measurement (used §2c)
- Logs: `pyth-push-run2.log`, `pyth-push-cadence.log`, `faucet-check-run2.log`,
  `whale-hunt-run1.log` (buggy, 0), `whale-hunt-run2.log` (fixed, 3 ranked),
  `whale-hunt-diag-run1.log` (buggy), `whale-hunt-diag-run2.log`,
  `whale-top-addresses.log`
- (No `faucet-wait.sh` in v2 — no loop.)
