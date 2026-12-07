import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IconBurner,
  IconDistance,
  IconHunt,
  IconKeeper,
  IconLiquidation,
  IconSurvive,
  IconTraction,
} from "../components/icons";
import {
  MarketSkeleton,
  RailSkeleton,
  RektCardSkeleton,
  WhaleRowSkeleton,
} from "../components/ui/Skeleton";

/**
 * Ratio icon system + skeletons, rendered to static markup (no
 * testing-library in the project). These tests pin the contract Esta
 * asked for on 2026-12-07 17:09: one icon system (24×24, stroke 1.75,
 * round caps, currentColor), no emoji, skeletons that carry role=status.
 *
 * The logo/mark is deliberately NOT tested here as a component — it is a
 * package asset, covered by lib/logo.test.tsx (files, geometry, no R
 * anywhere). The interim PressureMark R was retired 2026-12-07 17:18 when
 * the ChatGPT production package landed.
 */

const ICONS = {
  hunt: IconHunt,
  liquidation: IconLiquidation,
  survive: IconSurvive,
  distance: IconDistance,
  keeper: IconKeeper,
  burner: IconBurner,
  traction: IconTraction,
} as const;

describe("Ratio icon system", () => {
  it("every icon is one 24×24 stroked SVG in currentColor", () => {
    for (const [name, Icon] of Object.entries(ICONS)) {
      const html = renderToStaticMarkup(<Icon />);
      expect(html, `${name}: svg`).toContain("<svg");
      expect(html, `${name}: viewBox`).toContain('viewBox="0 0 24 24"');
      expect(html, `${name}: stroke width`).toContain('stroke-width="1.75"');
      expect(html, `${name}: currentColor`).toContain('stroke="currentColor"');
      expect(html, `${name}: round caps`).toContain('stroke-linecap="round"');
    }
  });

  it("icons are stroked linework, not filled blobs (root fill is none)", () => {
    for (const [name, Icon] of Object.entries(ICONS)) {
      const html = renderToStaticMarkup(<Icon />);
      expect(html, `${name}: root fill none`).toContain('fill="none"');
      expect(html, `${name}: no emoji`).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    }
  });

  it("icons are decorative by default (aria-hidden), labelled when meaningful", () => {
    expect(renderToStaticMarkup(<IconHunt />)).toContain('aria-hidden="true"');
    const labelled = renderToStaticMarkup(<IconKeeper decorative={false} />);
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain('aria-label="Keeper"');
  });

  it("each icon draws something distinct (different paths)", () => {
    const rendered = Object.values(ICONS).map((Icon) => renderToStaticMarkup(<Icon />));
    expect(new Set(rendered).size).toBe(rendered.length);
  });
});

describe("load-state skeletons", () => {
  it("each skeleton matches its surface and announces itself as loading", () => {
    for (const [name, S] of [
      ["whale row", WhaleRowSkeleton],
      ["rail", RailSkeleton],
      ["rekt card", RektCardSkeleton],
      ["market", MarketSkeleton],
    ] as const) {
      const html = renderToStaticMarkup(<S />);
      expect(html, `${name}: role=status`).toContain('role="status"');
      expect(html, `${name}: pulse`).toContain("animate-pulse");
      expect(html, `${name}: no 'loading…' text`).not.toContain("loading");
    }
  });
});
