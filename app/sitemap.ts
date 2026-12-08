import type { MetadataRoute } from "next";

const BASE = "https://ratio.iyforge.xyz";

/**
 * Sitemap — static routes only. Market pages are ephemeral devnet markets
 * (one market id lives minutes), so they are not listed here.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/hunt", "/top-whales", "/market", "/how-it-works"];
  return routes.map((route) => ({
    url: `${BASE}${route || "/"}`,
    lastModified: new Date("2026-12-07"),
    changeFrequency: "daily",
    priority: route === "" ? 1 : 0.8,
  }));
}
