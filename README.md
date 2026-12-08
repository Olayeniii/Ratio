# Ratio — Ratio the Whale

**"Don't just watch them get rekt. Ratio the Whale."**

Bet on whether a specific whale wallet gets its leveraged perp position
liquidated — on a real pm-AMM market that auto-resolves on price.

**One-sentence promise:** bet on whether a specific whale wallet gets its
leveraged perp position liquidated, on a real pm-AMM market that
auto-resolves on price.

Built for the **Solana Perps & Prediction Markets hackathon** (submissions
close Tue 8 Dec 2026, 4pm ET) — main track + the **PREDICT Spark $1,000
Best use of pm-AMM bounty**. pm-AMM is the core of the product: every
market, trade and settlement goes through it. This is a complete rebuild —
v1 (the `/ratio` X-composer) was scrapped 2026-12-07 and archived at
`~/workspace/perps-prediction-markets/ratio-v1-archive/`.

## Product

| Page | What it does |
| --- | --- |
| `/` Hunter | Perp terminal: left sidebar + top bar (live SOL/USD, LIVE badge) + hero + wallet input + **Top Whales** leaderboard, ranked closest to rekt first (distance% ascending, NOT by wallet size) + right rail (Market/Stats for the closest whale) + Live Feed strip (session Pyth ticks, real only). |
| `/hunt` Rekt Card | One cohesive position report (not bordered boxes): truncated wallet, big entry/liquidation, pulsing-only-under-5% Volcanic **Distance to Liquidation** bar that recomputes live on every price tick (mark + tick time + age shown), deadline picker as clearly selectable states, **Open Ratio Market** with an explanation of what happens next. Position values come from ONE snapshot object passed from the Hunter (entry/liquidation/leverage/snapshot time in the URL) — never re-derived. Shareable via URL query. |
| `/market` Betting Floor | "Will [Wallet] get liquidated by [deadline]?" Two massive buttons **REKT** (Volcanic red, %) / **SURVIVE** (Volcanic gold, %), live pm-AMM prices, **Your wallet** card (connect Phantom/Solflare + wallet-signed bet + claim after resolve — server prepares unsigned txs only), Judge Demo Mode (1-Click Bet, Simulate Traction), Pyth Keeper panel. |

## Design — Volcanic palette, FLAT (Esta 2026-12-07 16:43: "no explicit gradients")

**No explicit gradients anywhere in the UI.** The five-stop Volcanic
gradient (`#0D0D0D` → `#3A0A0A` → `#A10E0E` → `#FF4D1C` → `#FFB347`, 180°)
remains the brand definition only — the UI itself is flat: flat Eruption
`#F05228` for the primary CTA, flat Lava `#C93620` for the distance bar,
flat Molten Gold `#FFAD43` for live/highlights, on Obsidian/Basalt.
UI tokens (ChatGPT review 2026-12-07, merged with the approved palette):
Obsidian `#101010` (background), Basalt `#1B1413` (cards/inputs), Magma
`#3A1B17` (borders/selected surfaces), Lava `#C93620` (liquidation warnings),
Eruption `#F05228` (primary CTA), Molten Gold `#FFAD43` (live data/selected),
Ash `#E9E0D8` (primary text), Smoke `#93827B` (secondary text).
Components are proper design-system components (`components/ui/`:
Card>CardHeader/CardTitle/CardContent/CardFooter composition, Button with
variant/size unions and hover/focus/disabled/loading states, pill Badge,
Tabs, Stat) built per the frontend-ui-engineering skill, with evidence
from real trading UIs — Hyperliquid (4 regions, order-ticket right rail,
liquidation price highlighted in the position row), dYdX (market header
leads with the survival price, positions panel with tabs), Drift (flat
dark surfaces — paused post-exploit, not a live venue), Jupiter Perps
(entry/liquidation/fees shown BEFORE confirm), Phoenix (public market
data, trader state by address), Dexscreener (numbers-first column, dense
rows), shadcn/ui (semantic tokens, --radius root, Card 1px border +
shadow-sm + rounded-xl, Button 36px / hover 90% / focus 3px ring /
disabled 50%). See CLAIM_LEDGER.md "Flat UI rebuild" for the full
source list and which skill sections were applied vs not applied.
Palette is deliberately dialled back: most surfaces stay dark and quiet —
Volcanic red/gold is the signal (danger, live, primary CTA), not the
decoration. The one exception, per Esta 2026-12-07 16:28: ChatGPT's take is
adopted almost exactly as the design — big hero "Ratio the Whale.", top
bar with a session SOL change, right-rail sparkline from real session ticks
(`components/Sparkline.tsx`), sidebar "Track. Predict. Profit." card — with
the colours toned down only. NO whale-tail graphic, no whale silhouette or
image anywhere in the UI (Esta 2026-12-07 16:31); the hero's drama comes
from the type and the Pressure Mark. Sans-serif for headings and body, monospace
ONLY for addresses, prices, timestamps and metadata.

**Logo — FINAL, ChatGPT production package (landed 2026-12-07 17:18).**
Pressure Mark, refinement B / Tighter Offset: two opposing chevron masses
with a narrowing gap, a small Molten Ember bar in the centre, lowercase
`ratio` wordmark. No letter R, no whale, no skull. Source:
`logo/chatgpt-package/ratio_identity_package/` (zip:
`~/workspace/user/files/Ratio_Logo_Production_Package_0_27h6.zip`).
Colours: Obsidian `#191919`, Molten Ember `#F06432`, Magma Gold `#F2A34A`,
Ash `#EEEAE3`. Honest provenance, per the package README: these are **clean
vector starter assets reconstructed from the approved visual direction, not
recovered original Bézier source files** — do not claim they are original
source files. The wordmark is live SVG text (Inter / Manrope / Arial
fallback); before trademark filing or high-volume print it needs optical
review and, if required, conversion to outlines. Clear space: at least the
width of the central orange bar on all sides. Never stretch, skew, rotate,
or add effects. The interim Pressure Mark R (`components/PressureMark.tsx`)
is retired and deleted — no R mark remains anywhere in the app.

Favicon set (all from the package, not redrawn): `app/icon.svg` (package
app icon — rounded Obsidian tile, reversed symbol), `app/apple-icon.png`
(180×180 touch icon — Next.js serves `apple-icon` only as jpg/jpeg/png,
so an `apple-icon.svg` 404s; the reversed-symbol SVG lives on in the
`public/` tile below), `public/favicon-16x16.png`
and `public/favicon-32x32.png` (package symbol PNGs composited onto an
Obsidian tile — the package PNGs are transparent), `public/apple-touch-icon.png`
(180×180, same treatment). **Package defect found 2026-12-07 while verifying
the 16px render: the package's `ratio-symbol-*.png` and
`ratio-app-icon-512.png` files contain only the Molten Ember bar — the
chevron masses are transparent/missing in them (verified by sampling pixels).
The SVG masters are correct, so the PNG favicons above were rendered from
the package's own SVG path data (PIL, 4× supersampled, exact coordinates
and colours), not from the broken PNGs — and `lib/logo.test.ts` now samples
a chevron pixel in each PNG so a bar-only file fails the test.** Header/sidebar use the dark-background horizontal
lockup (`public/ratio-logo-dark.svg` — tile stripped so it sits directly on
the app's Obsidian `#101010`; the light lockup's Obsidian marks would be
invisible on dark, so the dark variant is the one that reads). Hero and
Rekt Card headers use the symbol alone (`public/ratio-symbol-dark.svg`).
No web manifest in the project — none was created; the favicon set above is
the complete set. The **Motion Design Director** skill is installed
(`~/workspace/custom-skills/motion-design-director/`) for the demo video /
submission film. Esta's own **Logo Design Director v1.1.0** skill is also
installed (`~/workspace/custom-skills/logo-design-director/`).

**Resolve rule (stated on the market page, exactly):**

> REKT if the price hits the whale's liquidation price before the deadline, otherwise SURVIVE.

> If the whale closes early, the price rule still decides: if the price hit the liquidation price before the deadline, REKT — even if the whale closed early. If it never hit, SURVIVE.

**Bettable symbols: SOL, BTC, ETH.** Each market settles on its own Pyth feed — SOL markets on SOL/USD, BTC on BTC/USD, ETH on ETH/USD (on-chain Pyth push accounts + Pyth Pro History candles per symbol). BTC/ETH betting is wired in code and tests; a live BTC or ETH market cycle has not been run yet — do not claim it is proven live until one is.

**Auto-resolve, no button.** There is deliberately no manual resolve button
anywhere. After a trade, the page counts down 5s ("Pyth Keeper Polling
Margin Ratio…") then polls `POST /api/resolve` every 15s (paused when the
tab is hidden). The keeper resolves on the price path over the whole market
window (see below) — only after the deadline. It refuses, with the
exact reason, before the deadline, without a liquidation price, or without
usable window evidence.

**Window resolution — the whole window decides, not one price.** The
keeper reads the Pyth Pro History one-minute candles for the market's
symbol over [createdAt, deadline] (`lib/pyth-history.ts`, `fixed_rate@200ms` channel,
Bearer `PYTH_PRO_API_KEY`, server-side only). Any touch of the
liquidation price in the window resolves REKT (window low for a long,
high for a short) — a wick to the liq on Wednesday still counts on
Friday. SURVIVE needs the full window covered with no touch. If the
window is incomplete and there's no touch, the keeper refuses and retries
— the outcome never depends on when someone calls `/api/resolve`. 15
minutes past the deadline with coverage still incomplete, the market
surfaces "unresolved, needs manual review" — still unresolved, never
auto-resolved (`lib/keeper.ts`).

**Settlement is a price proxy, not the liquidation event itself.** The
market settles on its symbol's price crossing the liquidation price snapshot taken at
market creation. The whale can close, add collateral, or reverse before
the deadline, and Phoenix's live liquidation estimate moves. After a
resolve, the plan is a post-hoc reality check against Phoenix
`liquidation-history` (built into the proof script, not yet run). Do not
claim a resolved market proves a real liquidation happened.

**Units, honestly labelled.** pm-AMM trades are in mUSDC. The demo trade
is **5 mUSDC** (the v1 demo size). The payout is recomputed from the actual
trade — shares bought redeem at 1 mUSDC each if that side wins — never a
hardcoded number. Until resolved: "Claim: pending on-chain resolve".

**Corrections applied (spec errors, fixed not followed):**
- "20x Long SOL, Entry $180, Liquidation $195" was inverted — a long
  liquidates BELOW entry. The app computes liq from leverage/mark
  (`liq ≈ entry·(1 − 0.9/lev)` for longs) and validates direction only for
  the isolated estimate. Phoenix's real liquidation price is a cross-margin
  account estimate and can sit on either side of entry — the app accepts
  it as reported and the keeper rule is purely mark-vs-liq per side.
- "Bought 50 REKT shares for 32.5 SOL" was an example size — demo is 5 mUSDC.
- "Claim 76.9 SOL" was an example — the claim is recomputed from the trade.

## ChatGPT UI review fixes (2026-12-07, 6.8/10 → applied)

ChatGPT rated the Volcanic UI 6.8/10: visual identity 8/10, colour 8.5/10,
but typography 6/10, hierarchy 6.5/10, dashboard layout 6/10. Its P0/P1
fixes were applied in full (tests 39/39, build clean, re-screenshotted):
- **P0 trust:** the footer is now state-aware — it states exactly one data
  state (live Phoenix vs DEMO), never both claims at once
  (`components/DataStateFooter.tsx`, `lib/position.ts` `footerCopy`).
  Position values are a single source of truth: one snapshot object built
  on the Hunter and passed verbatim to the Rekt Card in the URL
  (entry/liquidation/leverage/live/snapshot time), with leverage labelled
  "est." and liquidation a "cross-margin estimate — moves with price", and
  the snapshot time shown on both screens. "1 wallets" fixed ("1 wallet").
- **P1 structure:** sans headings/body, mono only for addresses/prices/
  timestamps; desktop width 600px → terminal shell (sidebar + top bar,
  content up to 1120px); Rekt Card is one cohesive report with bigger
  entry/liquidation figures, deadline as clearly selectable states, and a
  CTA that explains what happens next; distance bar is thicker, fills
  smoothly, and pulses ONLY under 5%; live price fades subtly on tick.
- **UI reference structure adopted** (`docs/ratio-ui-chatgpt-take.png`):
  left sidebar (Hunter / Top Whales / Betting Floor / Tools-soon), top bar
  with live SOL price + LIVE badge, hero, hunter input, Top Whales, right
  rail (Market/Stats, big price, distance, deadline, CTA), Live Feed strip.
  Its palette density was NOT adopted (orange on every surface — dialled
  back to quiet dark surfaces, colour as signal only). Its numbers were
  NOT copied: SOL "$161.03" is wrong (real SOL ~$61.21 this afternoon,
  Pyth push), "0x4F…9aD" is an Ethereum-style address, not Solana, and
  "1,247 wallets" was invented — every number on screen is live
  Phoenix/Pyth data or an honestly labelled DEMO/session value.

## Whale data — real Phoenix first (corrected 2026-12-07)

An earlier check concluded Phoenix had no public per-wallet position
endpoint. **That was wrong.** The proof agent found the real endpoints in
the Phoenix OpenAPI spec (85 paths) and verified them live the same day:

- `GET /v1/trades/SOL/fills` — recent fills incl. transaction signatures.
- `getTransaction` (mainnet) — first signer = trader authority.
- `GET /v1/trader/state/{authority}` — open positions + live
  `margin.positions[SYMBOL].liquidationPrice` estimate. No key, no session.
- `GET /v1/market/SOL/mark-price` — live SOL mark.

The leaderboard is Ratio-computed (no Phoenix leaderboard endpoint
exists): fills → distinct traders → live positions → rank by distance to
liquidation, closest to rekt first. Live proof 2026-12-07 ~14:52 UTC:
`EfMwzsjP…` short, entry $83.66, liq $72.43, $202,642, 19.4% to liq;
`TEY5zgBj…` short, entry $81.06, liq $72.72, $199,193, 19.9% to liq.
Real whales carry a gold **LIVE** badge; leverage is derived from
entry/liquidation (labelled est. — Phoenix reports entry + liquidation,
not leverage).

**DEMO fallback only** if the real hunt finds zero qualifying positions or
errors: fixed demo wallets priced off a live mark (Phoenix mark → Pyth
push → Jupiter display-only), every card labelled **DEMO**, with the hunt
failure reason shown. Never present a mocked position as real.

Caveats, observed live: `liquidationPrice` is −1 (no computable boundary)
for many positions — skipped; hunt yield is low per fill (duplication +
dust market-makers), so the hunt scans the full 25-fill window; a 60s
server-side cache keeps UI polling cheap.

## Whale data — second venue: Jupiter Perps (2026-12-07 evening)

Phoenix alone is thin (1,500 fills scanned, 1 rankable position the night
of 2026-12-07). Esta asked for a second source. **Drift was the first
choice and is DEAD — do not present it as live.** Evidence, checked
2026-12-07: ~$285M exploit 2026-04-01, deposits/withdrawals suspended,
full operational pause (Drift's own X post 2026-04-01); as of 2026-09-15
"Drift has not reopened to the public since its April 1, 2026 exploit"
(evedex); DefiLlama 2026-12-07: Drift Trade TVL $540,213 (was $304.7M
2026-03-28); Drift data API unreachable, DLOB `l2` empty; on-chain,
decisive: Drift v2 program `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`
state PDA exists but the SOL perp market PDA (index 0) and markets 1, 2, 3
are ALL NULL — no perp markets exist on the program any more.

**Jupiter Perps replaces it** (`PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`,
on-chain only, no REST API). Verified live 2026-12-07: 897,110 Position
accounts on the program; SOL positions 586,834; open SOL positions
(sizeUsd > 0) 2,788; largest open SOL position $3,559,185.72. Position
account layout verified against the Solnet C# SDK source (discriminator
`VZMoMoKgZQb`; Side enum None=0, Long=1, Short=2 — a 20-position live
sample gave 15× side 1, 5× side 2). Custody → symbol mapping confirmed
on-chain by mint (SOL/ETH/BTC). Liquidation is DERIVED from
entry/collateral/size: long `P_liq = price − ((collateral − 0.06%×size −
size/500) × price) / size`, short the same bracket added; borrow fees are
excluded and the result is labelled an estimate (same treatment as
Phoenix's cross-margin estimate). Both venues merge into one board, same
ranking (distance to liquidation, SOL first), every row badged with its
venue and market. SOL rows from either venue open a Rekt Card and are
bettable; non-SOL rows are leaderboard only. The Jupiter scan is slow
(~44s/symbol on Helius mainnet, ~60s on public RPC), so it runs in the
background behind a 5-minute stale-while-revalidate cache and never blocks
`/api/whales` — the board reports `jupiterStatus: "scanning"` until the
first refresh lands, and the pages re-fetch once after 45s in that state.
Set `MAINNET_RPC_URL` to a keyed Helius mainnet endpoint at deploy; the
public RPC is too slow for the scan.

## Settlement price — on-chain Pyth push only

Source: PriceUpdateV2 account `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
(feed id `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`,
SOL/USD). Verified live 2026-12-07: fresh (seconds old), feed id matches.
Staleness gate: 60s. Do NOT confuse it with the old v1 price account
`J83w4HKfqxwcq3BEMMkPFSppX3gqekLyLJBexebFVkix`, stale since 2024-08-30.

Push cadence is irregular (measured 13–44s gaps; a read can be ~37s old),
so the Rekt Card polls every 15s and always shows the price age / tick
time. Hermes REST is 403 with Esta's trial key and 401 with no key — it is
not used and not presented as working; do NOT pay for a Pyth plan. There
is NO Jupiter fallback for settlement (Jupiter appears only as a labelled
display-only price for the demo board).

## Setup

```bash
npm install
cp .env.example .env.local   # fill in the payer key (devnet only)
npm run dev                  # http://localhost:3000
npm test && npm run build
```

### Env vars (placeholders in `.env.example`, never commit real keys)

| Var | Purpose |
| --- | --- |
| `HELIUS_RPC_URL` | Devnet RPC (defaults to `https://api.devnet.solana.com`). Helius upgraded 2026-12-07 to the **$49/mo Developer plan FREE for one month** (10M credits/mo, 50 RPS, vs free 1M / 10 RPS). It **falls back to the free tier after the month unless Esta pays** — the app is designed to still work at 10 RPS (15s polling, batched market reads, 60s whale cache). Key stays in the secure vault; the app takes the URL from env at deploy. |
| `MAINNET_RPC_URL` | Mainnet RPC for read-only Phoenix hunt tx lookups + the Jupiter Perps Position-account scan (lib/jupiter.ts). Same vault rule. Falls back to public mainnet-beta. The public RPC is slow for the Jupiter scan (~60s/symbol) — set a keyed Helius mainnet endpoint at deploy. |
| `PREDICT_PROGRAM_ID` | pm-AMM program id (default `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) |
| `PAYER_SECRET_KEY` | Devnet payer keypair (base58 or JSON array) that creates + resolves markets. **If unset, `POST /api/create-market` returns 503 and the UI shows the error — never a fake marketId.** |
| `PYTH_HERMES_API_KEY` | Kept only as an optional env-var path. **Hermes is NOT working** (403 with the trial key) — the keeper does not use it. |

## Architecture

```
app/page.tsx                  Hunter (client, live whale board)
app/hunt/page.tsx             Rekt Card (client, live distance ticks)
app/market/page.tsx           Betting Floor (client, demo mode, keeper polling)
app/api/whales/route.ts       Phoenix hunt first, DEMO fallback labelled
app/api/price/route.ts        live SOL/USD from Pyth push (503 if stale)
app/api/create-market/route.ts payer creates market via client.send.createMarket
app/api/trade/route.ts        demoMode: ephemeral keypair + faucet + SDK swap (real quote)
app/api/resolve/route.ts      KEEPER ONLY: push price → evaluate → resolveMarket
app/api/market/[marketId]/route.ts  live on-chain state via SDK + stored metadata
lib/phoenix.ts                real hunt: fills → traders → positions → rank
lib/pyth.ts                   PriceUpdateV2 decoder + 60s staleness gate
lib/keeper.ts                 pure liquidation evaluation (REKT/SURVIVE/refusals)
lib/liquidation.ts            liq estimate, distance math, address validation
lib/whales.ts                 real + demo board builders (ranked closest first)
lib/markets.ts                metadata store (in-memory + data/markets.json)
lib/solana.ts                 server payer/read clients, faucet helper
lib/pm-amm-helpers.ts         OFFICIAL pm-AMM kit file — quotes, market state
```

Key facts from the official kit: program id
`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (same devnet + mainnet);
devnet mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 dp);
faucet `POST https://pm-amm-devnet.vercel.app/api/faucet` → 1,000 mUSDC +
SOL drip, 1 claim/wallet/hour; markets ≥ 300s; `send.*` takes human USDC
except `swap`/`redeemPair` (raw 6-dp units); quotes must come from the
helpers — hand-rolled quotes against stale reserves fail with
`SlippageExceeded (6007)`; poll ≥ 15s, pause when hidden; resolution is
manual by the creator — Ratio's keeper is the oracle-adapter answer to that.

## Tests

`npm test` (vitest, 50 tests): `lib/ratio.test.ts` (39 tests) — liquidation distance
math (long/short, clamps, side-aware wording), keeper evaluation
(REKT/SURVIVE/before-deadline/no-price/stale-price/no-liq refusals),
payout recomputation, address validation, PriceUpdateV2 decoding (real
captured account bytes), market naming (≤64 bytes), deadline helpers,
demo-board sort order, Phoenix ranking on the proof agent's live fixtures.
`lib/icons.test.tsx` (5 tests) — the Ratio icon system contract (24×24,
stroke 1.75, currentColor, no emoji, decorative by default) and the skeleton
contract (each skeleton carries `role=status` and a pulse, no "loading…"
text). `lib/logo.test.ts` (6 tests) — the favicon set (package geometry, PNG sizes,
opaque Obsidian corners) and the retired interim R (component deleted, no
`PressureMark` references in app/components).

**Load states.** Every async surface gets a skeleton matching its final
layout (`components/ui/Skeleton.tsx` — whale rows, right rail, Rekt Card,
Betting Floor, top bar, Live Feed), never a bare spinner for content.
Loading, error and empty are distinct: error = what failed + a Retry button,
empty = what it means + the next action. Buttons show disabled + spinner +
text ("Hunting…", "Deploying to Solana…", "Retrying…").

## Proof — see `proof/PROOF.md` (proof agent) and `CLAIM_LEDGER.md`

Verified live 2026-12-07 (all times UTC unless noted):

- **Phoenix live hunt: PROVEN.** `/api/whales` returned 2 real whales
  14:52 UTC (EfMw 19.4%, TEY5 19.9%), independently matching the proof
  agent's hunt-only run minutes earlier. Demo fallback verified too
  (first widened-hunt call found 0 and returned labelled DEMO).
- **Pyth push: PROVEN fresh.** `/api/price` $60.62–$60.90, 2–32s old across
  reads; feed id matches SOL/USD. Cross-checked vs Phoenix mark $60.62–
  $60.89 and Dexscreener ~$60.36–60.40 — same price.
- **Faucet capped — the blocker.** `POST /api/faucet` 429 "The faucet hit
  its daily cap — try again in 4 h" (checked 14:43 UTC; v1's `Retry-After:
  14577` at 14:04 UTC pins reset ≈18:07 UTC ≈ **19:07 WAT**). No live
  devnet market / trade / resolve exists yet — **no tx signatures**.
  With a real payer key set, `create-market` honestly attempts the tx and
  fails: "This account may not be used to pay transaction fees" (fresh
  payer, 0 SOL). Without a payer it returns 503, never a fake marketId.
- **Error paths verified live:** create-market 503 (no payer) / 502
  (unfunded payer), trade 404 (unknown market) / 501 (non-demo),
  resolve 404 (unknown market). Inverted-liq guard removed deliberately
  (see Corrections — Phoenix cross-margin liq can sit either side).
- **UI verified by screenshots** (`docs/screenshots/`): Hunter with live
  whales, Rekt Card for the real EfMw short, market error state. The
  Betting Floor with live prices is unphotographed — no market exists yet
  (faucet cap). One UI bug found by screenshot review and fixed: the
  distance sentence said "above" for shorts; now side-aware + unit-tested.
- **Build hygiene:** `next build` while `next dev` runs corrupts `.next`
  (dev 404s on chunks, prod 500 `vendor-chunks/lucide-react.js` missing).
  Always stop servers before building. Final build was clean after
  `rm -rf .next`.

## Prior art

- **Pulse** (a friend's entry): a pm-AMM crypto price market on Solana
  devnet with a Pyth keeper. The first version overlapped it (SOL/USD price
  markets) and was put ON HOLD over that overlap. **Ratio pivots away from
  it:** the market is not a price bet but a whale-liquidation bet sourced
  from live Phoenix perp positions, with a Rekt Card and a
  distance-to-liquidation ranking. The pm-AMM + Pyth keeper mechanics are
  shared; the product (whose liquidation, live hunt, ranking) is different.
  Pulse remains disclosed as prior art.
- **Perp Guard / Funding Markets:** alternative pivot ideas from
  2026-12-07, NOT built. No code, no claims.
- **DESK / Long Tail:** untouched. No code shared, no cross-posting.

## Limitations

- Devnet only; play money (mUSDC). Nothing here touches mainnet.
- No live market/trade/resolve yet — faucet daily cap until ~19:07 WAT
  2026-12-07. The proof agent's cycle script (`proof/quickstart/`)
  runs the full create → trade → resolve → claim cycle once the cap lifts.
- Non-demo (wallet-signed) trading is WIRED (2026-12-07 ~17:00 UTC, Esta's
  pick 17:47 WAT: wallet adapter, Phantom + Solflare, burner stays the
  demo path). Server prepares the unsigned swap tx (`/api/trade/prepare`,
  same quote + ATA pre-ixs as the SDK's `send.swap`); the wallet signs
  via the adapter; `/api/trade/record` verifies the tx on-chain before
  any volume is counted; `/api/claim/prepare` builds the unsigned
  claimWinnings tx after the keeper resolves. `lib/wallet-tx.ts`
  re-checks feePayer + unsigned client-side before signing. NOT proven
  live yet — no wallet-signed trade has happened (no market exists;
  faucet cap until ~19:07 WAT). Judge Demo Mode (burner) is unchanged
  and still the working path until the cycle is proven.
- The metadata store is in-memory + a local JSON file; on Vercel the file is ephemeral.
- Keeper resolves only markets with a stored liquidation price; the
  resolve is the price-crossing proxy (see above), not proof of a real
  liquidation event.
- Whale hunt yield is low per fill window; the board usually shows 2–3
  whales, sometimes 0 (then the labelled DEMO fallback shows).
- Public devnet RPC is rate-limited (429); a Helius RPC URL in
  `HELIUS_RPC_URL` is recommended — Developer month (50 RPS) until
  ~2027-01-07, then free tier (10 RPS) unless Esta pays. The app's
  polling budget fits either tier.
- No manual resolve button by design.

## Claim ledger

See `CLAIM_LEDGER.md` — every claim with its status and evidence.
