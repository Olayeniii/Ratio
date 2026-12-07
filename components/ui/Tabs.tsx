import type { ReactNode } from "react";

/**
 * Tabs — shadcn pattern: a muted tab list; the active tab sits on the
 * page colour (panel2) with a subtle shadow. Full keyboard support is
 * native: real <button>s with aria-selected, focus-visible ring.
 */
export function TabsList({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="flex gap-1 rounded-lg bg-ink p-1" role="tablist" aria-label={label}>
      {children}
    </div>
  );
}

export function TabsTrigger({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex-1 rounded-md px-3 py-2 text-[13px] font-bold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 ${
        active ? "bg-panel2 text-bone shadow-card" : "text-dim hover:bg-panel2 hover:text-bone"
      }`}
    >
      {children}
    </button>
  );
}
