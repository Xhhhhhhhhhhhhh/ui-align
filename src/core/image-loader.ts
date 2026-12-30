import path from 'node:path';
import sharp from 'sharp';
import type {
  AlignedImages,
  FitStrategy,
  ImageInfo,
  SuggestedViewport,
  ThemePolarity,
} from './types.js';

const MOBILE_LOGICAL_WIDTHS = new Set([
  320, 360, 375, 390, 393, 400, 412, 414, 428, 430,
]);

const DESKTOP_TABLET_LOGICAL_WIDTHS = new Set([
  768, 834, 1024, 1200, 1280, 1366, 1440, 1512, 1600, 1680, 1728, 1920,
]);

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatAspectRatio(width: number, height: number): string {
  const divisor = gcd(width, height);
  const w = Math.round(width / divisor);
  const h = Math.round(height / divisor);
  if (w > 100 || h > 100) {
    return `${(width / height).toFixed(2)}:1`;
  }
  return `${w}:${h}`;
}

export function rgbToLuma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export async function detectThemePolarity(
  imagePath: string
): Promise<{ theme: ThemePolarity; averageLuma: number }> {
  const { data, info } = await sharp(imagePath)
    .rotate()
    .resize(64, 64, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const borderLumas: number[] = [];
  let totalLuma = 0;
  let totalWeight = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx] ?? 255;
      const g = data[idx + 1] ?? 255;
      const b = data[idx + 2] ?? 255;
      const a = (data[idx + 3] ?? 255) / 255;
      if (a < 0.1) continue;

      const luma = rgbToLuma(r, g, b);
      totalLuma += luma * a;
      totalWeight += a;

      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        borderLumas.push(luma);
      }
    }
  }

  const averageLuma = totalWeight > 0 ? totalLuma / totalWeight : 1;
  borderLumas.sort((a, b) => a - b);
  const borderMedian =
    borderLumas.length > 0
      ? (borderLumas[Math.floor(borderLumas.length / 2)] ?? averageLuma)
      : averageLuma;

  // Weight border median more strongly since UI backgrounds dominate canvas edges
  const effectiveLuma = borderMedian * 0.65 + averageLuma * 0.35;
  return {
    theme: effectiveLuma >= 0.48 ? 'light' : 'dark',
    averageLuma: Number(averageLuma.toFixed(3)),
  };
}

function buildSuggestedViewports(
  width: number,
  height: number
): SuggestedViewport[] {
  const isPortrait = height > width * 1.25;

  const candidates: SuggestedViewport[] = [1, 2, 3].map((dpr) => {
    const logicalWidth = Math.round(width / dpr);
    const logicalHeight = Math.round(height / dpr);
    const exactDiv = width % dpr === 0 && height % dpr === 0;
    const isMobileW = MOBILE_LOGICAL_WIDTHS.has(logicalWidth);
    const isDesktopW = DESKTOP_TABLET_LOGICAL_WIDTHS.has(logicalWidth);

    // Avoid mistaking a tall portrait mobile export (e.g. 1200x2600) for a 1200px 1x desktop page
    const matchesOrientation = isPortrait
      ? isMobileW || (logicalWidth <= 480 && dpr >= 2)
      : isDesktopW || (isMobileW && width <= 900);

    const likely = exactDiv && matchesOrientation;

    let note: string | undefined;
    if (isPortrait && isMobileW && exactDiv) {
      note = `Matches mobile viewport (${logicalWidth}px @${dpr}x)`;
      if (logicalWidth === 400 && dpr === 3) {
        note += ' — or if drawn on a 375pt canvas exported at 1200w, keep logical width 375 and let ui-align scale proportionally';
      }
    } else if (!isPortrait && isDesktopW && exactDiv) {
      note = `Matches standard desktop/tablet viewport (${logicalWidth}px @${dpr}x)`;
    } else if (isMobileW && exactDiv) {
      note = `Matches mobile viewport (${logicalWidth}px @${dpr}x)`;
    } else if (dpr === 1 && width <= 1920 && !isPortrait) {
      note = 'Direct 1:1 pixel capture';
    }

    return {
      dpr,
      width: logicalWidth,
      height: logicalHeight,
      likely,
      ...(note ? { note } : {}),
    };
  });

  if (!candidates.some((c) => c.likely)) {
    const isLikely3xMobile = isPortrait && width >= 1050 && width <= 1350;
    const isLikely2xDesktop = !isPortrait && width >= 2200 && width % 2 === 0;
    const isLikely2xMobile =
      isPortrait && width >= 640 && width <= 950 && width % 2 === 0;
    const defaultDpr = isLikely3xMobile
      ? 3
      : isLikely2xDesktop || isLikely2xMobile
        ? 2
        : 1;
    const chosen = candidates.find((c) => c.dpr === defaultDpr);
    if (chosen) {
      chosen.likely = true;
      chosen.note =
        defaultDpr === 3
          ? 'Likely 3x high-res mobile export (if drawn on 375pt canvas, capture at logical width 375 and let ui-align proportionally normalize)'
          : defaultDpr === 2
            ? 'Likely 2x Retina export based on pixel dimensions'
            : 'Default 1x logical viewport';
    }
  }

  return candidates;
}

export async function inspectImage(imagePath: string): Promise<ImageInfo> {
  const absPath = path.resolve(imagePath);
  const meta = await sharp(absPath).rotate().metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`Unable to read image dimensions for: ${imagePath}`);
  }

  const { theme, averageLuma } = await detectThemePolarity(absPath);

  return {
    path: absPath,
    width: meta.width,
    height: meta.height,
    format: meta.format ?? 'unknown',
    channels: meta.channels ?? 4,
    aspectRatio: formatAspectRatio(meta.width, meta.height),
    theme,
    averageLuma,
    suggestedViewports: buildSuggestedViewports(meta.width, meta.height),
  };
}

async function decodeToRawRgba(
  input: sharp.Sharp,
  targetWidth: number,
  targetHeight: number,
  padBackground: { r: number; g: number; b: number; alpha: number }
): Promise<Uint8Array> {
  const { data, info } = await input
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.width === targetWidth && info.height === targetHeight) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  const out = new Uint8Array(targetWidth * targetHeight * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = padBackground.r;
    out[i + 1] = padBackground.g;
    out[i + 2] = padBackground.b;
    out[i + 3] = Math.round(padBackground.alpha * 255);
  }

  const copyW = Math.min(info.width, targetWidth);
  const copyH = Math.min(info.height, targetHeight);
  for (let y = 0; y < copyH; y++) {
    const srcStart = y * info.width * 4;
    const dstStart = y * targetWidth * 4;
    out.set(data.subarray(srcStart, srcStart + copyW * 4), dstStart);
  }

  return out;
}

export async function alignImages(
  designPath: string,
  actualPath: string,
  options: {
    fit?: FitStrategy;
    theme?: 'auto' | ThemePolarity;
  } = {}
): Promise<AlignedImages> {
  const fit: FitStrategy = options.fit ?? 'auto';
  const warnings: string[] = [];

  const designAbs = path.resolve(designPath);
  const actualAbs = path.resolve(actualPath);

  const designMeta = await sharp(designAbs).rotate().metadata();
  const actualMeta = await sharp(actualAbs).rotate().metadata();

  if (!designMeta.width || !designMeta.height) {
    throw new Error(`Invalid design image: ${designPath}`);
  }
  if (!actualMeta.width || !actualMeta.height) {
    throw new Error(`Invalid actual screenshot image: ${actualPath}`);
  }

  const dW = designMeta.width;
  const dH = designMeta.height;
  const aW = actualMeta.width;
  const aH = actualMeta.height;

  const detectedTheme =
    options.theme && options.theme !== 'auto'
      ? options.theme
      : (await detectThemePolarity(designAbs)).theme;

  const padBg =
    detectedTheme === 'light'
      ? { r: 255, g: 255, b: 255, alpha: 1 }
      : { r: 15, g: 23, b: 42, alpha: 1 };

  if (fit === 'strict' && (dW !== aW || dH !== aH)) {
    throw new Error(
      `Dimension mismatch in strict mode: design is ${dW}x${dH}, actual is ${aW}x${aH}. ` +
        `Re-capture the page at matching viewport/DPR or re-run with --fit auto.`
    );
  }

  let scaleApplied = 1;
  let scaledTarget: 'design' | 'actual' | 'none' = 'none';
  let designPipeline = sharp(designAbs).rotate();
  let actualPipeline = sharp(actualAbs).rotate();
  let alignedDesignW = dW;
  let alignedDesignH = dH;
  let alignedActualW = aW;
  let alignedActualH = aH;

  const designFormat = designMeta.format ?? 'unknown';
  const actualFormat = actualMeta.format ?? 'unknown';

  if (designFormat === 'jpeg' || designFormat === 'jpg') {
    warnings.push(
      `Design image is lossy JPEG (${dW}x${dH}): compression ringing around text edges can lower matchRate. Prefer lossless @2x/@3x PNG design exports for highest accuracy.`
    );
  }

  if (fit === 'auto' && aW !== dW) {
    // Always preserve the HIGHER resolution so crisp @2x/@3x screenshots are never degraded by downsampling
    if (dW >= aW) {
      scaleApplied = dW / aW;
      scaledTarget = 'actual';
      const isCleanScaleUp =
        scaleApplied > 1 && Math.abs(scaleApplied - Math.round(scaleApplied)) < 0.02;

      if (isCleanScaleUp) {
        warnings.push(
          `DPR mismatch detected: design=${dW}x${dH}, actual=${aW}x${aH} (~${Math.round(scaleApplied)}x). ` +
            `Proportionally upscaled actual to high-res width ${dW}px without stretching. For pixel-exact results, re-capture at matching deviceScaleFactor.`
        );
      } else {
        warnings.push(
          `Width mismatch: design=${dW}x${dH}, actual=${aW}x${aH}. ` +
            `Proportionally upscaled actual by ${scaleApplied.toFixed(3)}x to width ${dW}px (no distortion). Recommend matching viewport width before re-capturing.`
        );
      }

      alignedActualW = dW;
      alignedActualH = Math.max(1, Math.round(aH * scaleApplied));
      actualPipeline = actualPipeline.resize(alignedActualW, alignedActualH, {
        fit: 'fill',
        kernel: sharp.kernel.lanczos3,
      });
    } else {
      scaleApplied = aW / dW;
      scaledTarget = 'design';
      const isCleanScaleUp =
        scaleApplied > 1 && Math.abs(scaleApplied - Math.round(scaleApplied)) < 0.02;

      if (isCleanScaleUp) {
        warnings.push(
          `DPR mismatch detected: design=${dW}x${dH} is lower resolution than actual=${aW}x${aH} (~${Math.round(scaleApplied)}x). ` +
            `Preserved crisp actual resolution and proportionally upscaled design to ${aW}px (no downsampling loss). Prefer exporting @2x/@3x PNG designs.`
        );
      } else {
        warnings.push(
          `Width mismatch: design=${dW}x${dH} is narrower than actual=${aW}x${aH}. ` +
            `Preserved high-res actual and proportionally upscaled design by ${scaleApplied.toFixed(3)}x to width ${aW}px (no downsampling loss).`
        );
      }

      alignedDesignW = aW;
      alignedDesignH = Math.max(1, Math.round(dH * scaleApplied));
      designPipeline = designPipeline.resize(alignedDesignW, alignedDesignH, {
        fit: 'fill',
        kernel: sharp.kernel.lanczos3,
      });
    }
  } else if (fit === 'scale-to-design' && aW !== dW) {
    scaleApplied = dW / aW;
    scaledTarget = 'actual';
    const inverseRatio = aW / dW;
    const isCleanScaleUp =
      scaleApplied > 1 && Math.abs(scaleApplied - Math.round(scaleApplied)) < 0.02;
    const isCleanScaleDown =
      inverseRatio > 1 && Math.abs(inverseRatio - Math.round(inverseRatio)) < 0.02;

    if (isCleanScaleUp || isCleanScaleDown) {
      const factor = isCleanScaleUp
        ? `${Math.round(scaleApplied)}x`
        : `1/${Math.round(inverseRatio)}x`;
      warnings.push(
        `DPR mismatch detected: design=${dW}x${dH}, actual=${aW}x${aH} (~${factor}). ` +
          `Proportionally scaled actual to width ${dW}px without stretching. For pixel-exact results, re-capture at matching deviceScaleFactor.`
      );
    } else {
      warnings.push(
        `Width mismatch: design=${dW}x${dH}, actual=${aW}x${aH}. ` +
          `Proportionally scaled actual by ${scaleApplied.toFixed(3)}x to width ${dW}px (no distortion). Recommend matching viewport width before re-capturing.`
      );
    }

    alignedActualW = dW;
    alignedActualH = Math.max(1, Math.round(aH * scaleApplied));
    actualPipeline = actualPipeline.resize(alignedActualW, alignedActualH, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    });
  } else if (fit === 'contain-top' && aW !== dW) {
    warnings.push(
      `Width mismatch: design=${dW}x${dH}, actual=${aW}x${aH}. Top-left aligned on common canvas without scaling.`
    );
  }

  const targetW = Math.max(alignedDesignW, alignedActualW);
  const targetH = Math.max(alignedDesignH, alignedActualH);

  if (alignedDesignH !== alignedActualH) {
    const diffH = Math.abs(alignedDesignH - alignedActualH);
    const taller = alignedDesignH > alignedActualH ? 'design' : 'actual';
    warnings.push(
      `Height mismatch: design=${alignedDesignH}px vs actual=${alignedActualH}px (${taller} is ${diffH}px taller). ` +
        `Top-left aligned on ${targetW}x${targetH} canvas without vertical stretching.`
    );
  }

  const [designBuf, actualBuf] = await Promise.all([
    decodeToRawRgba(designPipeline, targetW, targetH, padBg),
    decodeToRawRgba(actualPipeline, targetW, targetH, padBg),
  ]);

  return {
    width: targetW,
    height: targetH,
    design: designBuf,
    actual: actualBuf,
    designOriginal: { width: dW, height: dH },
    actualOriginal: { width: aW, height: aH },
    designBounds: { width: alignedDesignW, height: alignedDesignH },
    actualBounds: { width: alignedActualW, height: alignedActualH },
    theme: detectedTheme,
    scaleApplied,
    scaledTarget,
    designFormat,
    actualFormat,
    warnings,
  };
}
