import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateSync } from "node:zlib";

/**
 * Logo set — ChatGPT production package, Pressure Mark refinement B /
 * Tighter Offset, landed 2026-12-07 17:18 (package at
 * logo/chatgpt-package/ratio_identity_package/, zip in
 * ~/workspace/user/files/Ratio_Logo_Production_Package_0_27h6.zip).
 *
 * Honest provenance, per the package README: these are clean vector
 * starter assets reconstructed from the approved visual direction, NOT
 * recovered original Bézier source files. Do not claim otherwise.
 * Colours: Obsidian #191919, Molten Ember #F06432, Magma Gold #F2A34A,
 * Ash #EEEAE3. Clear space: at least the width of the central orange
 * bar on all sides. Never stretch, skew, rotate, or add effects.
 */

const ROOT = resolve(__dirname, "..");

/**
 * Minimal PNG reader for our own favicons: 8-bit RGB, colour type 2,
 * non-interlaced (written by PIL from an RGB image). Decodes all scanline
 * filters and returns size + a pixel accessor. No new dependency for a
 * test helper. A chevron sample point is included: the package's symbol
 * PNGs shipped with the chevrons missing (bar only), so this test pins
 * that the favicons actually contain the mark.
 */
function readPng(rel: string): {
  width: number;
  height: number;
  pixel: (x: number, y: number) => number[];
} {
  const buf = readFileSync(join(ROOT, rel));
  if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error(`${rel}: not a PNG`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colourType = buf[25];
  if (bitDepth !== 8 || colourType !== 2) throw new Error(`${rel}: expected 8-bit RGB, got depth ${bitDepth} type ${colourType}`);
  const idat: Buffer[] = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    if (type === "IDAT") idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 3;
  const stride = width * bpp;
  const img = Buffer.alloc(width * height * bpp);
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = img.subarray(y * stride, (y + 1) * stride);
    const up = y === 0 ? Buffer.alloc(stride) : img.subarray((y - 1) * stride, y * stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? out[i - bpp] : 0;
      const upLeft = i >= bpp ? up[i - bpp] : 0;
      const v = row[i];
      let recon: number;
      switch (filter) {
        case 0: recon = v; break;
        case 1: recon = v + left; break;
        case 2: recon = v + up[i]; break;
        case 3: recon = v + Math.floor((left + up[i]) / 2); break;
        case 4: recon = v + paeth(left, up[i], upLeft); break;
        default: throw new Error(`${rel}: unknown filter ${filter}`);
      }
      out[i] = recon & 0xff;
    }
  }
  return {
    width,
    height,
    pixel: (x: number, y: number) => {
      const i = (y * width + x) * bpp;
      return [img[i], img[i + 1], img[i + 2]];
    },
  };
}

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const p = join(dir, entry);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("logo — favicon set from the package", () => {
  it("app/icon.svg is the package app icon: rounded Obsidian tile, reversed symbol", () => {
    const svg = read("app/icon.svg");
    expect(svg).toContain('rx="48"');
    expect(svg).toContain('fill="#191919"');
    expect(svg).toContain('fill="#EEEAE3"');
    expect(svg).toContain('fill="#F06432"');
    expect(svg).not.toContain("PressureMark");
  });

  it("app/apple-icon.png is the 180×180 touch icon (Next.js serves apple-icon only as jpg/jpeg/png — an apple-icon.svg 404s, caught 2026-12-07)", () => {
    const png = readPng("app/apple-icon.png");
    expect(png.width).toBe(180);
    expect(png.height).toBe(180);
    expect(png.pixel(0, 0)).toEqual([25, 25, 25]);
    expect(existsSync(join(ROOT, "app/apple-icon.svg"))).toBe(false);
  });

  it("in-app logo files are the dark lockup/symbol with the tile stripped (transparent on #101010)", () => {
    for (const rel of ["public/ratio-logo-dark.svg", "public/ratio-symbol-dark.svg"]) {
      const svg = read(rel);
      expect(svg, `${rel}: no tile`).not.toContain('<rect width="100%"');
      expect(svg, `${rel}: Ash marks`).toContain('fill="#EEEAE3"');
      expect(svg, `${rel}: Ember bar`).toContain('fill="#F06432"');
      expect(svg, `${rel}: provenance noted`).toContain("ChatGPT production package");
    }
    expect(read("public/ratio-logo-dark.svg")).toContain(">ratio<");
  });

  it("PNG favicons exist at the right sizes on an opaque Obsidian tile, with the chevrons actually in them", () => {
    for (const [rel, size] of [
      ["public/favicon-16x16.png", 16],
      ["public/favicon-32x32.png", 32],
      ["public/apple-touch-icon.png", 180],
    ] as const) {
      const png = readPng(rel);
      expect(png.width, `${rel}: width`).toBe(size);
      expect(png.height, `${rel}: height`).toBe(size);
      expect(png.pixel(0, 0), `${rel}: corner is opaque Obsidian`).toEqual([25, 25, 25]);
      // Left chevron interior: viewBox (55, 80) maps to (0.365S, 0.5S).
      // (The package's symbol PNGs shipped with the chevrons missing —
      // bar only — so this asserts the mark is really there, not just a tile.)
      const cx = Math.round(0.365 * size);
      const cy = Math.round(0.5 * size);
      const chevron = png.pixel(cx, cy);
      expect(chevron[0], `${rel}: chevron is light Ash, got [${chevron}]`).toBeGreaterThan(150);
    }
  });
});

describe("logo — the interim R is retired everywhere", () => {
  it("components/PressureMark.tsx is deleted", () => {
    expect(existsSync(join(ROOT, "components/PressureMark.tsx"))).toBe(false);
  });

  it("no app or component file references the PressureMark identifier", () => {
    const offenders: string[] = [];
    for (const dir of ["app", "components"]) {
      for (const file of walk(join(ROOT, dir))) {
        if (!/\.(ts|tsx)$/.test(file)) continue;
        if (readFileSync(file, "utf8").includes("PressureMark")) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
