import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Crosshair, Trophy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { IconBurner, IconKeeper, IconLiquidation, IconSurvive } from "@/components/icons";

export const metadata: Metadata = {
  title: "How it works — Ratio",
  description:
    "Ratio is a whale-liquidation betting market on Solana. Hunt a whale, open a market, bet REKT or SURVIVE — auto-resolved by Pyth. Devnet mUSDC stakes, mainnet data.",
};

/**
 * How it works — the landing page and the docs (Esta 2026-12-08: the app
 * opened straight into the Hunter with no landing page and nothing
 * explaining what Ratio is). This page is the explanation: what the
 * product is, the four steps, the resolve rule, and the honest limits.
 * The Hunter (/) stays the app entry — this page links into it.
 *
 * Facts only, from RATIO-DESCRIPTION.md and README.md: no invented
 * numbers, prices, or positions anywhere on this page.
 */

const STEPS = [
  {
    n: "01",
    title: "Hunt",
    body: "Find a whale from live leveraged perp positions on Phoenix and Jupiter Perps — real positions on Solana mainnet, ranked closest to liquidation first. Search any wallet, or pick from the Top Whales board.",
    link: { href: "/", label: "Open the Hunter" },
    link2: { href: "/top-whales", label: "Top Whales" },
  },
  {
    n: "02",
    title: "Create a market",
    body: "Open a market on that whale: “Will [wallet] get REKT by [time]?” The market runs on the pm-AMM on Solana devnet, staked in mUSDC play money from the faucet.",
    link: { href: "/market", label: "Betting Floor" },
  },
  {
    n: "03",
    title: "Bet",
    body: "One click with a burner wallet — REKT (YES, the whale gets liquidated) or SURVIVE (NO, it survives to the deadline). 5 mUSDC a trade. Or connect Phantom / Solflare and sign the bet yourself.",
    link: { href: "/market", label: "Betting Floor" },
  },
  {
    n: "04",
    title: "Resolve",
    body: "A keeper watches the Pyth price for the market's symbol and resolves the market automatically — no manual resolve, no human in the loop. REKT wins if the price hits the whale's liquidation price before the deadline, otherwise SURVIVE wins.",
    link: { href: "/stats", label: "See Stats" },
  },
];

const REALITY = [
  { label: "Whale data", value: "Phoenix + Jupiter Perps", note: "Real leveraged positions, Solana mainnet" },
  { label: "Settlement price", value: "Pyth push, per symbol", note: "SOL, BTC, or ETH on-chain price feed, fresh within seconds" },
  { label: "The market", value: "pm-AMM on devnet", note: "Staked in mUSDC — play money, no real cash" },
  { label: "Resolution", value: "Pyth keeper, automatic", note: "Resolves on price, never on opinion" },
];

export default function HowItWorksPage() {
  return (
    <main>
      {/* Hero — same Pressure Terminal language as the Hunter: the Pressure
          Mark, a flat Eruption headline, no whale imagery anywhere. */}
      <header className="relative overflow-hidden pt-6">
        <img src="/ratio-symbol-dark.svg" alt="Ratio — Pressure Mark" className="relative mb-3 h-14 w-14" />
        <h1 className="relative font-display text-[44px] font-extrabold leading-[1.02] tracking-tight sm:text-[56px] sm:leading-[0.95]">
          <span className="text-bone">How it works.</span>
        </h1>
        <p className="relative mt-3 max-w-[560px] text-[14px] leading-relaxed text-ash">
          Ratio is a whale-liquidation betting market. Pick a whale&apos;s leveraged perp
          position and bet REKT or SURVIVE on whether it gets liquidated before the
          deadline — on a real market that auto-resolves on price.
        </p>
        <div className="relative mt-5 flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-eruption px-6 font-display text-[15px] font-extrabold uppercase tracking-wider text-white shadow-glow transition-all hover:bg-[#F4603B] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 active:translate-y-px"
          >
            Hunt a whale
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link
            href="/top-whales"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-line bg-ink px-6 font-display text-[15px] font-extrabold uppercase tracking-wider text-bone transition-all hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 active:translate-y-px"
          >
            Top Whales
          </Link>
        </div>
      </header>

      {/* The four steps. */}
      <section aria-label="How it works" className="mt-8">
        <h2 className="font-display text-[20px] font-extrabold tracking-tight text-bone">Four steps, no opinion</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {STEPS.map((step) => (
            <Card key={step.n} aria-label={`Step ${step.n}: ${step.title}`}>
              <CardHeader>
                <CardTitle>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[13px] font-bold text-eruption">{step.n}</span>
                    {step.title}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-[14px] leading-relaxed text-ash">{step.body}</p>
                <p className="mt-3 flex flex-wrap gap-3 font-mono text-[12px]">
                  <Link href={step.link.href} className="inline-flex items-center gap-1 font-bold text-molten hover:text-bone">
                    {step.link.label}
                    <ArrowRight className="h-3 w-3" aria-hidden />
                  </Link>
                  {step.link2 && (
                    <Link href={step.link2.href} className="inline-flex items-center gap-1 font-bold text-molten hover:text-bone">
                      {step.link2.label}
                      <ArrowRight className="h-3 w-3" aria-hidden />
                    </Link>
                  )}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* REKT vs SURVIVE — the two sides of every market. */}
      <section aria-label="REKT vs SURVIVE" className="mt-8">
        <h2 className="font-display text-[20px] font-extrabold tracking-tight text-bone">Two sides, one price rule</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Card aria-label="REKT — yes, the whale gets liquidated">
            <CardHeader>
              <CardTitle>
                <span className="flex items-center gap-2">
                  <IconLiquidation className="h-5 w-5 text-lava" aria-hidden />
                  <span className="text-lava">REKT</span>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-[24px] font-bold leading-none text-bone">YES</p>
              <p className="mt-2 text-[14px] leading-relaxed text-ash">
                The whale gets liquidated before the deadline — the price hits its liquidation price.
              </p>
            </CardContent>
          </Card>
          <Card aria-label="SURVIVE — no, the whale survives to the deadline">
            <CardHeader>
              <CardTitle>
                <span className="flex items-center gap-2">
                  <IconSurvive className="h-5 w-5 text-molten" aria-hidden />
                  <span className="text-molten">SURVIVE</span>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-[24px] font-bold leading-none text-bone">NO</p>
              <p className="mt-2 text-[14px] leading-relaxed text-ash">
                The whale survives to the deadline — the price never touches its liquidation price.
              </p>
            </CardContent>
          </Card>
        </div>
        <Card className="mt-4" aria-label="The resolve rule">
          <CardContent>
            <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-dim">The resolve rule</p>
            <p className="mt-2 text-[15px] font-bold leading-snug text-bone">
              REKT if the price hits the whale&apos;s liquidation price before the deadline, otherwise SURVIVE.
            </p>
            <p className="mt-1 text-[14px] leading-relaxed text-ash">
              Whale closing early changes nothing — the price rule decides. If the price hit the
              liquidation price before the deadline, REKT — even if the whale closed early.
              If it never hit, SURVIVE. SOL, BTC, and ETH markets each settle on their own Pyth feed.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* What's real — the honest split between mainnet data and devnet money. */}
      <section aria-label="What's real" className="mt-8">
        <h2 className="font-display text-[20px] font-extrabold tracking-tight text-bone">What&apos;s real, what&apos;s play money</h2>
        <Card className="mt-4" aria-label="What is real and what is play money">
          <CardContent>
            <dl className="divide-y divide-line">
              {REALITY.map((row) => (
                <div key={row.label} className="flex flex-col gap-0.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:gap-4">
                  <dt className="w-36 shrink-0 font-mono text-[11px] font-bold uppercase tracking-widest text-dim">{row.label}</dt>
                  <dd className="text-[14px] font-bold text-bone">{row.value}</dd>
                  <dd className="text-[13px] leading-relaxed text-dim sm:ml-auto sm:text-right">{row.note}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Card aria-label="Play money">
            <CardHeader>
              <CardTitle>
                <span className="flex items-center gap-2">
                  <IconBurner className="h-4 w-4 text-molten" aria-hidden />
                  Play money
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-[14px] leading-relaxed text-ash">
                The betting market runs on Solana devnet, staked in mUSDC from the faucet — play
                money, never real cash. Anyone can try it with zero risk. The 1-click burner
                trade is the demo path; connecting Phantom or Solflare signs the bet yourself.
                Connected wallets with no mUSDC get 10 mUSDC + 0.01 SOL for fees free from the “Get mUSDC” button on the market page.
              </p>
            </CardContent>
          </Card>
          <Card aria-label="Settlement honesty">
            <CardHeader>
              <CardTitle>
                <span className="flex items-center gap-2">
                  <IconKeeper className="h-4 w-4 text-molten" aria-hidden />
                  Settlement honesty
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-[14px] leading-relaxed text-ash">
                A market settles on price crossing the liquidation-price snapshot taken at
                market creation — a proxy, not the liquidation event itself. The whale can add
                collateral, close, or reverse before the deadline. A resolved market does not
                prove a real liquidation happened.
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Proven live + the live app. */}
      <section aria-label="Proven live" className="mt-8">
        <h2 className="font-display text-[20px] font-extrabold tracking-tight text-bone">Proven live</h2>
        <Card className="mt-4" aria-label="Proven end to end live">
          <CardContent>
            <p className="flex items-start gap-2 text-[14px] leading-relaxed text-ash">
              <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-molten" aria-hidden />
              A real market was created, traded on both sides, auto-resolved, and claimed — 8
              transactions on devnet, with the whale&apos;s non-liquidation verified against
              Phoenix history.
            </p>
            <p className="mt-3 flex items-start gap-2 text-[14px] leading-relaxed text-ash">
              <Crosshair className="mt-0.5 h-4 w-4 shrink-0 text-molten" aria-hidden />
              Simulate Traction spins up burner wallets to execute real opposing trades and show
              live volume.
            </p>
          </CardContent>
        </Card>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-eruption px-6 font-display text-[15px] font-extrabold uppercase tracking-wider text-white shadow-glow transition-all hover:bg-[#F4603B] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 active:translate-y-px"
          >
            Start hunting
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link
            href="/top-whales"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-line bg-ink px-6 font-display text-[15px] font-extrabold uppercase tracking-wider text-bone transition-all hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 active:translate-y-px"
          >
            Top Whales
          </Link>
          <Link
            href="/market"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-line bg-ink px-6 font-display text-[15px] font-extrabold uppercase tracking-wider text-bone transition-all hover:bg-panel2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 active:translate-y-px"
          >
            Betting Floor
          </Link>
        </div>
        <p className="mt-4 font-mono text-[11px] leading-relaxed text-dim">
          Built for the Solana Perps &amp; Prediction Markets hackathon — main track + the PREDICT
          Spark best use of pm-AMM bounty. Solana devnet · mUSDC stakes, no real money.
        </p>
      </section>
    </main>
  );
}
