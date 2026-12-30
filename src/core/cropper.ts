import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GridResult {
  input: string;
  output: string;
  imageWidth: number;
  imageHeight: number;
  step: number;
  rulerMargin: number;
}

export interface CropOptions {
  output: string;
  rect?: Rect;
  band?: { y1: number; y2: number };
  trim?: boolean;
  trimThreshold?: number;
  preview?: string;
}

export interface CropResult {
  input: string;
  output: string;
  sourceDimensions: { width: number; height: number };
  cropRect: Rect;
  trimmed: boolean;
  preview?: string;
}

export function parseRectString(raw: string): Rect {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(
      `Invalid rect "${raw}". Expected "x,y,width,height" (e.g. "0,240,750,320").`
    );
  }
  const [x, y, width, height] = parts as [number, number, number, number];
  if (x < 0 || y < 0 || width <= 0 || height <= 0) {
    throw new Error(
      `Invalid rect "${raw}": x and y must be >= 0, width and height must be > 0.`
    );
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function parseBandString(raw: string): { y1: number; y2: number } {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(
      `Invalid band "${raw}". Expected "y1,y2" (e.g. "240,560").`
    );
  }
  const [y1, y2] = parts as [number, number];
  if (y1 < 0 || y2 <= y1) {
    throw new Error(
      `Invalid band "${raw}": y1 must be >= 0 and y2 must be > y1.`
    );
  }
  return { y1: Math.round(y1), y2: Math.round(y2) };
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function renderCoordinateGrid(
  imagePath: string,
  outputPath: string,
  options: { step?: number } = {}
): Promise<GridResult> {
  const absIn = path.resolve(imagePath);
  const absOut = path.resolve(outputPath);

  const imgPipeline = sharp(absIn).rotate();
  const meta = await imgPipeline.metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`Unable to read image dimensions for: ${imagePath}`);
  }

  const w = meta.width;
  const h = meta.height;
  const step = options.step ?? (Math.max(w, h) >= 400 ? 100 : 50);
  const halfStep = Math.max(10, Math.round(step / 2));
  const margin = 34;
  const totalW = w + margin;
  const totalH = h + margin;

  const elements: string[] = [];

  // Ruler headers
  elements.push(
    `<rect x="0" y="0" width="${totalW}" height="${margin}" fill="#0f172a" />`,
    `<rect x="0" y="0" width="${margin}" height="${totalH}" fill="#0f172a" />`,
    `<text x="${Math.floor(margin / 2)}" y="21" text-anchor="middle" fill="#94a3b8" font-family="ui-monospace, monospace" font-size="9">px</text>`
  );

  // Minor grid lines (dashed)
  for (let x = halfStep; x < w; x += step) {
    const gx = margin + x;
    elements.push(
      `<line x1="${gx}" y1="${margin}" x2="${gx}" y2="${totalH}" stroke="#0ea5e9" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 3" />`,
      `<line x1="${gx}" y1="${margin - 5}" x2="${gx}" y2="${margin}" stroke="#64748b" stroke-width="1" />`
    );
  }
  for (let y = halfStep; y < h; y += step) {
    const gy = margin + y;
    elements.push(
      `<line x1="${margin}" y1="${gy}" x2="${totalW}" y2="${gy}" stroke="#0ea5e9" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 3" />`,
      `<line x1="${margin - 5}" y1="${gy}" x2="${margin}" y2="${gy}" stroke="#64748b" stroke-width="1" />`
    );
  }

  // Major grid lines + ruler coordinate labels
  for (let x = 0; x <= w; x += step) {
    const gx = margin + x;
    elements.push(
      `<line x1="${gx}" y1="${margin}" x2="${gx}" y2="${totalH}" stroke="#ef4444" stroke-opacity="0.45" stroke-width="1" />`,
      `<line x1="${gx}" y1="${margin - 9}" x2="${gx}" y2="${margin}" stroke="#f8fafc" stroke-width="1.2" />`
    );
    const anchor = x === 0 ? 'start' : x >= w - 16 ? 'end' : 'middle';
    const lx = x === 0 ? gx + 2 : x >= w - 16 ? totalW - 2 : gx;
    elements.push(
      `<text x="${lx}" y="19" text-anchor="${anchor}" fill="#f8fafc" font-family="ui-monospace, monospace" font-size="10" font-weight="700">${x}</text>`
    );
  }

  for (let y = 0; y <= h; y += step) {
    const gy = margin + y;
    elements.push(
      `<line x1="${margin}" y1="${gy}" x2="${totalW}" y2="${gy}" stroke="#ef4444" stroke-opacity="0.45" stroke-width="1" />`,
      `<line x1="${margin - 9}" y1="${gy}" x2="${margin}" y2="${gy}" stroke="#f8fafc" stroke-width="1.2" />`
    );
    const ly = y === 0 ? gy + 10 : y >= h - 8 ? totalH - 3 : gy + 3;
    elements.push(
      `<text x="${margin - 11}" y="${ly}" text-anchor="end" fill="#f8fafc" font-family="ui-monospace, monospace" font-size="9" font-weight="700">${y}</text>`
    );
  }

  // Subtle internal coordinate tags every 2*step on large images so tall pages stay readable
  const tagStep = step * 2;
  if (w >= tagStep && h >= tagStep) {
    for (let y = tagStep; y < h - 20; y += tagStep) {
      for (let x = tagStep; x < w - 40; x += tagStep) {
        const gx = margin + x + 3;
        const gy = margin + y + 12;
        const label = `${x},${y}`;
        elements.push(
          `<rect x="${gx - 2}" y="${gy - 10}" width="${label.length * 6 + 6}" height="13" rx="2" fill="#0f172a" fill-opacity="0.65" />`,
          `<text x="${gx + 1}" y="${gy}" fill="#f8fafc" font-family="ui-monospace, monospace" font-size="9">${escapeXml(label)}</text>`
        );
      }
    }
  }

  // Image outer border outline
  elements.push(
    `<rect x="${margin}" y="${margin}" width="${w}" height="${h}" fill="none" stroke="#94a3b8" stroke-width="1" />`
  );

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">${elements.join('')}</svg>`
  );

  const sourcePng = await imgPipeline
    .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
    .toBuffer();
  await fsp.mkdir(path.dirname(absOut), { recursive: true });
  await sharp({
    create: {
      width: totalW,
      height: totalH,
      channels: 4,
      background: { r: 15, g: 23, b: 42, alpha: 1 },
    },
  })
    .composite([
      { input: sourcePng, top: margin, left: margin },
      { input: svg, top: 0, left: 0 },
    ])
    .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
    .toFile(absOut);

  return {
    input: absIn,
    output: absOut,
    imageWidth: w,
    imageHeight: h,
    step,
    rulerMargin: margin,
  };
}

export async function renderCropPreview(
  sourceBufferOrPath: string | Buffer,
  width: number,
  height: number,
  previewPath: string,
  primaryRect: Rect,
  options: {
    label?: string;
    runnerUpRect?: Rect;
    runnerUpLabel?: string;
  } = {}
): Promise<void> {
  const absPreview = path.resolve(previewPath);
  await fsp.mkdir(path.dirname(absPreview), { recursive: true });

  const parts: string[] = [];

  // Dim outside the primary crop rect slightly so the cropped area pops unmistakably
  const rx = primaryRect.x;
  const ry = primaryRect.y;
  const rw = primaryRect.width;
  const rh = primaryRect.height;

  parts.push(
    `<path d="M0 0 H${width} V${height} H0 Z M${rx} ${ry} V${ry + rh} H${rx + rw} V${ry} Z" fill="#0f172a" fill-opacity="0.38" fill-rule="evenodd" />`
  );

  if (options.runnerUpRect) {
    const r2 = options.runnerUpRect;
    const lbl2 = options.runnerUpLabel ?? 'Runner-up';
    const b2W = lbl2.length * 7 + 12;
    const b2Y = r2.y >= 22 ? r2.y - 22 : r2.y + 4;
    parts.push(
      `<rect x="${r2.x}" y="${r2.y}" width="${r2.width}" height="${r2.height}" fill="none" stroke="#f59e0b" stroke-width="3" stroke-dasharray="8 4" />`,
      `<rect x="${Math.min(r2.x, Math.max(0, width - b2W))}" y="${b2Y}" width="${b2W}" height="20" rx="3" fill="#f59e0b" />`,
      `<text x="${Math.min(r2.x, Math.max(0, width - b2W)) + 6}" y="${b2Y + 14}" fill="#0f172a" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${escapeXml(lbl2)}</text>`
    );
  }

  const label =
    options.label ?? `CROP [${rx}, ${ry}, ${rw}x${rh}]`;
  const badgeW = label.length * 7 + 14;
  const badgeX = Math.min(rx, Math.max(0, width - badgeW));
  const badgeY = ry >= 24 ? ry - 24 : ry + 4;

  parts.push(
    `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="#22c55e" stroke-width="3" />`,
    `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="22" rx="4" fill="#16a34a" />`,
    `<text x="${badgeX + 7}" y="${badgeY + 15}" fill="#ffffff" font-family="ui-monospace, monospace" font-size="11" font-weight="700">${escapeXml(label)}</text>`
  );

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`
  );

  const base =
    typeof sourceBufferOrPath === 'string'
      ? sharp(sourceBufferOrPath).rotate()
      : sharp(sourceBufferOrPath);

  await base
    .composite([{ input: svg, top: 0, left: 0 }])
    .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
    .toFile(absPreview);
}

function computeTrimRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  threshold: number
): Rect {
  // Sample the 4 corners to determine uniform outer background color
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const c of corners) {
    bgR += rgba[c] ?? 255;
    bgG += rgba[c + 1] ?? 255;
    bgB += rgba[c + 2] ?? 255;
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  const isBg = (x: number, y: number): boolean => {
    const idx = (y * width + x) * 4;
    const a = rgba[idx + 3] ?? 255;
    if (a < 10) return true;
    const dr = Math.abs((rgba[idx] ?? 0) - bgR);
    const dg = Math.abs((rgba[idx + 1] ?? 0) - bgG);
    const db = Math.abs((rgba[idx + 2] ?? 0) - bgB);
    return Math.max(dr, dg, db) <= threshold;
  };

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isBg(x, y)) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export async function cropImage(
  imagePath: string,
  options: CropOptions
): Promise<CropResult> {
  const absIn = path.resolve(imagePath);
  const absOut = path.resolve(options.output);

  const meta = await sharp(absIn).rotate().metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`Unable to read image dimensions for: ${imagePath}`);
  }
  const srcW = meta.width;
  const srcH = meta.height;

  let rect: Rect;
  if (options.band) {
    const y1 = Math.max(0, Math.min(srcH - 1, options.band.y1));
    const y2 = Math.max(y1 + 1, Math.min(srcH, options.band.y2));
    rect = { x: 0, y: y1, width: srcW, height: y2 - y1 };
  } else if (options.rect) {
    const x = Math.max(0, Math.min(srcW - 1, options.rect.x));
    const y = Math.max(0, Math.min(srcH - 1, options.rect.y));
    const width = Math.max(1, Math.min(srcW - x, options.rect.width));
    const height = Math.max(1, Math.min(srcH - y, options.rect.height));
    rect = { x, y, width, height };
  } else {
    rect = { x: 0, y: 0, width: srcW, height: srcH };
  }

  let trimmed = false;
  if (options.trim) {
    const { data, info } = await sharp(absIn)
      .rotate()
      .extract({
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const inner = computeTrimRect(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      info.width,
      info.height,
      options.trimThreshold ?? 12
    );

    if (
      inner.x !== 0 ||
      inner.y !== 0 ||
      inner.width !== rect.width ||
      inner.height !== rect.height
    ) {
      trimmed = true;
      rect = {
        x: rect.x + inner.x,
        y: rect.y + inner.y,
        width: inner.width,
        height: inner.height,
      };
    }
  }

  await fsp.mkdir(path.dirname(absOut), { recursive: true });
  await sharp(absIn)
    .rotate()
    .extract({
      left: rect.x,
      top: rect.y,
      width: rect.width,
      height: rect.height,
    })
    .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false })
    .toFile(absOut);

  let previewOut: string | undefined;
  if (options.preview) {
    previewOut = path.resolve(options.preview);
    await renderCropPreview(absIn, srcW, srcH, previewOut, rect);
  }

  return {
    input: absIn,
    output: absOut,
    sourceDimensions: { width: srcW, height: srcH },
    cropRect: rect,
    trimmed,
    ...(previewOut ? { preview: previewOut } : {}),
  };
}
