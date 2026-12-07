import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Button — discriminated-union variants (api-and-interface-design skill:
 * contract first, variants explicit). Flat colours only — the primary
 * variant is a flat Magma fill, NOT a gradient (Esta 2026-12-07 16:43).
 * Radius, height and focus ring come from the design-system tokens;
 * every state is explicit: default / hover / focus-visible / active /
 * disabled (50% opacity, shadcn) / loading (spinner + label kept).
 * Terminal: labels are uppercase Outfit ExtraBold, tracked-out
 * (Volcanic type direction — headings/brand/CTAs in Outfit).
 *
 * Sizes follow shadcn: sm 32px, md 40px, lg 48px (44px+ on touch).
 */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  // Flat Magma. Depth is a soft shadow, not a gradient.
  primary:
    "bg-eruption text-white shadow-glow hover:bg-[#F4603B] active:translate-y-px active:shadow-none",
  secondary:
    "border border-line bg-ink text-bone hover:bg-panel2 active:translate-y-px",
  ghost: "text-ash hover:bg-panel2 hover:text-bone active:translate-y-px",
  danger: "bg-lava text-white hover:bg-[#D84A2E] active:translate-y-px",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[12px]",
  md: "h-10 px-4 text-[13px]",
  lg: "h-12 px-6 text-[15px]",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  children: ReactNode;
}

export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-display font-extrabold uppercase tracking-wider transition-all duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ember/60 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="flex items-center justify-center gap-2">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
            aria-hidden
          />
          {children}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
