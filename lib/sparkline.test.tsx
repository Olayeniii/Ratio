import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Sparkline from "../components/Sparkline";

/**
 * Sparkline collecting state — pinned 2026-12-07 17:43 after the 17:41
 * Hunter screenshot showed a bare pulsing box in the right rail that read
 * as a blank/broken sparkline. Cause: the component needed 2 ticks at a
 * 15s poll before drawing anything, so the first ~15s of a fresh load had
 * no visible content. The collecting state must carry visible text, never
 * just a pulsing box. (Effects do not run under renderToStaticMarkup, so
 * this pins the initial/collecting render; the fast 2s-then-15s cadence
 * lives in the component and is verified by the live screenshot.)
 */
describe("Sparkline collecting state", () => {
  it("shows visible 'Collecting ticks' text with role=status, not a bare box", () => {
    const html = renderToStaticMarkup(<Sparkline />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Collecting ticks");
  });
});
