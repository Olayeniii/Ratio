import Link from "next/link";
import Button from "@/components/ui/Button";

/**
 * Custom 404 — flat Volcanic, no gradients (Esta 2026-12-07 16:43), no
 * whale tail or silhouette anywhere (Esta 2026-12-07 16:31). Pressure Mark
 * via plain <img>, same as the sidebar lockup and the Hunter hero.
 */
export default function NotFound() {
  return (
    <main className="flex flex-col items-center px-4 py-16 text-center md:py-24">
      <img
        src="/ratio-symbol-dark.svg"
        alt="Ratio — Pressure Mark"
        className="mb-6 h-14 w-14"
      />
      <p className="mb-2 font-mono text-[12px] font-bold tracking-[0.2em] text-eruption">
        404
      </p>
      <h1 className="mb-3 text-[32px] font-extrabold leading-tight tracking-tight text-bone md:text-[40px]">
        This page got <span className="text-eruption">liquidated.</span>
      </h1>
      <p className="mb-8 max-w-[420px] text-[14px] leading-relaxed text-dim">
        The market you are looking for is not here. It closed, moved, or
        never existed.
      </p>
      <Link href="/" aria-label="Back to Hunter">
        <Button variant="primary" size="lg">
          Back to Hunter →
        </Button>
      </Link>
    </main>
  );
}
