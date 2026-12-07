# Ratio v2 — Claim Ledger

Hackathon-master Phase 13. Statuses: Implemented / Tested / Integrated /
Deployed / Demonstrated / Simulated / Planned / NOT working. Evidence
linked per claim. Times UTC 2026-12-07 unless noted. **First live pm-AMM
cycle complete 2026-12-07 19:15–19:26 WAT (18:15–18:26 UTC) — real tx
signatures exist now (proof/PROOF.md §8).** The app routes themselves
(create-market / trade / resolve via the UI) are still NOT proven live —
the cycle ran through the proof script, not the UI.

## App + UI

| Claim | Status | Evidence |
|---|---|---|
| Hunter page renders with wallet input + Top Whales | Tested | `docs/screenshots/01-hunter.png` (terminal shell, prod server 2026-12-07 ~15:25 UTC; DEMO board that run — hunt found 0 rankable, labelled) |
| Rekt Card shows position + live-ticking distance to liquidation | Tested | `docs/screenshots/02-rekt-card.png` (demo Ee6dQo short 25x, entry $61.21 / liq $63.41, snapshot 15:25:03 UTC identical to Hunter; mark ticked to $61.12, distance 3.6% → 3.7% live); `lib/ratio.test.ts` distance tests (39 total) |
| Betting Floor renders REKT/SURVIVE + resolve rule + Judge Demo Mode | Implemented | `app/market/page.tsx`; full floor with live prices NOT yet screenshotted — a market now exists (first live cycle, market `276309651525111`, proof/PROOF.md §8) but the floor has not been screenshotted against it. Error state shot: `docs/screenshots/03-market-no-market.png` |
| Wallet adapter wired — Phantom + Solflare, burner stays demo | Implemented + Tested, NOT proven live | Esta's pick 2026-12-07 17:47 WAT (no Privy). `components/WalletProvider.tsx` (devnet only), `components/WalletConnectButton.tsx` + `components/WalletConnectModal.tsx` (custom flat-Volcanic modal — the adapter's default modal is generic-styled, not used; no-wallet state is a designed empty state with Install Phantom/Solflare links), TopBar "Connect wallet" button (`docs/screenshots/01-hunter.png`, 17:05 UTC). Server prepares unsigned txs only: `/api/trade/prepare`, `/api/trade/record` (verifies the tx on-chain first), `/api/claim/prepare`; `lib/wallet-tx.ts` decodeUnsignedTx guard (feePayer + unsigned checks). `lib/wallet.test.tsx`: 9 tests (button disconnected/connected, modal no-wallet/install states, decodeUnsignedTx accept/refuse cases). 65/65 tests, build clean. No wallet-signed trade has happened yet — a market now exists (first live cycle, proof/PROOF.md §8), but no wallet has signed a trade through the UI yet. Burner path untouched (`/api/trade` demoMode). |
| Resolve rule stated exactly on market page | Implemented | `app/market/page.tsx` — "REKT if SOL hits the whale's liquidation price before the deadline, otherwise SURVIVE." + early-close second line |
| Leaderboard ranked by distance to liquidation, closest first | Tested + Integrated | `lib/whales.ts` sort + `lib/ratio.test.ts` sort test; live `/api/whales` 14:52 UTC: EfMw 19.4% then TEY5 19.9% |
| No manual resolve UI anywhere | Implemented | No resolve button in any page; `grep` clean by construction — resolve only via keeper polling of `/api/resolve` |
| No generic v1 UI (no dark slate / purple-cyan gradient) | Tested | Screenshots: Volcanic palette (#0D0D0D → #3A0A0A → #A10E0E → #FF4D1C → #FFB347, 180°), REKT red / SURVIVE gold, mono accents. Wired 2026-12-07 ~16:10 UTC; re-screenshotted after the recolour (see below) |
| Volcanic palette + favicon | Implemented + Tested | `app/globals.css` `--gradient-volcanic`, `tailwind.config.ts` tokens, `app/icon.svg` + `app/apple-icon.svg` (Pressure Mark on a volcanic tile), `layout.tsx` metadata + top gradient strip; SURVIVE is gold (palette has no green) |
| ChatGPT UI review P0/P1 fixes (2026-12-07) | Tested | State-aware footer (`components/DataStateFooter.tsx` + `footerCopy` unit tests); single-source position snapshot (`lib/position.ts`, round-trip tests); "1 wallet" pluralisation tested; terminal shell (sidebar + top bar + right rail + Live Feed, `app/layout.tsx`, `components/Sidebar.tsx`, `components/TopBar.tsx`, `components/LiveFeed.tsx`); Volcanic UI tokens; Rekt Card one cohesive report; distance bar pulses only <5%; 39/39 tests, build clean, re-screenshotted (see below) |
| Interim Pressure Mark (R cut by a narrowing gap) | Implemented + Tested | `components/PressureMark.tsx` (mask-based SVG, black/white + colour, verified at 16/32/64/128px in `/tmp/mark-test/mark.png`); `app/icon.svg` + `app/apple-icon.svg` use the same mark. Reference: ChatGPT logo `docs/ratio-logo-chatgpt.png`. NOT locked — Esta's Logo Design Director v1.1.0 skill (`~/workspace/custom-skills/logo-design-director/`) will do the final logo; Motion Design Director skill installed for the demo video |
| Stale Phoenix comment in `lib/whales.ts` | Fixed | Header comment + `markNote` said per-wallet positions were not retrievable — wrong since the live hunt (proof §1). Corrected 2026-12-07 ~16:10 UTC; live path (`lib/phoenix.ts`) was already correct and unaffected |

## Data — Phoenix

| Claim | Status | Evidence |
|---|---|---|
| Phoenix exposes per-wallet open perp positions, public, no key | Integrated | `proof/PROOF.md` §1a–1b (live 200s, 14:35 UTC); app `lib/phoenix.ts` calls the same endpoints |
| Phoenix returns a per-market estimated liquidation price per wallet | Integrated | `proof/PROOF.md` §1b–1c; live `/api/whales` 14:52 UTC returned liq $72.43 / $72.72 |
| Distance ranking computable from Phoenix data | Integrated | `proof/PROOF.md` §1c (hunt-only run, 3 ranked); app `lib/phoenix.ts rankPositions` + unit tests on those fixtures |
| App serves REAL live whales (not demo) | Integrated | Live `curl /api/whales` 14:52 UTC: `source: phoenix-live`, 2 whales, scanned 19 fills / 9 traders |
| Demo fallback labelled DEMO, never presented as real | Tested | Live call 14:47 UTC returned `source: demo` + huntNote when the hunt found 0; UI shows DEMO badge + reason |
| Phoenix leaderboard endpoint exists | Planned — NOT available | 85-path OpenAPI spec has no leaderboard/top-trader route (proof §1c). Board is Ratio-computed from fills |

## Data — second venue: Jupiter Perps (Drift is DEAD)

| Claim | Status | Evidence |
|---|---|---|
| Drift perps are a live second whale source | NOT live — DEAD | ~$285M exploit 2026-04-01, full operational pause (Drift's own X post); no public reopening as of 2026-09-15 (evedex); DefiLlama 2026-12-07 Drift Trade TVL $540,213 (was $304.7M 2026-03-28); data API unreachable, DLOB `l2` empty; on-chain decisive: Drift v2 program `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH` perp market PDAs 0–3 all NULL. No Drift rows anywhere — never presented as live |
| Jupiter Perps positions are live on chain | Integrated | Live 2026-12-07: 897,110 Position accounts on `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`; SOL positions 586,834; open SOL positions 2,788; largest open SOL position $3,559,185.72 |
| Jupiter Position account layout (decode) | Integrated + Tested | Layout verified against Solnet C# SDK source (`Position.cs`, discriminator `VZMoMoKgZQb`); Side enum None=0/Long=1/Short=2 (`types/Enums.cs`); 20-position live sample 15× side 1, 5× side 2; custody→symbol confirmed on-chain by mint; unit tests decode a synthetic 216-byte account (incl. side 0 rejection) |
| Jupiter liquidation price derivable | Integrated + Tested | Formula from Jupiter docs + Olive (same lineage): `P_liq = price ∓ ((collateral − 0.06%×size − size/500) × price) / size`; borrow fees excluded, labelled estimate; unit-tested on the real Hkyu31… position (entry $60.68 → liq ≈ $59.10) |
| Jupiter second venue merged into the board (commit `3d1a56c`) | Integrated + Tested | Drift dead (see row above), Jupiter live; merge commit `3d1a56c`. Live board after merge: **11 whales**, closest SOL **0.9%** to liquidation. Same ranking, venue badges, per-venue numbers in the header (`app/api/whales/route.ts`, `lib/whales.ts buildRealBoard`, `source: multi-venue-live`) |
| Jupiter scan never blocks the board | Integrated | `lib/jupiter.ts` stale-while-revalidate (5 min cache); first load returns `jupiterStatus: "scanning"` with Phoenix data; pages re-fetch once after 45s; scan is sequential per symbol to bound memory (~120MB transient per symbol) |

## Settlement — Pyth

| Claim | Status | Evidence |
|---|---|---|
| Pyth push SOL/USD readable on devnet, fresh, no key | Integrated | Live `/api/price`: $60.62–$60.90, 2–32s old; feed id matches; decoder unit-tested on captured bytes |
| Push cadence measured; UI shows price age | Tested | `proof/PROOF.md` §2c (13–44s gaps); Rekt Card shows "tick HH:MM:SS" + ticker shows "Ns ago" |
| Keeper refuses stale (>60s) / missing price | Tested | `lib/keeper.ts` + unit tests (stale 61s refusal, no-price refusal) |
| Hermes as settlement source | NOT working | v1: 401 no key, 403 with trial key. Not re-tested; keeper does not call it |
| Jupiter as settlement | NOT used | By design — display-only fallback for the demo board, labelled; keeper never reads it |

## pm-AMM on-chain (FIRST LIVE CYCLE PROVEN 2026-12-07 19:15–19:26 WAT — proof/PROOF.md §8; app routes still unproven)

| Claim | Status | Evidence |
|---|---|---|
| First live whale cycle (create → 2 swaps → resolve → claim) via proof script | **Integrated — PROVEN LIVE** | `proof/quickstart/cycle-whale.cjs` full run 18:15–18:26 UTC. Market `276309651525111` "Will J7cQ…NbrH get REKT by 19:25?", PDA `G11Qp434pWbzmGorQuHJn9jUMTi86T24DHQ9hGR9DWiV`, 600 s, whale `J7cQBzPGC68ePJj2NCS6uQdg5t9yLmQp4zvNmsCZNbrH` (SOL short, entry $60.56, liq $143.95, −$21,230.26, 137.58% away, healthy/safe — mechanics proven, NOT a close call). Create `3RExrNCV…`, REKT swap `3xb4zv1Y…`, SURVIVE swap `2XJALwC…`, resolve `2Mfewm7…` (NO/SURVIVE wins, Pyth $60.982798 vs liq $143.95), claim `o1wTtQr…` (~10.19 mUSDC back). All 6 sigs re-verified finalized, err null (devnet). Snapshot: `proof/quickstart/whale-market-276309651525111.json`. Reality check: Phoenix liquidation-history empty — whale NOT liquidated, consistent with SURVIVE |
| Market create on pm-AMM devnet via SDK (app route) | Implemented, NOT proven live | `app/api/create-market/route.ts`; live attempt 14:43 UTC with real payer → 502 "This account may not be used to pay transaction fees" (0 SOL, faucet capped). Without payer → 503, never fake. The live market above was created by the proof script, not this route |
| 1-click burner trades return real tx signatures (app route) | Implemented, NOT proven live | `app/api/trade/route.ts` (real quote via helpers); the live swaps above ran through the proof script, not this route; error paths verified (404 unknown market, 501 non-demo) |
| Simulate Traction places two real opposing trades (app) | Implemented, NOT proven live | `app/market/page.tsx` + `/api/trade`; the cycle's two opposing swaps (5 mUSDC REKT + 5 mUSDC SURVIVE, one wallet) prove the mechanics, not the app's Simulate Traction button |
| Keeper auto-resolves on the push price (app route) | Implemented, NOT proven live | `app/api/resolve/route.ts` + `lib/keeper.ts`; unit-tested; the live resolve above ran through the proof script, not this route |
| Payout recomputed from the actual trade | Tested (pure) + Implemented | `claimIfWins` unit tests; `/api/trade` returns `sharesBought` + `claimIfSideWinsUsdc` from the quote |
| Faucet daily cap | Tested (failure recorded, then **lifted 19:07:39 WAT**) | `POST /api/faucet` 429 "try again in 4 h" 14:36 UTC; lifted 18:07:39 UTC. 4 claims succeeded after lift: test burner `2JYNHR1…` (1,000 mUSDC + 0.2 SOL), cycle wallet `8iC3vpzV…` (1,000 mUSDC + 0.2 SOL), app payer `4Dci3gVK…` (1,000 mUSDC + 0.2 SOL), backup wallet (see row below). All sigs re-verified finalized, err null |
| Backup wallet claimed (second faucet claim, fresh wallet) | Integrated | Backup wallet `2FZtbUZpE6Pr56dsrrV4eBAS4YFKezdiCwQWWT29KYzN`, 1,000 mUSDC / 0.2 SOL, keypair saved at `proof/quickstart/backup-wallet.json` (devnet only). Faucet limit is 1/hour per wallet, so each fresh wallet claims its own |
| 300 s market duration | NOT working (floor) | 300 s hit program error 6012 `InvalidDuration` — the floor fails once build latency eats seconds; 600 s is the working minimum (used in the live cycle) |
| 4 orphan markets from run 4 (Anchor 30 s client timeout) | **NOT recovered — 200 mUSDC parked** | PDAs `7VtNaRiVKLNQxgKdWpXKujKTFotHXRjHQemNvP6DL82x`, `22f5PrYKBhmsbWhQjPCmaZaZEkfAfvMwuPpNu7e5LbLZ`, `6UTAQ6ZV6HNcVfVESzcSZaudBEVSpXQjp4kcFKNzJSYL`, `4jwohHZS7f388tjdQdjCa7mCyQyRXjtyQNaS3WDdJW48` — all verified to exist on devnet, owned by the pm-AMM program, 1,470,325 lamports each. 50 mUSDC seed each, un-traded, expiring; recoverable by the creator via `withdrawLiquidity` / `claimLpResiduals` after expiry — NOT yet recovered |
| Devnet SOL source | Tested | `requestAirdrop` closed (410 Gone) — the pm-AMM faucet's SOL drip is the only SOL source for this flow |
| Market / trade / resolve / claim tx signatures | **EXIST — see first row** | Create, 2 swaps, resolve, claim sigs listed in proof/PROOF.md §8c, all re-verified finalized |

## Helius

| Claim | Status | Evidence |
|---|---|---|
| Helius Developer plan, $49/mo free for one month (10M credits, 50 RPS) | Integrated (plan) | Esta upgraded 2026-12-07 15:43 WAT; proof/PROOF.md §7. Key in vault, never handled here |
| App uses Helius RPC via env (no key in code/repo) | Implemented | `HELIUS_RPC_URL` / `MAINNET_RPC_URL` in `lib/constants.ts` + `lib/phoenix.ts`; `.env.example` documents the one-month window + free-tier fallback |
| Live Helius RPC call made by this build | Planned | No call made with the key in this session (key stays in vault). Public RPCs used for all live checks above. First live Helius use: post-cap cycle run |
| App works after the month ends (free tier 10 RPS) | Implemented (by design) | Polling budget: 15s price polls (~5.7k reads/day), 60s whale cache, batched market reads — fits 1M credits/mo. Not load-tested |

## Infra / submission

| Claim | Status | Evidence |
|---|---|---|
| `npm test` passes | Tested | 39/39, re-run 2026-12-07 15:32 UTC after the UI-polish changes (ChatGPT layout adopted, no whale tail) |
| `npm run build` passes | Tested | Clean build 2026-12-07 ~15:33 UTC after the UI-polish changes (7/7 pages); prod server on localhost:3101 used for screenshots, stopped at handoff |
| ChatGPT layout adopted, colours toned down | Implemented + screenshot-verified | Hunter hero (56/68px type, gradient "the Whale.", Pressure Mark emblem, ember glow), session SOL change in top bar, session sparkline in right rail, sidebar "Track. Predict. Profit." card — docs/screenshots/01-hunter.png, 02-rekt-card.png, 03-market-no-market.png, viewed |
| Whale-tail graphic / silhouette / image anywhere in the UI | NONE — removed per Esta 2026-12-07 16:31 | `components/WhaleTail.tsx` deleted; grep clean except "NO whale-tail" notes. Hero drama is type + Pressure Mark + ember glow only |
| Session SOL change in top bar | Implemented, real data only | `components/TopBar.tsx` — first Pyth tick this session vs current, labelled "session". No 24h change source exists, so none is shown |
| Right-rail sparkline | Implemented, real data only | `components/Sparkline.tsx` — session Pyth ticks only; shows "collecting ticks" until 2 ticks exist. No invented history |
| Sidebar / footer spacing | Implemented + screenshot-verified | Sidebar 220px → 168px tight rail, larger Pressure Mark, compact promo card, no dead space; footer one slim line with shortened state-aware copy |
| Deployed (live URL) | Blocked — Vercel not connected | No deployment. Vercel connector status 2026-12-07 ~16:10 UTC: `not_connected`, needs Esta to connect her Vercel account (OAuth) before any deploy. Dev server (localhost:3100, broken chunks after build) + prod server (localhost:3101, healthy) used for verification only; both stopped at handoff |
| Demo video / submission | Planned — ON HOLD | `SUBMISSION.md` marked ON HOLD. Do not submit |
| Pulse overlap | Disclosed | README Prior art — v2 pivots to whale-liquidation betting; Pulse remains disclosed |
| Perp Guard / Funding Markets | NOT built | Noted in README only |

## Flat UI rebuild (Esta 2026-12-07 16:43 — "no explicit gradients, research bloody UIs")

| Claim | Status | Evidence |
|---|---|---|
| No explicit gradients anywhere in the UI | Implemented + grep-verified | `grep linear-gradient\|bg-clip-text\|radial-gradient app components` returns nothing. CTA is flat Eruption #F05228, hero "the Whale." is flat Eruption, distance bar is flat Lava #C93620, top strip is a flat 2px Eruption bar, favicons are the package's flat Obsidian tiles (`.volcanic-cta` class removed 2026-12-07 — last raw button became the Button component) |
| Proper components per frontend-ui-engineering skill | Implemented | `components/ui/Card.tsx` (Card>CardHeader/CardTitle/CardContent/CardFooter composition), `Button.tsx` (discriminated variant/size union, hover/focus/disabled/loading states), `Badge.tsx` (pill, text+dot, colour never sole indicator), `Tabs.tsx` (shadcn muted list, active tab on panel2 + shadow), `Stat.tsx` (label/value/hint). Colocated in components/ui/, data fetching stays in pages |
| Design tokens | Implemented | tailwind.config.ts: radius scale from --radius 12px (sm 8 / md 10 / lg 12 / xl 16 / pill 9999), shadow-card + shadow-glow only; colours are the existing flat semantic tokens (Obsidian/Basalt/Magma/Lava/Eruption/Molten Gold/Ash/Smoke) |
| Research sources (named) | Researched, recorded | Hyperliquid terminal (hyperacademy.io, perpdexguide.com) — 4 regions, order ticket right rail, position row columns incl. highlighted liquidation price; dYdX (help.dydx.trade) — market header leads with the survival price, positions panel with tabs; Drift (madeonsol.com, theccpress.com) — chart + order book + order panel + positions, flat dark surfaces (note: Drift is paused post-April-2026 exploit, NOT a live venue); Jupiter Perps (docs.jup.ag, perpdexguide.com) — entry/liquidation/fees shown BEFORE confirm, Positions tab with collateral edit; Phoenix (docs.phoenix.trade via sendaifun skill, solflare.com/perps) — public market data no key, trader state read-only by address, liquidation price shown before signing; Dexscreener (dxttools.trade) — chart left, numbers column right, read the six numbers first, dense rows; shadcn/ui — semantic tokens, --radius root, Card 1px border + shadow-sm + rounded-xl, Button 36px/hover 90%/focus 3px ring/disabled 50% |
| Skill sections applied | Applied | frontend-ui-engineering: Component Architecture (composition, colocated files), Design System Adherence incl. reference-led quality + AI-aesthetic table (gradients/rounded-everything/shadow-heavy avoided where the product reference does not require them — the reference IS the supplied ChatGPT take, used as evidence per the skill), Spacing (4px grid), Typography (h1/h2 hierarchy, mono for data), Color (semantic tokens), Accessibility (real buttons, aria-selected tabs, focus-visible rings, role=alert/status, meaningful empty/error states), Responsive (mobile-first, 1120px max content), Loading (skeletons for board, not spinners for content), Verification checklist run (see below). api-and-interface-design: contract-first component props (discriminated unions), consistent error shape in API routes (unchanged), validate-at-boundaries for Phoenix/Pyth responses (unchanged). react-best-practices (Vercel AGENTS.md): rerender-derive-state-during-render (topDist/dist derived in render), rerender-no-inline-components (none defined inside components), bundle-barrel-imports (Next.js handles lucide imports; no new deps added), async-parallel (price + whales fetches are independent and parallel) |
| Skill sections NOT applied | Not applied, stated plainly | frontend-ui-engineering Storybook stories (no Storybook in the project); axe-core run (not installed — no new toolchains added per the skill); responsive checks at 320/768/1024/1440px (only 1280px screenshots taken — mobile layout is the stacked single column, unverified by screenshot); react-best-practices SWR dedup (no SWR dependency added — existing 15s polling with document.hidden guard retained) |
| Rekt Card footer vs card state | Fixed | DataStateFooter now reads the /hunt URL live flag on Rekt Card pages, so a DEMO card no longer sits above a LIVE · PHOENIX footer |
| `npm test` passes | Tested | 39/39, re-run 2026-12-07 ~15:48 UTC after the flat rebuild |
| `npm run build` passes | Tested | Clean build 2026-12-07 ~15:48 UTC (7/7 pages); tsc clean |

## Load states + icons + final logo (Esta 2026-12-07 17:09 "use proper load states, favicons and icons"; logo package landed 17:18)

| Claim | Status | Evidence |
|---|---|---|
| Final logo (ChatGPT package) | Implemented + Tested | Pressure Mark, refinement B / Tighter Offset — two opposing chevron masses, narrowing gap, Molten Ember centre bar, lowercase `ratio`. Source: `logo/chatgpt-package/ratio_identity_package/` (zip `~/workspace/user/files/Ratio_Logo_Production_Package_0_27h6.zip`). Colours: Obsidian #191919, Molten Ember #F06432, Magma Gold #F2A34A, Ash #EEEAE3. HONEST PROVENANCE: clean vector starter assets reconstructed from the approved direction, NOT recovered original Bézier files (package README) — do not claim otherwise. Clear space ≥ central orange bar width; never stretch/skew/rotate/add effects |
| Favicon set | Implemented + Tested | `app/icon.svg` = package app icon (rounded Obsidian tile, reversed symbol); `app/apple-icon.png` = 180×180 touch icon (Next.js serves `apple-icon` only as jpg/jpeg/png — an `apple-icon.svg` 404s, caught 2026-12-07 when the route was checked; the reversed-symbol SVG is still the source for the tile); `public/favicon-16x16.png` + `public/favicon-32x32.png` + `public/apple-touch-icon.png` 180×180 (Obsidian-tile PNGs). PACKAGE DEFECT: the package's `ratio-symbol-*.png` and `ratio-app-icon-512.png` contain only the Ember bar — chevrons transparent/missing (pixel-sampled 2026-12-07); the SVG masters are correct, so the PNG favicons were rendered from the package's own SVG path data (PIL, 4× supersampled). `lib/logo.test.ts` now samples a chevron pixel in each PNG so a bar-only file fails. `layout.tsx` metadata lists the full set (SVG first, PNG fallbacks). No web manifest in the project — none created |
| Header/sidebar logo | Implemented | Dark-background horizontal lockup `public/ratio-logo-dark.svg` (package file with its background tile stripped so it sits directly on the app's Obsidian #101010; the light lockup's Obsidian marks would be invisible on dark). Hero + Rekt Card headers use the symbol alone (`public/ratio-symbol-dark.svg`). Verified in screenshots below |
| Skeleton load states (not spinners) | Implemented + Tested | `components/ui/Skeleton.tsx`: `WhaleRowSkeleton` (matches whale card: header, 3-stat grid, bar, footer), `RailSkeleton` (tabs, price, sparkline, distance, deadline, CTA), `RektCardSkeleton` (current card layout — NOTE: if Esta picks Rekt Card proposal A or B, its skeleton follows that layout), `MarketSkeleton` (question, rule, REKT/SURVIVE, demo card, keeper), `TopBarSkeleton`, `LiveFeedSkeleton`. Skeletons captured in `docs/screenshots/04-skeletons-hunter.png`, `05-skeletons-rekt.png`, `06-skeletons-market.png` (API responses delayed 4s to hold the loading state). `lib/icons.test.tsx` asserts each skeleton carries role=status and pulse |
| Loading / error / empty are distinct | Implemented | Loading = skeleton; error = what failed + Retry (whale board "Retry the hunt", market "Retry" re-reads from chain, top bar "Retry"); empty = what it means + next action (no-market state: "Markets are created from a Rekt Card — hunt a whale first" + "Hunt a whale" button; no-live-price board: manual hunt still works). "Market not found" stays honest (shows the chain error, e.g. "Unknown marketId") |
| Buttons have real loading states | Implemented | `components/ui/Button.tsx` loading = disabled + spinner + text saying what is happening. Hunt button: "Hunting…"; Rekt Card CTA: "Deploying to Solana…"; market Retry: "Retrying…"; 1-Click Bet / Simulate Traction already had these. Dead `.volcanic-cta` class removed from `globals.css` (last raw button became the Button component) |
| Ratio icon system (not generic Lucide) | Implemented + Tested | `components/icons.tsx`: IconHunt (crosshair cut by the breach slash), IconLiquidation (price line crashing through the floor), IconSurvive (price dips, holds, lifts), IconDistance (measured gap), IconKeeper (radar sweep), IconBurner (wallet + timer badge), IconTraction (opposing trades). One system: 24×24, stroke 1.75, round caps/joins, currentColor; Ash neutral, Molten Gold live, Lava danger; no emoji. Lucide kept only where genuinely right (arrows, Check, spinner, TrendingUp/Down for long/short direction, Activity for the live price pulse, ListOrdered, Wrench). `lib/icons.test.tsx` renders each icon and asserts the contract (5 new tests) |
| `npm test` passes | Tested | 50/50 (39 + 5 icon/skeleton + 6 logo), re-run 2026-12-07 ~16:25 UTC |
| `npm run build` passes | Tested | Clean build 2026-12-07 ~16:30 UTC (8/8 pages incl. `/apple-icon.png` + `/icon.svg` routes; tsc clean) |
