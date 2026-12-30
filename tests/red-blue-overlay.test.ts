import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderRoutesForPlaywright } from '../src/core/capture.js';
import { inspectImage } from '../src/core/image-loader.js';
import { compareImages } from '../src/core/red-blue-overlay.js';

let tmpDir: string;

async function svgToPng(svg: string, filePath: string): Promise<string> {
  await sharp(Buffer.from(svg)).png().toFile(filePath);
  return filePath;
}

async function samplePixel(
  pngPath: string,
  x: number,
  y: number
): Promise<{ r: number; g: number; b: number; a: number }> {
  const { data, info } = await sharp(pngPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const idx = (y * info.width + x) * 4;
  return {
    r: data[idx] ?? 0,
    g: data[idx + 1] ?? 0,
    b: data[idx + 2] ?? 0,
    a: data[idx + 3] ?? 0,
  };
}

beforeAll(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ui-align-test-'));
});

afterAll(async () => {
  if (tmpDir) {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

describe('compareImages & red-blue overlay engine', () => {
  it('returns 100% match and generates all 5 comparison PNGs by default', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <rect width="320" height="200" fill="#ffffff"/>
      <rect x="24" y="24" width="120" height="40" rx="6" fill="#1e293b"/>
    </svg>`;
    const dPath = await svgToPng(svg, path.join(tmpDir, 'identical-d.png'));
    const aPath = await svgToPng(svg, path.join(tmpDir, 'identical-a.png'));
    const outDir = path.join(tmpDir, 'out-identical');

    const res = await compareImages(dPath, aPath, { output: outDir });

    expect(res.matchRate).toBe(100);
    expect(res.diffPixels).toBe(0);
    expect(res.regions).toHaveLength(0);
    expect(res.theme).toBe('light');

    for (const filePath of [
      res.outputs.overlay,
      res.outputs.blend,
      res.outputs.diffOnly,
      res.outputs.sideBySide,
      res.outputs.annotated,
    ]) {
      expect(filePath).toBeTruthy();
      expect(fs.existsSync(filePath!)).toBe(true);
    }
  });

  it('colors Design-only edges RED and Actual-only edges BLUE on light UI shift', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <rect width="320" height="200" fill="#ffffff"/>
      <rect x="40" y="60" width="120" height="44" fill="#111827"/>
    </svg>`;
    // Shifted 16px right
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <rect width="320" height="200" fill="#ffffff"/>
      <rect x="56" y="60" width="120" height="44" fill="#111827"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'shift-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'shift-a.png'));
    const outPath = path.join(tmpDir, 'shift-overlay.png');

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      output: outPath,
    });

    expect(res.regions.length).toBeGreaterThanOrEqual(1);
    expect(res.regions[0]?.kind).toBe('shift');

    // Left exposed strip (x=46, y=80) is Design-only -> RED
    const redPx = await samplePixel(outPath, 46, 80);
    expect(redPx.r).toBeGreaterThan(200);
    expect(redPx.b).toBeLessThan(80);

    // Right exposed strip (x=166, y=80) is Actual-only -> BLUE
    const bluePx = await samplePixel(outPath, 166, 80);
    expect(bluePx.b).toBeGreaterThan(200);
    expect(bluePx.r).toBeLessThan(80);
  });

  it('detects missing-in-actual (Red) and extra-in-actual (Blue)', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200">
      <rect width="360" height="200" fill="#ffffff"/>
      <rect x="20" y="30" width="60" height="40" fill="#0f172a"/>
    </svg>`;
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200">
      <rect width="360" height="200" fill="#ffffff"/>
      <rect x="240" y="120" width="70" height="40" fill="#0f172a"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'miss-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'miss-a.png'));

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      output: path.join(tmpDir, 'miss-overlay.png'),
    });

    const kinds = res.regions.map((r) => r.kind);
    expect(kinds).toContain('missing-in-actual');
    expect(kinds).toContain('extra-in-actual');
  });

  it('handles dark-mode UI without inverting Red/Blue semantics', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <rect width="320" height="200" fill="#0f172a"/>
      <rect x="30" y="70" width="100" height="36" fill="#f8fafc"/>
    </svg>`;
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <rect width="320" height="200" fill="#0f172a"/>
      <rect x="50" y="70" width="100" height="36" fill="#f8fafc"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'dark-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'dark-a.png'));
    const outPath = path.join(tmpDir, 'dark-overlay.png');

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      output: outPath,
    });

    expect(res.theme).toBe('dark');

    // Design white block at x=38, y=88 -> RED
    const redPx = await samplePixel(outPath, 38, 88);
    expect(redPx.r).toBeGreaterThan(200);
    expect(redPx.b).toBeLessThan(80);

    // Actual white block at x=140, y=88 -> BLUE
    const bluePx = await samplePixel(outPath, 140, 88);
    expect(bluePx.b).toBeGreaterThan(200);
    expect(bluePx.r).toBeLessThan(80);
  });

  it('preserves Red=Design / Blue=Actual for white bar shifted inside a dark button on a light page', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200">
      <rect width="360" height="200" fill="#ffffff"/>
      <rect x="40" y="50" width="240" height="90" fill="#1e293b"/>
      <rect x="90" y="85" width="80" height="16" fill="#ffffff"/>
    </svg>`;
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200">
      <rect width="360" height="200" fill="#ffffff"/>
      <rect x="40" y="50" width="240" height="90" fill="#1e293b"/>
      <rect x="110" y="85" width="80" height="16" fill="#ffffff"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'inv-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'inv-a.png'));
    const outPath = path.join(tmpDir, 'inv-overlay.png');

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      output: outPath,
    });

    expect(res.theme).toBe('light');

    // Design white bar inside dark button (x=98, y=92) -> RED
    const redPx = await samplePixel(outPath, 98, 92);
    expect(redPx.r).toBeGreaterThan(200);
    expect(redPx.b).toBeLessThan(80);

    // Actual white bar inside dark button (x=180, y=92) -> BLUE
    const bluePx = await samplePixel(outPath, 180, 92);
    expect(bluePx.b).toBeGreaterThan(200);
    expect(bluePx.r).toBeLessThan(80);
  });

  it('highlights same-position color mismatch in Purple and classifies as color-mismatch', async () => {
    // Two saturated colors with nearly identical luminance (~0.45)
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">
      <rect width="300" height="180" fill="#ffffff"/>
      <rect x="60" y="50" width="160" height="60" fill="#2563eb"/>
    </svg>`;
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">
      <rect width="300" height="180" fill="#ffffff"/>
      <rect x="60" y="50" width="160" height="60" fill="#d94600"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'color-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'color-a.png'));
    const outPath = path.join(tmpDir, 'color-overlay.png');

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      output: outPath,
    });

    expect(res.colorDiffPixels).toBeGreaterThan(5000);
    expect(res.regions[0]?.kind).toBe('color-mismatch');

    const px = await samplePixel(outPath, 140, 80);
    // Purple #a855f7 -> r=168, g=85, b=247
    expect(px.r).toBe(168);
    expect(px.g).toBe(85);
    expect(px.b).toBe(247);
  });

  it('auto-handles 2x DPR mismatch with warning and top-aligns height mismatch without distortion', async () => {
    const design2x = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">
      <rect width="600" height="400" fill="#ffffff"/>
      <rect x="80" y="80" width="200" height="80" fill="#0f172a"/>
    </svg>`;
    const actual1x = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="230">
      <rect width="300" height="230" fill="#ffffff"/>
      <rect x="40" y="40" width="100" height="40" fill="#0f172a"/>
    </svg>`;

    const dPath = await svgToPng(design2x, path.join(tmpDir, 'dpr-d.png'));
    const aPath = await svgToPng(actual1x, path.join(tmpDir, 'dpr-a.png'));
    const outPath = path.join(tmpDir, 'dpr-overlay.png');

    const res = await compareImages(dPath, aPath, {
      mode: 'overlay',
      fit: 'auto',
      output: outPath,
    });

    expect(res.width).toBe(600);
    expect(res.height).toBe(460); // 230 * 2 = 460
    expect(res.warnings.some((w) => w.includes('DPR mismatch'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('Height mismatch'))).toBe(true);

    // Bottom overflow strip (y=430) is outside Design -> BLUE
    const overflowPx = await samplePixel(outPath, 100, 430);
    expect(overflowPx.b).toBeGreaterThan(200);
    expect(overflowPx.r).toBeLessThan(80);

    await expect(
      compareImages(dPath, aPath, { fit: 'strict', mode: 'overlay', output: outPath })
    ).rejects.toThrow(/Dimension mismatch in strict mode/);
  });

  it('inspectImage recommends 375x812 @2x for a 750x1624 mobile design', async () => {
    const mobileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="750" height="1624">
      <rect width="750" height="1624" fill="#ffffff"/>
    </svg>`;
    const mPath = await svgToPng(mobileSvg, path.join(tmpDir, 'mobile.png'));

    const info = await inspectImage(mPath);
    expect(info.width).toBe(750);
    expect(info.height).toBe(1624);
    expect(info.theme).toBe('light');

    const twoX = info.suggestedViewports.find((v) => v.dpr === 2);
    expect(twoX).toBeDefined();
    expect(twoX?.width).toBe(375);
    expect(twoX?.height).toBe(812);
    expect(twoX?.likely).toBe(true);
  });

  it('preserves high-res actual resolution when design is lower resolution (never downsamples actual)', async () => {
    const design1x = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="80">
      <rect width="360" height="80" fill="#dc2626"/>
      <rect x="20" y="20" width="100" height="40" fill="#ffffff"/>
    </svg>`;
    const actual2x = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="160">
      <rect width="720" height="160" fill="#dc2626"/>
      <rect x="40" y="40" width="200" height="80" fill="#ffffff"/>
    </svg>`;

    const dPath = await svgToPng(design1x, path.join(tmpDir, 'hires-d.png'));
    const aPath = await svgToPng(actual2x, path.join(tmpDir, 'hires-a.png'));
    const outDir = path.join(tmpDir, 'out-hires');

    const res = await compareImages(dPath, aPath, { output: outDir });

    expect(res.width).toBe(720);
    expect(res.height).toBe(160);
    expect(res.matchRate).toBeGreaterThanOrEqual(95);
    expect(res.gate.passed).toBe(true);
    expect(res.warnings.some((w) => w.includes('lower resolution'))).toBe(true);

    const overlayMeta = await sharp(res.outputs.overlay!).metadata();
    expect(overlayMeta.width).toBe(720);
    expect(overlayMeta.height).toBe(160);
  });

  it('estimates per-region (dx, dy) shift vector and enforces default 90% / 3px completion gate', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="160">
      <rect width="360" height="160" fill="#ffffff"/>
      <rect x="40" y="60" width="120" height="40" rx="6" fill="#0f172a"/>
    </svg>`;
    // Shifted 10px right and 6px down -> matchRate stays >90% (small box on big white canvas),
    // yet gate MUST fail because shift (10px) exceeds maxShift (3px)!
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="160">
      <rect width="360" height="160" fill="#ffffff"/>
      <rect x="50" y="66" width="120" height="40" rx="6" fill="#0f172a"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'gate-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'gate-a.png'));
    const outDir = path.join(tmpDir, 'out-gate');

    const res = await compareImages(dPath, aPath, { output: outDir });

    expect(res.matchRate).toBeGreaterThan(90);
    expect(res.regions[0]?.shift).toBeDefined();
    expect(res.regions[0]?.shift?.dx).toBe(10);
    expect(res.regions[0]?.shift?.dy).toBe(6);
    expect(res.gate.passed).toBe(false);
    expect(res.gate.minMatch).toBe(90);
    expect(res.gate.maxShift).toBe(3);
    expect(res.gate.maxObservedShift).toBe(10);
    expect(res.gate.reasons.some((r) => r.includes('shifted'))).toBe(true);
    expect(fs.existsSync(res.outputs.sideBySide!)).toBe(true);
    expect(fs.existsSync(res.outputs.annotated!)).toBe(true);
  });

  it('fails completion gate when matchRate is below 90% and renders FAIL badge cleanly', async () => {
    const designSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120">
      <rect width="300" height="120" fill="#ffffff"/>
      <rect x="20" y="20" width="200" height="80" fill="#1e293b"/>
    </svg>`;
    const actualSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120">
      <rect width="300" height="120" fill="#ffffff"/>
      <rect x="80" y="20" width="200" height="80" fill="#1e293b"/>
    </svg>`;

    const dPath = await svgToPng(designSvg, path.join(tmpDir, 'low-d.png'));
    const aPath = await svgToPng(actualSvg, path.join(tmpDir, 'low-a.png'));
    const outDir = path.join(tmpDir, 'out-low');

    const res = await compareImages(dPath, aPath, { output: outDir });

    expect(res.matchRate).toBeLessThan(90);
    expect(res.gate.passed).toBe(false);
    expect(res.gate.reasons.some((r) => r.includes('below target 90%'))).toBe(true);
    expect(fs.existsSync(res.outputs.sideBySide!)).toBe(true);
    expect(fs.existsSync(res.outputs.annotated!)).toBe(true);
  });

  it('reverses mock routes so top-to-bottom priority wins under Playwright LIFO matching', () => {
    const ordered = orderRoutesForPlaywright([
      { url: '**/prod/prodInfo/info*', body: { ok: 1 } },
      { url: '**/prod/prodInfo/dynamic*', body: { ok: 2 } },
      { url: '**/api/**', body: { fallback: true } },
    ]);
    // Catch-all is registered first (lowest priority in Playwright LIFO), specific route last (highest priority)
    expect(ordered[0]?.url).toBe('**/api/**');
    expect(ordered[2]?.url).toBe('**/prod/prodInfo/info*');
  });
});
