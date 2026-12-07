/**
 * Skeletons — proper load states, per the frontend-ui-engineering skill's
 * Loading section: skeleton loading, not spinners, for content. Every
 * skeleton matches the final layout it stands in for, so the page does
 * not jump when data arrives. Loading, error, and empty are distinct
 * states everywhere: loading = skeleton, error = what failed + retry,
 * empty = what it means + next action.
 *
 * NOTE on the Rekt Card: the skeleton below matches the CURRENT card
 * layout. Esta is choosing between two redesign proposals (A danger-first,
 * B split report) — whichever wins, its skeleton follows that layout.
 */

function Sk({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-line ${className}`} />;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <Sk className={className} />;
}

/** One whale row on the Hunter board: header, 3-stat grid, bar, footer. */
export function WhaleRowSkeleton() {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4 shadow-card" role="status" aria-label="Loading whale position">
      <div className="flex items-center gap-2">
        <Sk className="h-4 w-28" />
        <Sk className="h-4 w-12 rounded-full" />
        <Sk className="ml-auto h-3 w-20" />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Sk className="h-2.5 w-14" />
            <Sk className="mt-1.5 h-5 w-16" />
          </div>
        ))}
      </div>
      <Sk className="mt-3 h-2.5 w-full rounded-full" />
      <div className="mt-2 flex justify-between">
        <Sk className="h-3 w-24" />
        <Sk className="h-3 w-20" />
      </div>
    </div>
  );
}

/** Right rail (closest whale) on the Hunter: tabs, price, sparkline, distance, deadline, CTA. */
export function RailSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Loading closest whale">
      <div className="flex gap-1">
        <Sk className="h-9 w-20" />
        <Sk className="h-9 w-16" />
      </div>
      <Sk className="h-3 w-28" />
      <Sk className="h-4 w-32" />
      <Sk className="h-9 w-28" />
      <Sk className="h-12 w-full" />
      <div className="flex items-baseline justify-between">
        <Sk className="h-3 w-32" />
        <Sk className="h-5 w-12" />
      </div>
      <Sk className="h-2.5 w-full rounded-full" />
      <Sk className="h-14 w-full" />
      <Sk className="h-12 w-full" />
    </div>
  );
}

/** Rekt Card, current layout: header, position report, distance, deadline, CTA. */
export function RektCardSkeleton() {
  return (
    <main className="mx-auto w-full max-w-[720px] pt-6" role="status" aria-label="Loading Rekt Card">
      <Sk className="h-4 w-28" />
      <Sk className="mt-4 h-3 w-56" />
      <Sk className="mt-2 h-6 w-48" />
      <Sk className="mt-2 h-3 w-72" />
      <div className="mt-5 rounded-xl border border-line bg-panel p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <Sk className="h-3 w-16" />
            <Sk className="mt-2 h-7 w-40" />
          </div>
          <div className="text-right">
            <Sk className="ml-auto h-3 w-20" />
            <Sk className="mt-2 h-7 w-24" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4">
          <div>
            <Sk className="h-3 w-12" />
            <Sk className="mt-2 h-7 w-24" />
          </div>
          <div>
            <Sk className="h-3 w-20" />
            <Sk className="mt-2 h-7 w-24" />
          </div>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <div className="flex items-baseline justify-between">
            <Sk className="h-4 w-40" />
            <Sk className="h-5 w-12" />
          </div>
          <Sk className="mt-2.5 h-3 w-full rounded-full" />
        </div>
        <div className="mt-5 grid gap-2 border-t border-line pt-4 sm:grid-cols-2">
          <Sk className="h-14 w-full" />
          <Sk className="h-14 w-full" />
        </div>
        <Sk className="mt-5 h-12 w-full" />
      </div>
    </main>
  );
}

/** Betting Floor: question, resolve rule, REKT/SURVIVE, demo card, keeper. */
export function MarketSkeleton() {
  return (
    <main className="mx-auto w-full max-w-[720px] pt-6" role="status" aria-label="Loading Betting Floor">
      <Sk className="h-4 w-20" />
      <Sk className="mt-3 h-3 w-64" />
      <Sk className="mt-2 h-7 w-full" />
      <Sk className="mt-2 h-7 w-3/4" />
      <Sk className="mt-4 h-20 w-full rounded-2xl" />
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Sk className="h-24 w-full rounded-2xl" />
        <Sk className="h-24 w-full rounded-2xl" />
      </div>
      <Sk className="mt-5 h-44 w-full rounded-2xl" />
      <Sk className="mt-4 h-28 w-full rounded-2xl" />
    </main>
  );
}

/** Top bar price, while the first Pyth tick is still loading. */
export function TopBarSkeleton() {
  return (
    <span className="flex items-center gap-2" role="status" aria-label="Loading SOL price">
      <Sk className="h-4 w-16" />
      <Sk className="h-4 w-14" />
      <Sk className="hidden h-3 w-20 sm:block" />
    </span>
  );
}

/** Live Feed rows, while the first tick is still loading. Returns <li>s — the caller owns the <ul>. */
export function LiveFeedSkeleton() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex items-center gap-2 px-4 py-2" role="status" aria-label="Loading live feed">
          <Sk className="h-3 w-12" />
          <Sk className="h-3 w-24" />
          <Sk className="h-3 w-16" />
        </li>
      ))}
    </>
  );
}
