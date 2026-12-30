import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { colorDelta, isAntiAliased } from './color-diff.js';
import { alignImages, rgbToLuma } from './image-loader.js';
import {
  buildAnnotationSvg,
  detectDiffRegions,
  estimateRegionShifts,
  PIXEL_ACTUAL_ONLY,
  PIXEL_COLOR_DIFF,
  PIXEL_DESIGN_ONLY,
  PIXEL_MATCH,
} from './region-detector.js';
import type {
  DiffGate,
  DiffOptions,
  DiffOutputs,
  DiffRegion,
  DiffResult,
  OverlayMode,
  ThemePolarity,
} from './types.js';

const LOSSLESS_PNG_OPTS = {
  compressionLevel: 6,
  adaptiveFiltering: true,
  palette: false,
} as const;

function clampByte(v: number): number {
  if (v < 0) return 0;
  if (v > 255) return 255;
  return Math.round(v);
}

/**
 * Builds a 2D integral image (summed-area table) over pixel luminance [0, 1]
 * so any local window average can be queried in O(1).
 */
function buildLumaIntegralImage(
  rgba: Uint8Array,
  width: number,
  height: number
): Float64Array {
  const stride = width + 1;
  const sat = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = y * width;
    const satRow = (y + 1) * stride;
    const prevSatRow = y * stride;

    for (let x = 0; x < width; x++) {
      const idx = (rowOff + x) * 4;
      const luma = rgbToLuma(
        rgba[idx] ?? 0,
        rgba[idx + 1] ?? 0,
        rgba[idx + 2] ?? 0
      );
      rowSum += luma;
      sat[satRow + x + 1] = rowSum + (sat[prevSatRow + x + 1] ?? 0);
    }
  }

  return sat;
}

function queryLocalMean(
  sat: Float64Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number
): number {
  const stride = width + 1;
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(width - 1, x + radius);
  const y1 = Math.min(height - 1, y + radius);

  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  const sum =
    (sat[(y1 + 1) * stride + (x1 + 1)] ?? 0) -
    (sat[y0 * stride + (x1 + 1)] ?? 0) -
    (sat[(y1 + 1) * stride + x0] ?? 0) +
    (sat[y0 * stride + x0] ?? 0);

  return sum / area;
}

function resolveOutputPaths(
  output: string | undefined,
  mode: OverlayMode
): DiffOutputs {
  if (mode === 'all') {
    const rawOut = output ?? './ui-align-output';
    const ext = path.extname(rawOut).toLowerCase();
    if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
      const dir = path.dirname(rawOut);
      const stem = path.basename(rawOut, ext);
      return {
        overlay: path.resolve(dir, `${stem}-overlay.png`),
        blend: path.resolve(dir, `${stem}-blend.png`),
        diffOnly: path.resolve(dir, `${stem}-diff-only.png`),
        sideBySide: path.resolve(dir, `${stem}-side-by-side.png`),
        annotated: path.resolve(dir, `${stem}-annotated.png`),
      };
    }
    const outDir = path.resolve(rawOut);
    return {
      overlay: path.join(outDir, 'overlay.png'),
      blend: path.join(outDir, 'blend.png'),
      diffOnly: path.join(outDir, 'diff-only.png'),
      sideBySide: path.join(outDir, 'side-by-side.png'),
      annotated: path.join(outDir, 'annotated.png'),
    };
  }

  const singlePath = path.resolve(output ?? `./ui-align-${mode}.png`);
  switch (mode) {
    case 'overlay':
      return { overlay: singlePath };
    case 'blend':
      return { blend: singlePath };
    case 'diff-only':
      return { diffOnly: singlePath };
    case 'side-by-side':
      return { sideBySide: singlePath };
    case 'annotated':
      return { annotated: singlePath };
  }
}

function buildLegendBarSvg(
  width: number,
  matchRate: number,
  regionCount: number,
  title?: string,
  gate?: DiffGate
): { svg: Buffer; height: number } {
  const safeTitle = (title ?? 'ui-align Red-Blue Diff')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const gateLabelRaw = gate
    ? gate.passed
      ? 'PASS'
      : gate.actualMatch < gate.minMatch
        ? `FAIL (<${gate.minMatch}%)`
        : `FAIL (SHIFT>${gate.maxShift}px)`
    : '';
  const gateLabel = gateLabelRaw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const gateLabelPlainLen = gateLabelRaw.length;
  const gateColor = gate?.passed ? '#16a34a' : '#dc2626';
  const stats = `Match: ${matchRate.toFixed(2)}% | Regions: ${regionCount}${gateLabel ? ` | ${gateLabel}` : ''}`;

  // Use a clean 2-row header on narrower widths (< 860px) so text never collides
  if (width < 860) {
    const barHeight = 58;
    const statsColor = gate ? (gate.passed ? '#86efac' : '#fca5a5') : '#cbd5e1';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${barHeight}" viewBox="0 0 ${width} ${barHeight}">
      <rect x="0" y="0" width="${width}" height="${barHeight}" fill="#0f172a" />
      <text x="14" y="22" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="13" font-weight="700">${safeTitle}</text>
      <text x="${width - 14}" y="22" text-anchor="end" fill="${statsColor}" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${stats}</text>
      <circle cx="20" cy="43" r="5" fill="#ef2828" />
      <text x="30" y="47" fill="#fca5a5" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">Red = Design</text>
      <circle cx="132" cy="43" r="5" fill="#2563eb" />
      <text x="142" y="47" fill="#93c5fd" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">Blue = Actual</text>
      <circle cx="242" cy="43" r="5" fill="#a855f7" />
      <text x="252" y="47" fill="#d8b4fe" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">Purple = Color Diff</text>
    </svg>`;
    return { svg: Buffer.from(svg), height: barHeight };
  }

  const barHeight = 40;
  const legendStart = Math.max(250, Math.floor(width * 0.30));
  const badgeW = gate ? Math.max(54, gateLabelPlainLen * 7 + 16) : 0;
  const badgeX = width - 14 - badgeW;
  const statsRightX = gate ? badgeX - 10 : width - 16;
  const statsOnly = `Match: ${matchRate.toFixed(2)}% | Regions: ${regionCount}`;
  const badgeSvg = gate
    ? `<rect x="${badgeX}" y="10" width="${badgeW}" height="20" rx="4" fill="${gateColor}" />
       <text x="${badgeX + Math.floor(badgeW / 2)}" y="24" text-anchor="middle" fill="#ffffff" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${gateLabel}</text>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${barHeight}" viewBox="0 0 ${width} ${barHeight}">
    <rect x="0" y="0" width="${width}" height="${barHeight}" fill="#0f172a" />
    <text x="16" y="25" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="13" font-weight="700">${safeTitle}</text>
    <circle cx="${legendStart}" cy="20" r="6" fill="#ef2828" />
    <text x="${legendStart + 12}" y="24" fill="#fca5a5" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12">Red = Design</text>
    <circle cx="${legendStart + 124}" cy="20" r="6" fill="#2563eb" />
    <text x="${legendStart + 136}" y="24" fill="#93c5fd" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12">Blue = Actual</text>
    <circle cx="${legendStart + 248}" cy="20" r="6" fill="#a855f7" />
    <text x="${legendStart + 260}" y="24" fill="#d8b4fe" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12">Purple = Color Diff</text>
    <text x="${statsRightX}" y="24" text-anchor="end" fill="#cbd5e1" font-family="ui-monospace, monospace" font-size="12">${statsOnly}</text>
    ${badgeSvg}
  </svg>`;

  return { svg: Buffer.from(svg), height: barHeight };
}

async function saveRawPng(
  rgba: Uint8Array,
  width: number,
  height: number,
  outPath: string,
  options: {
    annotateRegions?: DiffRegion[];
    legend?: { matchRate: number; regionCount: number; title?: string; gate?: DiffGate };
  } = {}
): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });

  let base = sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    raw: { width, height, channels: 4 },
  });

  if (options.annotateRegions && options.annotateRegions.length > 0) {
    const annSvg = buildAnnotationSvg(width, height, options.annotateRegions);
    base = base.composite([{ input: annSvg, top: 0, left: 0 }]);
  }

  if (options.legend) {
    const renderedBase = await base.png(LOSSLESS_PNG_OPTS).toBuffer();
    const { svg, height: barH } = buildLegendBarSvg(
      width,
      options.legend.matchRate,
      options.legend.regionCount,
      options.legend.title,
      options.legend.gate
    );
    await sharp({
      create: {
        width,
        height: height + barH,
        channels: 4,
        background: { r: 15, g: 23, b: 42, alpha: 1 },
      },
    })
      .composite([
        { input: svg, top: 0, left: 0 },
        { input: renderedBase, top: barH, left: 0 },
      ])
      .png(LOSSLESS_PNG_OPTS)
      .toFile(outPath);
    return;
  }

  await base.png(LOSSLESS_PNG_OPTS).toFile(outPath);
}

async function saveSideBySidePng(
  design: Uint8Array,
  overlay: Uint8Array,
  actual: Uint8Array,
  width: number,
  height: number,
  outPath: string,
  meta: { matchRate: number; regionCount: number; gate?: DiffGate }
): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const gap = 8;
  const headerH = 34;
  const totalW = width * 3 + gap * 2;

  const { svg: legendSvg, height: legendH } = buildLegendBarSvg(
    totalW,
    meta.matchRate,
    meta.regionCount,
    'ui-align Side-by-Side Comparison',
    meta.gate
  );
  const totalH = height + headerH + legendH;

  const [designPng, overlayPng, actualPng] = await Promise.all([
    sharp(Buffer.from(design.buffer, design.byteOffset, design.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .png(LOSSLESS_PNG_OPTS)
      .toBuffer(),
    sharp(Buffer.from(overlay.buffer, overlay.byteOffset, overlay.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .png(LOSSLESS_PNG_OPTS)
      .toBuffer(),
    sharp(Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .png(LOSSLESS_PNG_OPTS)
      .toBuffer(),
  ]);

  const panelHeadersSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${headerH}" viewBox="0 0 ${totalW} ${headerH}">
      <rect x="0" y="0" width="${totalW}" height="${headerH}" fill="#1e293b" />
      <text x="${Math.floor(width / 2)}" y="22" text-anchor="middle" fill="#fca5a5" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" font-weight="700">1. Design (Red)</text>
      <text x="${width + gap + Math.floor(width / 2)}" y="22" text-anchor="middle" fill="#f8fafc" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" font-weight="700">2. Red-Blue Overlay</text>
      <text x="${(width + gap) * 2 + Math.floor(width / 2)}" y="22" text-anchor="middle" fill="#93c5fd" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" font-weight="700">3. Actual Screenshot (Blue)</text>
    </svg>`
  );

  await sharp({
    create: {
      width: totalW,
      height: totalH,
      channels: 4,
      background: { r: 30, g: 41, b: 59, alpha: 1 },
    },
  })
    .composite([
      { input: legendSvg, top: 0, left: 0 },
      { input: panelHeadersSvg, top: legendH, left: 0 },
      { input: designPng, top: legendH + headerH, left: 0 },
      { input: overlayPng, top: legendH + headerH, left: width + gap },
      { input: actualPng, top: legendH + headerH, left: (width + gap) * 2 },
    ])
    .png(LOSSLESS_PNG_OPTS)
    .toFile(outPath);
}

export async function compareImages(
  designPath: string,
  actualPath: string,
  options: DiffOptions = {}
): Promise<DiffResult> {
  const mode: OverlayMode = options.mode ?? 'all';
  const threshold = options.threshold ?? 0.1;
  const ignoreAA = options.ignoreAA ?? true;
  const includeLegend = options.legend ?? false;

  const aligned = await alignImages(designPath, actualPath, {
    fit: options.fit ?? 'auto',
    theme: options.theme ?? 'auto',
  });

  const { width, height, design, actual, theme, designBounds, actualBounds } =
    aligned;
  const totalPixels = width * height;
  const maxDelta = 35215 * threshold * threshold;

  const needOverlay =
    mode === 'all' ||
    mode === 'overlay' ||
    mode === 'side-by-side' ||
    mode === 'annotated';
  const needBlend = mode === 'all' || mode === 'blend';
  const needDiffOnly = mode === 'all' || mode === 'diff-only';

  const overlayBuf = needOverlay ? new Uint8Array(totalPixels * 4) : null;
  const blendBuf = needBlend ? new Uint8Array(totalPixels * 4) : null;
  const diffOnlyBuf = needDiffOnly ? new Uint8Array(totalPixels * 4) : null;
  const diffMap = new Uint8Array(totalPixels);

  // Build local-background integral images so inverted sub-regions
  // (e.g. white text inside a dark button on a light page) still map Design->Red, Actual->Blue
  const satDesign = buildLumaIntegralImage(design, width, height);
  const satActual = buildLumaIntegralImage(actual, width, height);
  const localRadius = 16;

  const ignoreRects = options.ignoreRects ?? [];
  const isIgnoredCoord = (x: number, y: number): boolean => {
    for (const r of ignoreRects) {
      if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) {
        return true;
      }
    }
    return false;
  };

  let ignoredPixels = 0;
  let diffPixels = 0;
  let designOnlyPixels = 0;
  let actualOnlyPixels = 0;
  let colorDiffPixels = 0;
  let aaIgnoredPixels = 0;

  const diffOnlyBg = theme === 'light' ? 255 : 15;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const pIdx = rowOffset + x;
      const idx = pIdx * 4;

      const dR = design[idx] ?? 0;
      const dG = design[idx + 1] ?? 0;
      const dB = design[idx + 2] ?? 0;

      const aR = actual[idx] ?? 0;
      const aG = actual[idx + 1] ?? 0;
      const aB = actual[idx + 2] ?? 0;

      const lumaD = rgbToLuma(dR, dG, dB);
      const lumaA = rgbToLuma(aR, aG, aB);

      // 1. Classic full-image Red-Blue Blend buffer (Multiply on light, Screen on dark)
      if (blendBuf) {
        const lD255 = lumaD * 255;
        const lA255 = lumaA * 255;
        if (theme === 'light') {
          // Design tinted Red: (255, lD, lD); Actual tinted Blue: (lA, lA, 255)
          // Multiply = (lA, lD * lA / 255, lD)
          blendBuf[idx] = clampByte(lA255);
          blendBuf[idx + 1] = clampByte((lD255 * lA255) / 255);
          blendBuf[idx + 2] = clampByte(lD255);
          blendBuf[idx + 3] = 255;
        } else {
          // Dark mode additive screen: Design -> Red, Actual -> Blue
          blendBuf[idx] = clampByte(lD255);
          blendBuf[idx + 1] = clampByte(Math.min(lD255, lA255) * 0.45);
          blendBuf[idx + 2] = clampByte(lA255);
          blendBuf[idx + 3] = 255;
        }
      }

      // 2. Skip explicitly masked regions (--ignore-rect, e.g. on-canvas annotations or live widgets)
      if (ignoreRects.length > 0 && isIgnoredCoord(x, y)) {
        ignoredPixels++;
        diffMap[pIdx] = PIXEL_MATCH;
        const stripe = ((x + y) % 8) < 2;
        const maskGray = theme === 'light' ? (stripe ? 203 : 226) : (stripe ? 51 : 34);
        if (overlayBuf) {
          overlayBuf[idx] = maskGray;
          overlayBuf[idx + 1] = maskGray;
          overlayBuf[idx + 2] = maskGray;
          overlayBuf[idx + 3] = 255;
        }
        if (diffOnlyBuf) {
          diffOnlyBuf[idx] = maskGray;
          diffOnlyBuf[idx + 1] = maskGray;
          diffOnlyBuf[idx + 2] = maskGray;
          diffOnlyBuf[idx + 3] = 255;
        }
        continue;
      }

      // 3. Check bounds overflow first (when canvas was top-left padded due to size mismatch)
      const inDesign = x < designBounds.width && y < designBounds.height;
      const inActual = x < actualBounds.width && y < actualBounds.height;

      const delta = colorDelta(design, actual, idx, idx, false);
      const absDelta = Math.abs(delta);

      let isDiff = false;
      if (inDesign !== inActual) {
        isDiff = true;
      } else if (absDelta > maxDelta) {
        if (
          ignoreAA &&
          (isAntiAliased(design, x, y, width, height, actual) ||
            isAntiAliased(actual, x, y, width, height, design))
        ) {
          aaIgnoredPixels++;
          isDiff = false;
        } else {
          isDiff = true;
        }
      }

      if (!isDiff) {
        diffMap[pIdx] = PIXEL_MATCH;

        if (overlayBuf) {
          // Softened neutral grayscale preserves UI context while making Red/Blue pop
          const avgGray = ((lumaD + lumaA) * 0.5) * 255;
          const anchor = theme === 'light' ? 248 : 22;
          const muted = clampByte(avgGray * 0.55 + anchor * 0.45);
          overlayBuf[idx] = muted;
          overlayBuf[idx + 1] = muted;
          overlayBuf[idx + 2] = muted;
          overlayBuf[idx + 3] = 255;
        }

        if (diffOnlyBuf) {
          diffOnlyBuf[idx] = diffOnlyBg;
          diffOnlyBuf[idx + 1] = diffOnlyBg;
          diffOnlyBuf[idx + 2] = diffOnlyBg;
          diffOnlyBuf[idx + 3] = 255;
        }
        continue;
      }

      // 3. Classify mismatched pixel into Design-only (Red), Actual-only (Blue), or Color-Diff (Purple)
      diffPixels++;

      let pixelClass: number;
      let outR: number;
      let outG: number;
      let outB: number;

      if (inDesign && !inActual) {
        pixelClass = PIXEL_DESIGN_ONLY;
        designOnlyPixels++;
        outR = 239;
        outG = 40;
        outB = 40;
      } else if (!inDesign && inActual) {
        pixelClass = PIXEL_ACTUAL_ONLY;
        actualOnlyPixels++;
        outR = 37;
        outG = 99;
        outB = 235;
      } else {
        const localMeanD = queryLocalMean(
          satDesign,
          width,
          height,
          x,
          y,
          localRadius
        );
        const localMeanA = queryLocalMean(
          satActual,
          width,
          height,
          x,
          y,
          localRadius
        );
        const sharedLocalBg = (localMeanD + localMeanA) * 0.5;

        let localPolarity: ThemePolarity = theme;
        if (theme === 'light' && sharedLocalBg < 0.42) {
          localPolarity = 'dark';
        } else if (theme === 'dark' && sharedLocalBg > 0.58) {
          localPolarity = 'light';
        }

        const inkD = localPolarity === 'light' ? 1 - lumaD : lumaD;
        const inkA = localPolarity === 'light' ? 1 - lumaA : lumaA;
        const inkDiff = inkD - inkA;

        // Intensity boost ensures even subtle borders/text remain vivid
        const strength = Math.min(1, Math.max(0.55, Math.abs(inkDiff) * 1.4 + 0.35));

        if (inkDiff > 0.08) {
          // Stronger foreground in Design -> RED
          pixelClass = PIXEL_DESIGN_ONLY;
          designOnlyPixels++;
          if (theme === 'light') {
            outR = clampByte(255 - (255 - 239) * strength);
            outG = clampByte(255 - (255 - 38) * strength);
            outB = clampByte(255 - (255 - 38) * strength);
          } else {
            outR = clampByte(40 + 215 * strength);
            outG = clampByte(25 + 20 * (1 - strength));
            outB = clampByte(25 + 20 * (1 - strength));
          }
        } else if (inkDiff < -0.08) {
          // Stronger foreground in Actual -> BLUE
          pixelClass = PIXEL_ACTUAL_ONLY;
          actualOnlyPixels++;
          if (theme === 'light') {
            outR = clampByte(255 - (255 - 37) * strength);
            outG = clampByte(255 - (255 - 99) * strength);
            outB = clampByte(255 - (255 - 235) * strength);
          } else {
            outR = clampByte(25 + 25 * (1 - strength));
            outG = clampByte(60 + 55 * strength);
            outB = clampByte(80 + 175 * strength);
          }
        } else {
          // Same foreground luminance, different hue/saturation -> PURPLE (Red + Blue)
          pixelClass = PIXEL_COLOR_DIFF;
          colorDiffPixels++;
          outR = 168;
          outG = 85;
          outB = 247;
        }
      }

      diffMap[pIdx] = pixelClass;

      if (overlayBuf) {
        overlayBuf[idx] = outR;
        overlayBuf[idx + 1] = outG;
        overlayBuf[idx + 2] = outB;
        overlayBuf[idx + 3] = 255;
      }

      if (diffOnlyBuf) {
        diffOnlyBuf[idx] = outR;
        diffOnlyBuf[idx + 1] = outG;
        diffOnlyBuf[idx + 2] = outB;
        diffOnlyBuf[idx + 3] = 255;
      }
    }
  }

  const comparedPixels = Math.max(0, totalPixels - ignoredPixels);
  const diffRatio = comparedPixels > 0 ? diffPixels / comparedPixels : 0;
  const matchRate = Number(((1 - diffRatio) * 100).toFixed(4));
  const rawRegions = detectDiffRegions(diffMap, width, height, {
    maxRegions: options.maxRegions ?? 20,
  });
  const regions = estimateRegionShifts(rawRegions, design, actual, width, height);

  const minMatch = options.minMatch ?? 90;
  const maxShift = options.maxShift ?? 3;
  const gateReasons: string[] = [];
  let maxObservedShift = 0;

  if (matchRate < minMatch) {
    gateReasons.push(
      `Match rate ${matchRate.toFixed(2)}% is below target ${minMatch}%`
    );
  }

  for (const r of regions) {
    if (r.shift && r.shift.confidence >= 0.12) {
      const mag = Math.max(Math.abs(r.shift.dx), Math.abs(r.shift.dy));
      if (mag > maxObservedShift) {
        maxObservedShift = mag;
      }
      if (mag > maxShift) {
        const dxStr = `${r.shift.dx >= 0 ? '+' : ''}${r.shift.dx}`;
        const dyStr = `${r.shift.dy >= 0 ? '+' : ''}${r.shift.dy}`;
        gateReasons.push(
          `Region #${r.id} [${r.x},${r.y},${r.width}x${r.height}] shifted (${dxStr}px, ${dyStr}px), exceeding max ${maxShift}px`
        );
      }
    }
  }

  const gate: DiffGate = {
    passed: gateReasons.length === 0,
    minMatch,
    maxShift,
    actualMatch: matchRate,
    maxObservedShift,
    reasons: gateReasons,
  };

  const outputs = resolveOutputPaths(options.output, mode);
  const saveJobs: Promise<void>[] = [];

  const legendMeta = includeLegend
    ? { matchRate, regionCount: regions.length, gate }
    : undefined;

  if (outputs.overlay && overlayBuf) {
    saveJobs.push(
      saveRawPng(overlayBuf, width, height, outputs.overlay, {
        legend: legendMeta
          ? { ...legendMeta, title: 'ui-align Overlay (Red=Design, Blue=Actual)' }
          : undefined,
      })
    );
  }

  if (outputs.blend && blendBuf) {
    saveJobs.push(
      saveRawPng(blendBuf, width, height, outputs.blend, {
        legend: legendMeta
          ? { ...legendMeta, title: 'ui-align Classic Blend (Red=Design, Blue=Actual)' }
          : undefined,
      })
    );
  }

  if (outputs.diffOnly && diffOnlyBuf) {
    saveJobs.push(
      saveRawPng(diffOnlyBuf, width, height, outputs.diffOnly, {
        legend: legendMeta
          ? { ...legendMeta, title: 'ui-align Diff-Only Mask' }
          : undefined,
      })
    );
  }

  if (outputs.annotated && overlayBuf) {
    saveJobs.push(
      saveRawPng(overlayBuf, width, height, outputs.annotated, {
        annotateRegions: regions,
        legend: {
          matchRate,
          regionCount: regions.length,
          title: 'ui-align Annotated Regions',
          gate,
        },
      })
    );
  }

  if (outputs.sideBySide && overlayBuf) {
    saveJobs.push(
      saveSideBySidePng(design, overlayBuf, actual, width, height, outputs.sideBySide, {
        matchRate,
        regionCount: regions.length,
        gate,
      })
    );
  }

  await Promise.all(saveJobs);

  return {
    width,
    height,
    designOriginal: aligned.designOriginal,
    actualOriginal: aligned.actualOriginal,
    totalPixels,
    ignoredPixels,
    diffPixels,
    designOnlyPixels,
    actualOnlyPixels,
    colorDiffPixels,
    aaIgnoredPixels,
    diffRatio: Number(diffRatio.toFixed(6)),
    matchRate,
    gate,
    theme,
    warnings: aligned.warnings,
    regions,
    outputs,
  };
}
