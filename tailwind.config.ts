import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Pressure Terminal palette (ChatGPT review 2026-12-07, approved
        // by Esta 2026-12-07 20:27 — design + implementation, complete
        // redesign). Flat colours only: no gradients rendered anywhere,
        // the Volcanic brand gradient lives only as a brand definition.
        // Red communicates danger only, never decoration: a healthy
        // position must not look like an emergency. SURVIVE is gold,
        // not green — the palette has no green.
        ink: "#101010", // Obsidian — main background
        panel: "#211411", // Charcoal — cards and input backgrounds
        panel2: "#2A1B17", // one tonal step up from Charcoal
        line: "#3A1B17", // Magma — panel borders and selected surfaces
        blood: "#A10E0E", // brand deep red
        blooddim: "#3A0A0A",
        lava: "#C93620", // liquidation warnings / critical states
        eruption: "#F04D2B", // Magma — primary CTA / brand accent
        ember: "#FF4D1C",
        gold: "#FFB347", // brand gold
        molten: "#FFAD45", // Amber — live data / selected states
        bone: "#E9E0D8", // Ash — primary text
        ash: "#E9E0D8",
        dim: "#93827B", // Smoke — secondary text
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        // Headings / brand / big CTAs — Outfit ExtraBold (Volcanic type
        // direction, reviewer 2026-12-07). Use via font-display or the
        // h1/h2/h3 rule in globals.css.
        display: ["var(--font-outfit)", "var(--font-inter)", "system-ui", "sans-serif"],
        // Terminal data token: in this codebase font-mono IS the data
        // voice (prices, distances, counts, table figures). Its face is
        // now Space Grotesk per the Volcanic type direction — the
        // tabular-nums rule in globals.css keeps figures from jittering.
        // ui-monospace stays as the fallback for addresses/hashes.
        mono: ["var(--font-grotesk)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      // Radius scale from one root (shadcn): --radius 12px cascades.
      // sm 8 / md 10 / lg 12 / xl 16 / pill 9999. No arbitrary radii.
      borderRadius: {
        sm: "8px",
        md: "10px",
        lg: "12px",
        xl: "16px",
        pill: "9999px",
      },
      // Shadows: subtle card shadow; the primary CTA alone gets a soft
      // glow. No shadow-heavy design, no layered depth on plain cards.
      boxShadow: {
        card: "0 1px 2px rgba(0, 0, 0, 0.45)",
        glow: "0 10px 28px rgba(240, 77, 43, 0.35)",
      },
    },
  },
  plugins: [],
};
export default config;
