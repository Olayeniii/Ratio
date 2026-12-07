import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Volcanic UI tokens (ChatGPT review 2026-12-07, merged with the
        // approved Volcanic brand gradient). Red communicates danger only,
        // never decoration: a healthy position must not look like an emergency.
        // Brand gradient stops stay: #0D0D0D → #3A0A0A → #A10E0E → #FF4D1C → #FFB347, 180°.
        // SURVIVE is gold, not green — the palette has no green.
        ink: "#101010", // Obsidian — main background
        panel: "#1B1413", // Basalt — cards and input backgrounds
        panel2: "#241A17",
        line: "#3A1B17", // Magma — panel borders and selected surfaces
        blood: "#A10E0E", // brand deep red (gradient stop)
        blooddim: "#3A0A0A",
        lava: "#C93620", // liquidation warnings / critical states
        eruption: "#F05228", // primary CTA / brand accent
        ember: "#FF4D1C",
        gold: "#FFB347", // brand gold (gradient stop)
        molten: "#FFAD43", // Molten Gold — live data / selected states
        bone: "#E9E0D8", // Ash — primary text
        ash: "#E9E0D8",
        dim: "#93827B", // Smoke — secondary text
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"] },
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
        glow: "0 10px 28px rgba(240, 82, 40, 0.35)",
      },
    },
  },
  plugins: [],
};
export default config;
