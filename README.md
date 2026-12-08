# Ratio — Bet on whether a whale gets rekt

Bet on whether a specific whale wallet gets its leveraged perp position
liquidated, on a real pm-AMM market that auto-resolves on price.

Built for the **Solana Perps & Prediction Markets hackathon** — main track
+ the **PREDICT Spark Best use of pm-AMM bounty**. The pm-AMM is the core
of the product: every market, trade, and settlement goes through it.

Live at [ratio.iyforge.xyz](https://ratio.iyforge.xyz).

## Screenshots

![Hunter — live whale board, ranked closest to rekt first](docs/screenshots/01-hunter.png)

![Rekt Card — one position report with a live distance-to-liquidation bar](docs/screenshots/02-rekt-card.png)

![Liquidation Map — where the whales get rekt](docs/screenshots/24-liq-map-live-1280.png)

## How it works

1. **Hunter** — a live board of the largest leveraged perp positions on
   Phoenix and Jupiter Perps, ranked by distance to liquidation, closest
   to rekt first. Every position is real on-chain data.
2. **Rekt Card** — pick a whale and see its position: entry, liquidation
   price, leverage, and a live distance-to-liquidation bar that updates
   on every price tick.
3. **Market** — open a market: "Will this wallet get liquidated by
   [deadline]?" The market is seeded 50/50 on the pm-AMM. Bet **REKT**
   or **SURVIVE** with play money (mUSDC, Solana devnet).
4. **Auto-resolve** — after the deadline, a keeper checks the price path
   over the whole market window. If the price touched the liquidation
   price, REKT wins; otherwise SURVIVE wins. Winners claim 1 mUSDC per
   winning share. There is no manual resolve button.

## Settlement, honestly

A market settles on its symbol's price crossing the liquidation price
snapshot taken at market creation. That is a price proxy, not the
liquidation event itself — a whale can close, add collateral, or reverse
before the deadline. A resolved market does not prove a real liquidation
happened.

## Data sources

- **Phoenix** — live perp positions via its public API (fills, trader
  state, mark price). No key required.
- **Jupiter Perps** — live perp positions read on-chain from the program
  (`PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`). Liquidation prices
  are derived from entry, collateral, and size, borrow fees excluded,
  and labelled as estimates.
- **Pyth** — settlement prices from on-chain Pyth push accounts, plus
  Pyth Pro History candles for the full market window. SOL, BTC, and ETH
  markets each settle on their own feed.
- **pm-AMM** — the market maker for every trade (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`,
  Solana devnet). Markets are seeded 50 mUSDC at 50/50.

## Pages and tools

| Page | What it does |
| --- | --- |
| `/` Hunter | Live whale board, ranked closest to rekt first, plus a wallet hunt input |
| `/hunt` Rekt Card | One position report: entry, liquidation, leverage, live distance bar, deadline picker |
| `/market` Betting Floor | Open markets, REKT/SURVIVE trading, wallet-signed bets, claims, keeper status |
| `/tools/liq-map` | Where the whales get rekt — liquidation levels across the board |
| `/tools/resolutions` | Every resolved market, with its evidence |
| `/tools/amm` | Market maker view — prices, liquidity, slippage simulator |
| `/tools/blinks` | Bet from X via Solana Actions (beta) |

## Setup

```bash
npm install
cp .env.example .env.local   # fill in the keys (devnet only)
npm run dev                  # http://localhost:3000
npm test && npm run build
```

### Env vars

| Var | Purpose |
| --- | --- |
| `HELIUS_RPC_URL` | Devnet RPC (defaults to public devnet). A keyed endpoint is recommended for the Jupiter scan. |
| `MAINNET_RPC_URL` | Mainnet RPC for read-only hunt lookups and the Jupiter Perps scan. Falls back to public mainnet. |
| `PREDICT_PROGRAM_ID` | pm-AMM program id (default `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) |
| `PAYER_SECRET_KEY` | Devnet payer keypair (base58 or JSON array) that creates and resolves markets. If unset, `POST /api/create-market` returns 503 — never a fake market. |
| `FAUCET_SECRET_KEY` | Devnet faucet wallet keypair that funds demo burners and connected-wallet faucet claims (10 mUSDC + 0.01 SOL) with mUSDC. If unset, burner trades and faucet claims return 503. |
| `PYTH_PRO_API_KEY` | Pyth Pro API key (server-side only) for window candles used by the keeper. |

Never commit real keys. `.env.local` is gitignored.

## Architecture

```
app/page.tsx                  Hunter (client, live whale board)
app/hunt/page.tsx             Rekt Card (client, live distance ticks)
app/market/page.tsx           Betting Floor (client, wallet bets, keeper polling)
app/api/whales/route.ts       Phoenix hunt + Jupiter scan, ranked by distance
app/api/price/route.ts        live price from Pyth push (503 if stale)
app/api/create-market/route.ts payer creates market via the pm-AMM SDK
app/api/trade/route.ts        wallet-signed trades + demo burner trades
app/api/resolve/route.ts      keeper: window price path → resolve
app/api/market/[id]/route.ts  live on-chain market state + stored metadata
lib/phoenix.ts                fills → traders → positions → rank
lib/jupiter.ts                on-chain Perps position scan
lib/pyth.ts                   PriceUpdateV2 decoder + staleness gate
lib/pyth-history.ts           Pyth Pro History window candles
lib/keeper.ts                 pure liquidation evaluation (REKT/SURVIVE/refusals)
lib/markets.ts                metadata store (Upstash Redis, memory/file fallback)
lib/solana.ts                 payer/faucet clients, burner funding
lib/pm-amm-helpers.ts         official pm-AMM kit — quotes, market state
```

Key facts: devnet mUSDC mint
`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 dp); markets last
at least 300 seconds; quotes always come from the pm-AMM helpers —
hand-rolled quotes against stale reserves fail; the keeper polls every
15 seconds and pauses when the tab is hidden.

## Tests

`npm test` (vitest) covers liquidation math, keeper evaluation
(REKT/SURVIVE/before-deadline/no-price/stale-price/no-liq refusals),
payout recomputation, address validation, PriceUpdateV2 decoding,
market naming, deadline helpers, board ranking, and burner funding.

## Proof

See `proof/PROOF.md` for the verified live cycle: market creation,
REKT and SURVIVE trades, keeper resolution on the Pyth window, and
claim — with transaction signatures.

## Limitations

- Devnet only; play money (mUSDC). Nothing here touches mainnet.
- Settlement is a price proxy (see above), not proof of a real
  liquidation event.
- The whale board is a snapshot — positions can close between the board
  render and market creation, and creation re-verifies the position live.
- Devnet RPC is a keyed Helius URL (required for the Jupiter scan; the public endpoint rate-limits `getProgramAccounts`).
- No manual resolve button by design.
