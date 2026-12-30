import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cropImage, renderCoordinateGrid } from '../src/core/cropper.js';
import { inspectImage } from '../src/core/image-loader.js';
import { locateAndCrop } from '../src/core/locator.js';
import { compareImages } from '../src/core/red-blue-overlay.js';

let tmpDir: string;

async function svgToPng(svg: string, filePath: string): Promise<string> {
  await sharp(Buffer.from(svg)).png().toFile(filePath);
  return filePath;
}

beforeAll(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ui-align-crop-test-'));
});

afterAll(async () => {
  if (tmpDir) {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

describe('grid, crop, locate, ignore-rect, and orientation-aware inspect', () => {
  it('renderCoordinateGrid adds ruler margin without altering coordinate semantics', async () => {
    const src = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#ffffff"/></svg>`,
      path.join(tmpDir, 'grid-src.png')
    );
    const out = path.join(tmpDir, 'grid-out.png');
    const res = await renderCoordinateGrid(src, out, { step: 100 });

    expect(res.imageWidth).toBe(400);
    expect(res.imageHeight).toBe(300);
    expect(fs.existsSync(out)).toBe(true);

    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(400 + res.rulerMargin);
    expect(meta.height).toBe(300 + res.rulerMargin);
  });

  it('cropImage supports --band, --rect + --trim, and green-box --preview', async () => {
    const src = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400">
        <rect width="500" height="400" fill="#ffffff"/>
        <rect x="60" y="120" width="220" height="100" fill="#1e293b"/>
      </svg>`,
      path.join(tmpDir, 'crop-src.png')
    );

    const bandOut = path.join(tmpDir, 'band.png');
    const bandRes = await cropImage(src, {
      output: bandOut,
      band: { y1: 100, y2: 240 },
    });
    expect(bandRes.cropRect).toEqual({ x: 0, y: 100, width: 500, height: 140 });

    const trimOut = path.join(tmpDir, 'trimmed.png');
    const previewOut = path.join(tmpDir, 'preview.png');
    const trimRes = await cropImage(src, {
      output: trimOut,
      rect: { x: 40, y: 100, width: 280, height: 140 },
      trim: true,
      preview: previewOut,
    });

    expect(trimRes.trimmed).toBe(true);
    expect(trimRes.cropRect).toEqual({ x: 60, y: 120, width: 220, height: 100 });
    expect(fs.existsSync(previewOut)).toBe(true);
  });

  it('locateAndCrop finds exact 1px module position even when module has wrong button color and shifted inner element', async () => {
    const designFull = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="620">
      <rect width="420" height="620" fill="#f8fafc"/>
      <!-- Header -->
      <rect x="0" y="0" width="420" height="60" fill="#0f172a"/>
      <!-- Target module at y=160..320 -->
      <rect x="20" y="170" width="380" height="140" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="40" y="192" width="140" height="20" rx="4" fill="#0f172a"/>
      <rect x="40" y="228" width="220" height="14" rx="4" fill="#64748b"/>
      <rect x="40" y="260" width="120" height="32" rx="6" fill="#2563eb"/>
      <!-- Footer card -->
      <rect x="20" y="360" width="380" height="180" rx="10" fill="#e2e8f0"/>
    </svg>`;

    // Actual page: target module is shifted down 34px (y=194..354), button color is wrong (#d94600), and inner title shifted 8px right
    const actualFull = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="680">
      <rect width="420" height="680" fill="#f8fafc"/>
      <rect x="0" y="0" width="420" height="94" fill="#0f172a"/>
      <rect x="20" y="204" width="380" height="140" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="48" y="226" width="140" height="20" rx="4" fill="#0f172a"/>
      <rect x="40" y="262" width="220" height="14" rx="4" fill="#64748b"/>
      <rect x="40" y="294" width="120" height="32" rx="6" fill="#d94600"/>
      <rect x="20" y="394" width="380" height="180" rx="10" fill="#e2e8f0"/>
    </svg>`;

    const dFullPath = await svgToPng(designFull, path.join(tmpDir, 'loc-d-full.png'));
    const aFullPath = await svgToPng(actualFull, path.join(tmpDir, 'loc-a-full.png'));

    const dModPath = path.join(tmpDir, 'loc-d-mod.png');
    await cropImage(dFullPath, { output: dModPath, band: { y1: 160, y2: 320 } });

    const aModPath = path.join(tmpDir, 'loc-a-mod.png');
    const aPrevPath = path.join(tmpDir, 'loc-a-prev.png');
    const locRes = await locateAndCrop(dModPath, aFullPath, {
      output: aModPath,
      axis: 'y',
      preview: aPrevPath,
    });

    // Exact 0px error: 160 + 34 = 194
    expect(locRes.match.x).toBe(0);
    expect(locRes.match.y).toBe(194);
    expect(locRes.match.score).toBeGreaterThan(0.75);
    expect(fs.existsSync(aPrevPath)).toBe(true);

    // Diff the cropped modules: should isolate ONLY the color mismatch + title shift
    const diffRes = await compareImages(dModPath, aModPath, {
      mode: 'overlay',
      output: path.join(tmpDir, 'loc-diff.png'),
    });
    expect(diffRes.matchRate).toBeGreaterThan(90);
    expect(diffRes.colorDiffPixels).toBeGreaterThan(2000);
  });

  it('locate --axis y preserves real horizontal margin-left bugs and auto-normalizes mismatched widths', async () => {
    // Design band: 400px wide, card starts at x=20
    const designBand = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120">
        <rect width="400" height="120" fill="#ffffff"/>
        <rect x="20" y="20" width="200" height="80" fill="#0f172a"/>
      </svg>`,
      path.join(tmpDir, 'margin-d.png')
    );

    // Actual full page: 600px wide (1.5x wider, like rpx phone scaling), card shifted right by extra margin (x=54 instead of 30)
    const actualFull = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450">
        <rect width="600" height="450" fill="#ffffff"/>
        <rect x="54" y="180" width="300" height="120" fill="#0f172a"/>
      </svg>`,
      path.join(tmpDir, 'margin-a.png')
    );

    const aCropped = path.join(tmpDir, 'margin-a-crop.png');
    const loc = await locateAndCrop(designBand, actualFull, {
      output: aCropped,
      axis: 'y',
    });

    expect(loc.scaleApplied).toBeCloseTo(400 / 600, 3);
    expect(loc.match.x).toBe(0); // Locked X=0 so horizontal margin shift is NOT hidden!
    expect(loc.warnings.some((w) => w.includes('Width'))).toBe(true);

    // High-res preservation: cropped actual keeps native 600px width instead of being downsampled to 400px
    const croppedMeta = await sharp(aCropped).metadata();
    expect(croppedMeta.width).toBe(600);
    expect(croppedMeta.height).toBe(180);
    expect(loc.sourceCropRect?.width).toBe(600);

    const diff = await compareImages(designBand, aCropped, {
      mode: 'overlay',
      output: path.join(tmpDir, 'margin-diff.png'),
    });
    // The horizontal shift MUST be detected at full 600px resolution!
    expect(diff.width).toBe(600);
    expect(diff.diffPixels).toBeGreaterThan(2500);
  });

  it('warns on ambiguous repeated cards and disambiguates with --search-rect', async () => {
    const cardSvg = (y: number) => `
      <rect x="20" y="${y}" width="320" height="90" rx="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="36" y="${y + 18}" width="120" height="16" fill="#0f172a"/>
      <rect x="36" y="${y + 46}" width="200" height="14" fill="#64748b"/>
    `;
    const listFull = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="420">
        <rect width="360" height="420" fill="#f1f5f9"/>
        ${cardSvg(30)}
        ${cardSvg(220)}
      </svg>`,
      path.join(tmpDir, 'dup-full.png')
    );
    const cardTpl = path.join(tmpDir, 'dup-tpl.png');
    await cropImage(listFull, { output: cardTpl, band: { y1: 20, y2: 130 } });

    const ambig = await locateAndCrop(cardTpl, listFull, {
      output: path.join(tmpDir, 'dup-out1.png'),
      axis: 'y',
    });
    expect(ambig.warnings.some((w) => w.includes('Ambiguous match'))).toBe(true);
    expect(ambig.runnerUp).toBeDefined();

    // Target specifically the 2nd card using searchRect
    const targeted = await locateAndCrop(cardTpl, listFull, {
      output: path.join(tmpDir, 'dup-out2.png'),
      axis: 'y',
      searchRect: { x: 0, y: 180, width: 360, height: 180 },
    });
    expect(targeted.match.y).toBe(210);
    expect(targeted.warnings.some((w) => w.includes('Ambiguous match'))).toBe(false);
  });

  it('compareImages --ignore-rect masks on-canvas design annotations cleanly', async () => {
    const designAnnotated = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200">
        <rect width="300" height="200" fill="#ffffff"/>
        <rect x="30" y="30" width="120" height="40" fill="#0f172a"/>
        <!-- On-canvas red annotation bubble -->
        <circle cx="250" cy="40" r="18" fill="#ef4444"/>
      </svg>`,
      path.join(tmpDir, 'ann-d.png')
    );
    const actualClean = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200">
        <rect width="300" height="200" fill="#ffffff"/>
        <rect x="30" y="30" width="120" height="40" fill="#0f172a"/>
      </svg>`,
      path.join(tmpDir, 'ann-a.png')
    );

    const masked = await compareImages(designAnnotated, actualClean, {
      mode: 'overlay',
      output: path.join(tmpDir, 'ann-diff.png'),
      ignoreRects: [{ x: 225, y: 15, width: 50, height: 50 }],
    });

    expect(masked.ignoredPixels).toBe(2500);
    expect(masked.diffPixels).toBe(0);
    expect(masked.matchRate).toBe(100);
  });

  it('inspectImage distinguishes 1200x2600 portrait mobile vs 1200x800 landscape desktop', async () => {
    const portrait = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="2600"><rect width="1200" height="2600" fill="#ffffff"/></svg>`,
      path.join(tmpDir, 'p1200.png')
    );
    const landscape = await svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#ffffff"/></svg>`,
      path.join(tmpDir, 'l1200.png')
    );

    const pInfo = await inspectImage(portrait);
    const p1x = pInfo.suggestedViewports.find((v) => v.dpr === 1);
    const p3x = pInfo.suggestedViewports.find((v) => v.dpr === 3);
    expect(p1x?.likely).toBe(false);
    expect(p3x?.likely).toBe(true);
    expect(p3x?.width).toBe(400);

    const lInfo = await inspectImage(landscape);
    const l1x = lInfo.suggestedViewports.find((v) => v.dpr === 1);
    expect(l1x?.likely).toBe(true);
    expect(l1x?.width).toBe(1200);
  });
});
