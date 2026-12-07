import type { Metadata } from "next";
import "./globals.css";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import MobileNav from "@/components/MobileNav";
import DataStateFooter from "@/components/DataStateFooter";
import RatioWalletProvider from "@/components/WalletProvider";

export const metadata: Metadata = {
  metadataBase: new URL("https://ratio.iyforge.xyz"),
  title: "Ratio — Ratio the Whale",
  description: "Bet on whether a specific whale wallet gets its leveraged perp position liquidated. Real pm-AMM markets on Solana devnet, auto-resolved by a Pyth keeper.",
  openGraph: {
    title: "Ratio — Ratio the Whale",
    description:
      "Don't just watch them get rekt. Bet on whether a whale's leveraged perp gets liquidated — real pm-AMM markets on Solana, auto-resolved by Pyth.",
    url: "https://ratio.iyforge.xyz",
    siteName: "Ratio",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Ratio — Ratio the Whale",
    description:
      "Don't just watch them get rekt. Bet on whether a whale's leveraged perp gets liquidated — real pm-AMM markets on Solana, auto-resolved by Pyth.",
  },
  icons: {
    // Full favicon set from the ChatGPT logo package (Pressure Mark,
    // refinement B). SVG first, PNG fallbacks for browsers that need them.
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [
      { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  themeColor: "#101010",
};

/**
 * Pressure Terminal shell (ChatGPT UI reference structure, approved by
 * Esta 2026-12-07 20:27 — complete redesign): left sidebar + top bar
 * with the live SOL price, one content column. Most surfaces stay dark
 * and quiet — Magma/Amber is the signal (danger, live, primary CTA),
 * not the decoration. Flat colours only, monospaced data, warm
 * off-white type. NO whale-tail graphic, no whale silhouette or image
 * anywhere (Esta 2026-12-07 16:31), no background photo.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <RatioWalletProvider>
          <div className="flex min-h-screen bg-ink text-bone">
            <Sidebar />
            <div className="min-w-0 flex-1">
              <div className="h-0.5 w-full bg-eruption" aria-hidden />
              {/* pb-24 below md: the fixed MobileNav tab bar is ~64px + safe
                  area — the footer must clear it. Desktop keeps pb-6. */}
              <div className="mx-auto w-full max-w-[1120px] px-4 pb-24 md:px-6 md:pb-6">
                <TopBar />
                {children}
                <DataStateFooter />
              </div>
              <MobileNav />
            </div>
          </div>
        </RatioWalletProvider>
      </body>
    </html>
  );
}
