import type { HTMLAttributes, ReactNode } from "react";

/**
 * Card — shadcn-style composition (frontend-ui-engineering skill:
 * composition over configuration). One radius scale, 1px border, subtle
 * shadow; depth comes from surface steps (panel → panel2 → ink), not
 * from gradients. Colours are flat tokens only — no explicit gradients
 * anywhere in the UI (Esta 2026-12-07 16:43).
 *
 *   <Card>
 *     <CardHeader><CardTitle>…</CardTitle></CardHeader>
 *     <CardContent>…</CardContent>
 *     <CardFooter>…</CardFooter>
 *   </Card>
 */

const base = "rounded-xl border border-line bg-panel text-bone shadow-card";

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`${base} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex items-center justify-between gap-3 px-4 pt-4 sm:px-5 ${className}`}>{children}</div>;
}

export function CardTitle({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`text-[13px] font-bold uppercase tracking-widest text-bone ${className}`}>{children}</h2>;
}

export function CardDescription({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`mt-1 font-mono text-[11px] leading-relaxed text-dim ${className}`}>{children}</p>;
}

export function CardContent({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-4 pb-4 pt-3 sm:px-5 sm:pb-5 ${className}`}>{children}</div>;
}

export function CardFooter({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5 ${className}`}>
      {children}
    </div>
  );
}
