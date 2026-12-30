import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { renderCropPreview, type Rect } from './cropper.js';
import { rgbToLuma } from './image-loader.js';

export type LocateAxis = 'both' | 'y' | 'x';

export interface LocateOptions {
  output: string;
  axis?: LocateAxis;
  searchRect?: Rect;
  scale?: number;
  designDpr?: number;
  actualDpr?: number;
  designWidth?: number;
  pad?: number;
  preview?: string;
}

export interface LocateMatch {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

export interface LocateResult {
  template: string;
  target: string;
  output: string;
  axis: LocateAxis;
  templateDimensions: { width: number; height: number };
  targetOriginalDimensions: { width: number; height: number };
  targetScaledDimensions: { width: number; height: number };
  scaleApplied: number;
  match: LocateMatch;
  /** Crop rectangle in native high-resolution target coordinates (preserved without downsampling when target is sharper than template) */
  sourceCropRect?: Rect;
  runnerUp?: LocateMatch;
  warnings: string[];
  preview?: string;
}

/**
 * Extracts a color-invariant feature map combining normalized luminance (0.55)
 * and Sobel edge magnitude (0.45) so template matching stays accurate even when
 * colors or fills differ between design and implementation.
 */
function buildFeatureMap(
  rgba: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const n = width * height;
  const luma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    luma[i] = rgbToLuma(
      rgba[idx] ?? 0,
      rgba[idx + 1] ?? 0,
      rgba[idx + 2] ?? 0
    );
  }

  const feat = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;

      const tl = luma[ym * width + xm] ?? 0;
      const tc = luma[ym * width + x] ?? 0;
      const tr = luma[ym * width + xp] ?? 0;
      const ml = luma[rowOff + xm] ?? 0;
      const mr = luma[rowOff + xp] ?? 0;
      const bl = luma[yp * width + xm] ?? 0;
      const bc = luma[yp * width + x] ?? 0;
      const br = luma[yp * width + xp] ?? 0;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const edge = Math.min(1, Math.hypot(gx, gy) * 0.5);

      feat[rowOff + x] = (luma[rowOff + x] ?? 0) * 0.55 + edge * 0.45;
    }
  }

  return feat;
}

function downsampleFeature(
  src: Float32Array,
  w: number,
  h: number,
  factor: number
): { data: Float32Array; width: number; height: number } {
  if (factor <= 1) return { data: src, width: w, height: h };
  const nw = Math.max(1, Math.floor(w / factor));
  const nh = Math.max(1, Math.floor(h / factor));
  const out = new Float32Array(nw * nh);

  for (let y = 0; y < nh; y++) {
    const sy0 = y * factor;
    const sy1 = Math.min(h, sy0 + factor);
    for (let x = 0; x < nw; x++) {
      const sx0 = x * factor;
      const sx1 = Math.min(w, sx0 + factor);
      let sum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        const row = sy * w;
        for (let sx = sx0; sx < sx1; sx++) {
          sum += src[row + sx] ?? 0;
          count++;
        }
      }
      out[y * nw + x] = count > 0 ? sum / count : 0;
    }
  }

  return { data: out, width: nw, height: nh };
}

function prepareTemplateStats(tpl: Float32Array): {
  zeroMean: Float32Array;
  norm: number;
} {
  let sum = 0;
  for (let i = 0; i < tpl.length; i++) sum += tpl[i] ?? 0;
  const mean = tpl.length > 0 ? sum / tpl.length : 0;

  const zeroMean = new Float32Array(tpl.length);
  let sq = 0;
  for (let i = 0; i < tpl.length; i++) {
    const v = (tpl[i] ?? 0) - mean;
    zeroMean[i] = v;
    sq += v * v;
  }
  return { zeroMean, norm: Math.sqrt(sq) };
}

function computeZnccAt(
  hay: Float32Array,
  hW: number,
  tplZeroMean: Float32Array,
  tplNorm: number,
  tW: number,
  tH: number,
  ox: number,
  oy: number,
  stride = 1
): number {
  if (tplNorm < 1e-6) return 0;

  let hSum = 0;
  let count = 0;
  for (let y = 0; y < tH; y += stride) {
    const hRow = (oy + y) * hW + ox;
    for (let x = 0; x < tW; x += stride) {
      hSum += hay[hRow + x] ?? 0;
      count++;
    }
  }
  const hMean = count > 0 ? hSum / count : 0;

  let dot = 0;
  let hSq = 0;
  let tSq = 0;
  for (let y = 0; y < tH; y += stride) {
    const hRow = (oy + y) * hW + ox;
    const tRow = y * tW;
    for (let x = 0; x < tW; x += stride) {
      const hv = (hay[hRow + x] ?? 0) - hMean;
      const tv = tplZeroMean[tRow + x] ?? 0;
      dot += hv * tv;
      hSq += hv * hv;
      if (stride > 1) tSq += tv * tv;
    }
  }

  const denom =
    Math.sqrt(hSq) * (stride > 1 ? Math.sqrt(tSq) : tplNorm);
  if (denom < 1e-6) return 0;
  return dot / denom;
}

interface Candidate {
  x: number;
  y: number;
  score: number;
}

function pickDistinctPeaks(
  candidates: Candidate[],
  minDist: number,
  maxCount: number
): Candidate[] {
  candidates.sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  for (const c of candidates) {
    const tooClose = picked.some(
      (p) => Math.hypot(p.x - c.x, p.y - c.y) < minDist
    );
    if (!tooClose) {
      picked.push(c);
      if (picked.length >= maxCount) break;
    }
  }
  return picked;
}

export async function locateAndCrop(
  templatePath: string,
  targetPath: string,
  options: LocateOptions
): Promise<LocateResult> {
  const absTpl = path.resolve(templatePath);
  const absTarget = path.resolve(targetPath);
  const absOut = path.resolve(options.output);
  const axis: LocateAxis = options.axis ?? 'both';
  const warnings: string[] = [];

  const tplMeta = await sharp(absTpl).rotate().metadata();
  const tgtMeta = await sharp(absTarget).rotate().metadata();
  if (!tplMeta.width || !tplMeta.height) {
    throw new Error(`Invalid template image: ${templatePath}`);
  }
  if (!tgtMeta.width || !tgtMeta.height) {
    throw new Error(`Invalid target image: ${targetPath}`);
  }

  const tW = tplMeta.width;
  const tH = tplMeta.height;
  const origW = tgtMeta.width;
  const origH = tgtMeta.height;

  // Determine proportional scale to apply to target before matching
  let scaleApplied = 1;
  if (options.scale !== undefined) {
    scaleApplied = options.scale;
  } else if (options.designDpr && options.actualDpr) {
    scaleApplied = options.designDpr / options.actualDpr;
  } else if (options.designWidth) {
    scaleApplied = options.designWidth / origW;
  } else if (axis === 'y' && origW !== tW) {
    scaleApplied = tW / origW;
    const inv = origW / tW;
    const cleanDpr =
      Math.abs(scaleApplied - Math.round(scaleApplied)) < 0.02 ||
      Math.abs(inv - Math.round(inv)) < 0.02;
    if (cleanDpr) {
      warnings.push(
        `Width/DPR difference detected (design band=${tW}px, actual=${origW}px, scale=${scaleApplied.toFixed(3)}x). ` +
          `Proportionally normalized actual width before Y-axis band matching.`
      );
    } else {
      warnings.push(
        `Width difference detected (design band=${tW}px, actual=${origW}px, scale=${scaleApplied.toFixed(3)}x). ` +
          `Proportionally normalized actual width for rpx-style matching; if the page mixes fixed px with rpx, consider capturing at matching logical width or using 2D component locate (--axis both).`
      );
    }
  }

  const scaledW = Math.max(1, Math.round(origW * scaleApplied));
  const scaledH = Math.max(1, Math.round(origH * scaleApplied));

  if (tW > scaledW || tH > scaledH) {
    throw new Error(
      `Template (${tW}x${tH}) is larger than target (${scaledW}x${scaledH}, original ${origW}x${origH}). ` +
        `Check DPR/width scaling (--design-width / --design-dpr & --actual-dpr / --scale) or verify you passed <template> <target> in the right order.`
    );
  }

  let targetPipeline = sharp(absTarget).rotate();
  if (scaledW !== origW || scaledH !== origH) {
    targetPipeline = targetPipeline.resize(scaledW, scaledH, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    });
  }

  const [tplRaw, tgtPngBuf] = await Promise.all([
    sharp(absTpl).rotate().ensureAlpha().raw().toBuffer(),
    targetPipeline.png().toBuffer(),
  ]);
  const tgtRaw = await sharp(tgtPngBuf).ensureAlpha().raw().toBuffer();

  const tplFeat = buildFeatureMap(
    new Uint8Array(tplRaw.buffer, tplRaw.byteOffset, tplRaw.byteLength),
    tW,
    tH
  );
  const hayFeat = buildFeatureMap(
    new Uint8Array(tgtRaw.buffer, tgtRaw.byteOffset, tgtRaw.byteLength),
    scaledW,
    scaledH
  );

  // Compute valid search bounds in scaled target coordinates
  let minX = 0;
  let maxX = scaledW - tW;
  let minY = 0;
  let maxY = scaledH - tH;

  if (options.searchRect) {
    const sx = Math.round(options.searchRect.x * scaleApplied);
    const sy = Math.round(options.searchRect.y * scaleApplied);
    const sw = Math.round(options.searchRect.width * scaleApplied);
    const sh = Math.round(options.searchRect.height * scaleApplied);

    minX = Math.max(0, Math.min(scaledW - tW, sx));
    maxX = Math.max(minX, Math.min(scaledW - tW, sx + sw - tW));
    minY = Math.max(0, Math.min(scaledH - tH, sy));
    maxY = Math.max(minY, Math.min(scaledH - tH, sy + sh - tH));
  }

  if (axis === 'y') {
    maxX = minX;
  } else if (axis === 'x') {
    maxY = minY;
  }

  // Level 1: Coarse pyramid search
  const minDim = Math.min(tW, tH);
  const coarseFactor =
    minDim >= 192 ? 8 : minDim >= 96 ? 4 : minDim >= 48 ? 2 : 1;

  const tplC = downsampleFeature(tplFeat, tW, tH, coarseFactor);
  const hayC = downsampleFeature(hayFeat, scaledW, scaledH, coarseFactor);
  const tplCStats = prepareTemplateStats(tplC.data);

  const cMinX = Math.floor(minX / coarseFactor);
  const cMaxX = Math.min(hayC.width - tplC.width, Math.ceil(maxX / coarseFactor));
  const cMinY = Math.floor(minY / coarseFactor);
  const cMaxY = Math.min(hayC.height - tplC.height, Math.ceil(maxY / coarseFactor));

  const coarseCandidates: Candidate[] = [];
  for (let cy = cMinY; cy <= cMaxY; cy++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const score = computeZnccAt(
        hayC.data,
        hayC.width,
        tplCStats.zeroMean,
        tplCStats.norm,
        tplC.width,
        tplC.height,
        cx,
        cy
      );
      coarseCandidates.push({
        x: Math.min(maxX, Math.max(minX, cx * coarseFactor)),
        y: Math.min(maxY, Math.max(minY, cy * coarseFactor)),
        score,
      });
    }
  }

  const separationPx = Math.max(16, Math.floor(minDim * 0.45));
  const topPeaks = pickDistinctPeaks(coarseCandidates, separationPx, 6);

  // Level 2: Mid refinement (2x if coarseFactor > 2)
  let midPeaks = topPeaks;
  if (coarseFactor > 2) {
    const midFactor = 2;
    const tplM = downsampleFeature(tplFeat, tW, tH, midFactor);
    const hayM = downsampleFeature(hayFeat, scaledW, scaledH, midFactor);
    const tplMStats = prepareTemplateStats(tplM.data);
    const radius = Math.ceil(coarseFactor / midFactor) + 2;

    const refinedMid: Candidate[] = [];
    for (const peak of topPeaks) {
      const cx0 = Math.round(peak.x / midFactor);
      const cy0 = Math.round(peak.y / midFactor);
      const rx0 = Math.max(Math.floor(minX / midFactor), cx0 - radius);
      const rx1 = Math.min(
        hayM.width - tplM.width,
        Math.ceil(maxX / midFactor),
        cx0 + radius
      );
      const ry0 = Math.max(Math.floor(minY / midFactor), cy0 - radius);
      const ry1 = Math.min(
        hayM.height - tplM.height,
        Math.ceil(maxY / midFactor),
        cy0 + radius
      );

      let best: Candidate = { x: peak.x, y: peak.y, score: -Infinity };
      for (let my = ry0; my <= ry1; my++) {
        for (let mx = rx0; mx <= rx1; mx++) {
          const score = computeZnccAt(
            hayM.data,
            hayM.width,
            tplMStats.zeroMean,
            tplMStats.norm,
            tplM.width,
            tplM.height,
            mx,
            my
          );
          if (score > best.score) {
            best = {
              x: Math.min(maxX, Math.max(minX, mx * midFactor)),
              y: Math.min(maxY, Math.max(minY, my * midFactor)),
              score,
            };
          }
        }
      }
      refinedMid.push(best);
    }
    midPeaks = pickDistinctPeaks(refinedMid, separationPx, 4);
  }

  // Level 3: Exact 1px full-resolution refinement around top candidates
  const tplFullStats = prepareTemplateStats(tplFeat);
  const fineRadius = coarseFactor === 1 ? 0 : 4;
  const fineStride = tW * tH > 400_000 ? 2 : 1;

  const finalCandidates: Candidate[] = [];
  for (const peak of midPeaks) {
    const rx0 = Math.max(minX, peak.x - fineRadius);
    const rx1 = Math.min(maxX, peak.x + fineRadius);
    const ry0 = Math.max(minY, peak.y - fineRadius);
    const ry1 = Math.min(maxY, peak.y + fineRadius);

    let best: Candidate = { x: peak.x, y: peak.y, score: -Infinity };
    for (let fy = ry0; fy <= ry1; fy++) {
      for (let fx = rx0; fx <= rx1; fx++) {
        const score = computeZnccAt(
          hayFeat,
          scaledW,
          tplFullStats.zeroMean,
          tplFullStats.norm,
          tW,
          tH,
          fx,
          fy,
          fineStride
        );
        if (score > best.score) {
          best = { x: fx, y: fy, score };
        }
      }
    }
    finalCandidates.push(best);
  }

  const ranked = pickDistinctPeaks(finalCandidates, separationPx, 2);
  const best = ranked[0] ?? { x: minX, y: minY, score: 0 };
  const runnerUpCand = ranked[1];

  const pad = Math.max(0, Math.round(options.pad ?? 0));
  const cropX = Math.max(0, best.x - pad);
  const cropY = Math.max(0, best.y - pad);
  const cropW = Math.min(scaledW - cropX, tW + pad * 2);
  const cropH = Math.min(scaledH - cropY, tH + pad * 2);

  const match: LocateMatch = {
    x: cropX,
    y: cropY,
    width: cropW,
    height: cropH,
    score: Number(best.score.toFixed(4)),
  };

  const runnerUp: LocateMatch | undefined = runnerUpCand
    ? {
        x: runnerUpCand.x,
        y: runnerUpCand.y,
        width: tW,
        height: tH,
        score: Number(runnerUpCand.score.toFixed(4)),
      }
    : undefined;

  const isAmbiguous =
    runnerUp !== undefined &&
    runnerUp.score >= 0.45 &&
    match.score - runnerUp.score < 0.05;

  if (isAmbiguous && runnerUp) {
    warnings.push(
      `Ambiguous match: multiple similar modules detected (#1 score=${match.score} at [${match.x},${match.y}], #2 score=${runnerUp.score} at [${runnerUp.x},${runnerUp.y}]). ` +
        `Inspect preview image or pass --search-rect to target the exact instance.`
    );
  }

  if (match.score < 0.45) {
    warnings.push(
      `Low match confidence (${match.score}): target module may be missing, heavily unmocked, or scaled differently (DPR/width mismatch). Verify preview image before running diff.`
    );
  }

  await fsp.mkdir(path.dirname(absOut), { recursive: true });

  // When target is higher resolution than template (scaleApplied < 1), crop directly from the
  // original high-resolution target so we NEVER degrade crisp @2x/@3x screenshots by downsampling.
  const preserveNativeHighRes = scaleApplied < 0.999;
  let sourceCropRect: Rect;

  if (preserveNativeHighRes) {
    const srcX = Math.max(0, Math.min(origW - 1, Math.round(cropX / scaleApplied)));
    const srcY = Math.max(0, Math.min(origH - 1, Math.round(cropY / scaleApplied)));
    const srcW = Math.max(1, Math.min(origW - srcX, Math.round(cropW / scaleApplied)));
    const srcH = Math.max(1, Math.min(origH - srcY, Math.round(cropH / scaleApplied)));
    sourceCropRect = { x: srcX, y: srcY, width: srcW, height: srcH };

    await sharp(absTarget)
      .rotate()
      .extract({
        left: srcX,
        top: srcY,
        width: srcW,
        height: srcH,
      })
      .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
      .toFile(absOut);
  } else {
    sourceCropRect = { x: cropX, y: cropY, width: cropW, height: cropH };
    await sharp(tgtPngBuf)
      .extract({
        left: cropX,
        top: cropY,
        width: cropW,
        height: cropH,
      })
      .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
      .toFile(absOut);
  }

  let previewOut: string | undefined;
  if (options.preview) {
    previewOut = path.resolve(options.preview);
    if (preserveNativeHighRes) {
      const runnerUpNative: Rect | undefined =
        isAmbiguous && runnerUp
          ? {
              x: Math.max(0, Math.min(origW - 1, Math.round(runnerUp.x / scaleApplied))),
              y: Math.max(0, Math.min(origH - 1, Math.round(runnerUp.y / scaleApplied))),
              width: Math.max(1, Math.round(runnerUp.width / scaleApplied)),
              height: Math.max(1, Math.round(runnerUp.height / scaleApplied)),
            }
          : undefined;
      await renderCropPreview(absTarget, origW, origH, previewOut, sourceCropRect, {
        label: `MATCH (${match.score.toFixed(2)}) [${sourceCropRect.x},${sourceCropRect.y} ${sourceCropRect.width}x${sourceCropRect.height}]`,
        ...(runnerUpNative && runnerUp
          ? {
              runnerUpRect: runnerUpNative,
              runnerUpLabel: `#2 (${runnerUp.score.toFixed(2)}) [${runnerUpNative.x},${runnerUpNative.y}]`,
            }
          : {}),
      });
    } else {
      await renderCropPreview(tgtPngBuf, scaledW, scaledH, previewOut, match, {
        label: `MATCH (${match.score.toFixed(2)}) [${match.x},${match.y} ${match.width}x${match.height}]`,
        ...(isAmbiguous && runnerUp
          ? {
              runnerUpRect: runnerUp,
              runnerUpLabel: `#2 (${runnerUp.score.toFixed(2)}) [${runnerUp.x},${runnerUp.y}]`,
            }
          : {}),
      });
    }
  }

  return {
    template: absTpl,
    target: absTarget,
    output: absOut,
    axis,
    templateDimensions: { width: tW, height: tH },
    targetOriginalDimensions: { width: origW, height: origH },
    targetScaledDimensions: { width: scaledW, height: scaledH },
    scaleApplied: Number(scaleApplied.toFixed(4)),
    match,
    sourceCropRect,
    ...(runnerUp ? { runnerUp } : {}),
    warnings,
    ...(previewOut ? { preview: previewOut } : {}),
  };
}
