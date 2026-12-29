import type { DiffRegion, DiffRegionKind } from './types.js';

/**
 * Pixel classification flags:
 * 0 = matched / ignored AA
 * 1 = design-only (Red)
 * 2 = actual-only (Blue)
 * 3 = color/opacity mismatch at same location (Purple)
 */
export const PIXEL_MATCH = 0;
export const PIXEL_DESIGN_ONLY = 1;
export const PIXEL_ACTUAL_ONLY = 2;
export const PIXEL_COLOR_DIFF = 3;

interface CellBucket {
  diffPixels: number;
  designOnly: number;
  actualOnly: number;
  colorDiff: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function classifyRegion(
  designRatio: number,
  actualRatio: number,
  colorDiffRatio: number
): { kind: DiffRegionKind; summary: string } {
  if (colorDiffRatio >= 0.45 && designRatio < 0.35 && actualRatio < 0.35) {
    return {
      kind: 'color-mismatch',
      summary: 'Color or opacity differs at the same position (Purple)',
    };
  }
  if (designRatio >= 0.72 && actualRatio <= 0.18) {
    return {
      kind: 'missing-in-actual',
      summary: 'Present in Design (Red), missing or hidden in Actual',
    };
  }
  if (actualRatio >= 0.72 && designRatio <= 0.18) {
    return {
      kind: 'extra-in-actual',
      summary: 'Extra element in Actual (Blue), not present in Design',
    };
  }
  return {
    kind: 'shift',
    summary: 'Layout/position or size shift (Design=Red, Actual=Blue)',
  };
}

export function detectDiffRegions(
  diffMap: Uint8Array,
  width: number,
  height: number,
  options: { cellSize?: number; minPixels?: number; maxRegions?: number } = {}
): DiffRegion[] {
  const cellSize = options.cellSize ?? 14;
  const minPixels = options.minPixels ?? 6;
  const maxRegions = options.maxRegions ?? 20;

  const gridW = Math.ceil(width / cellSize);
  const gridH = Math.ceil(height / cellSize);
  const buckets = new Map<number, CellBucket>();

  for (let y = 0; y < height; y++) {
    const gy = Math.floor(y / cellSize);
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const cls = diffMap[rowOffset + x] ?? 0;
      if (cls === PIXEL_MATCH) continue;

      const gx = Math.floor(x / cellSize);
      const key = gy * gridW + gx;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          diffPixels: 0,
          designOnly: 0,
          actualOnly: 0,
          colorDiff: 0,
          minX: x,
          minY: y,
          maxX: x,
          maxY: y,
        };
        buckets.set(key, bucket);
      }

      bucket.diffPixels++;
      if (cls === PIXEL_DESIGN_ONLY) bucket.designOnly++;
      else if (cls === PIXEL_ACTUAL_ONLY) bucket.actualOnly++;
      else if (cls === PIXEL_COLOR_DIFF) bucket.colorDiff++;

      if (x < bucket.minX) bucket.minX = x;
      if (y < bucket.minY) bucket.minY = y;
      if (x > bucket.maxX) bucket.maxX = x;
      if (y > bucket.maxY) bucket.maxY = y;
    }
  }

  const visited = new Set<number>();
  const rawRegions: Omit<DiffRegion, 'id'>[] = [];

  for (const key of buckets.keys()) {
    if (visited.has(key)) continue;

    const queue: number[] = [key];
    visited.add(key);

    let diffPixels = 0;
    let designOnly = 0;
    let actualOnly = 0;
    let colorDiff = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    while (queue.length > 0) {
      const curr = queue.pop()!;
      const bucket = buckets.get(curr)!;
      diffPixels += bucket.diffPixels;
      designOnly += bucket.designOnly;
      actualOnly += bucket.actualOnly;
      colorDiff += bucket.colorDiff;

      if (bucket.minX < minX) minX = bucket.minX;
      if (bucket.minY < minY) minY = bucket.minY;
      if (bucket.maxX > maxX) maxX = bucket.maxX;
      if (bucket.maxY > maxY) maxY = bucket.maxY;

      const gx = curr % gridW;
      const gy = Math.floor(curr / gridW);

      // Merge 8-connected neighbors (plus 1-cell gap tolerance within same UI component)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
          const nKey = ny * gridW + nx;
          if (buckets.has(nKey) && !visited.has(nKey)) {
            visited.add(nKey);
            queue.push(nKey);
          }
        }
      }
    }

    if (diffPixels < minPixels) continue;

    const regionW = maxX - minX + 1;
    const regionH = maxY - minY + 1;
    const designRatio = Number((designOnly / diffPixels).toFixed(3));
    const actualRatio = Number((actualOnly / diffPixels).toFixed(3));
    const colorDiffRatio = Number((colorDiff / diffPixels).toFixed(3));
    const { kind, summary } = classifyRegion(
      designRatio,
      actualRatio,
      colorDiffRatio
    );

    rawRegions.push({
      x: minX,
      y: minY,
      width: regionW,
      height: regionH,
      area: regionW * regionH,
      diffPixels,
      designOnlyPixels: designOnly,
      actualOnlyPixels: actualOnly,
      colorDiffPixels: colorDiff,
      designRatio,
      actualRatio,
      colorDiffRatio,
      kind,
      summary,
    });
  }

  const mergedRegions = mergeShiftPairs(rawRegions);
  mergedRegions.sort((a, b) => b.diffPixels - a.diffPixels);

  return mergedRegions.slice(0, maxRegions).map((region, idx) => ({
    id: idx + 1,
    ...region,
  }));
}

function mergeShiftPairs(
  regions: Omit<DiffRegion, 'id'>[]
): Omit<DiffRegion, 'id'>[] {
  const used = new Set<number>();
  const output: Omit<DiffRegion, 'id'>[] = [];

  for (let i = 0; i < regions.length; i++) {
    if (used.has(i)) continue;
    const a = regions[i]!;

    if (a.kind !== 'missing-in-actual' && a.kind !== 'extra-in-actual') {
      output.push(a);
      continue;
    }

    const wantedKind: DiffRegionKind =
      a.kind === 'missing-in-actual' ? 'extra-in-actual' : 'missing-in-actual';

    let bestIdx = -1;
    let bestDist = Infinity;
    let bestAxis: 'horizontal' | 'vertical' = 'horizontal';

    for (let j = i + 1; j < regions.length; j++) {
      if (used.has(j)) continue;
      const b = regions[j]!;
      if (b.kind !== wantedKind) continue;

      const maxDiffPx = Math.max(a.diffPixels, b.diffPixels);
      if (Math.abs(a.diffPixels - b.diffPixels) / maxDiffPx > 0.25) continue;

      const isHorizontalPair =
        Math.abs(a.y - b.y) <= 4 &&
        Math.abs(a.height - b.height) <= 6 &&
        Math.abs(a.width - b.width) <= 6;

      const isVerticalPair =
        Math.abs(a.x - b.x) <= 4 &&
        Math.abs(a.width - b.width) <= 6 &&
        Math.abs(a.height - b.height) <= 6;

      if (isHorizontalPair) {
        const dist = Math.abs(a.x - b.x);
        if (dist > 0 && dist <= 500 && dist < bestDist) {
          bestDist = dist;
          bestIdx = j;
          bestAxis = 'horizontal';
        }
      } else if (isVerticalPair) {
        const dist = Math.abs(a.y - b.y);
        if (dist > 0 && dist <= 500 && dist < bestDist) {
          bestDist = dist;
          bestIdx = j;
          bestAxis = 'vertical';
        }
      }
    }

    if (bestIdx === -1) {
      output.push(a);
      continue;
    }

    used.add(i);
    used.add(bestIdx);
    const b = regions[bestIdx]!;

    const redReg = a.kind === 'missing-in-actual' ? a : b;
    const blueReg = a.kind === 'extra-in-actual' ? a : b;

    const minX = Math.min(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxX = Math.max(a.x + a.width, b.x + b.width);
    const maxY = Math.max(a.y + a.height, b.y + b.height);
    const w = maxX - minX;
    const h = maxY - minY;

    const totalDiff = a.diffPixels + b.diffPixels;
    const designOnly = a.designOnlyPixels + b.designOnlyPixels;
    const actualOnly = a.actualOnlyPixels + b.actualOnlyPixels;
    const colorDiff = a.colorDiffPixels + b.colorDiffPixels;

    let summary: string;
    if (bestAxis === 'horizontal') {
      const shiftPx = Math.round((redReg.width + blueReg.width) / 2);
      const dir = blueReg.x > redReg.x ? 'right' : 'left';
      summary = `Shifted ~${shiftPx}px ${dir} (Design=Red, Actual=Blue)`;
    } else {
      const shiftPx = Math.round((redReg.height + blueReg.height) / 2);
      const dir = blueReg.y > redReg.y ? 'down' : 'up';
      summary = `Shifted ~${shiftPx}px ${dir} (Design=Red, Actual=Blue)`;
    }

    output.push({
      x: minX,
      y: minY,
      width: w,
      height: h,
      area: w * h,
      diffPixels: totalDiff,
      designOnlyPixels: designOnly,
      actualOnlyPixels: actualOnly,
      colorDiffPixels: colorDiff,
      designRatio: Number((designOnly / totalDiff).toFixed(3)),
      actualRatio: Number((actualOnly / totalDiff).toFixed(3)),
      colorDiffRatio: Number((colorDiff / totalDiff).toFixed(3)),
      kind: 'shift',
      summary,
    });
  }

  return output;
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function buildAnnotationSvg(
  width: number,
  height: number,
  regions: DiffRegion[]
): Buffer {
  const shapes: string[] = [];

  for (const r of regions) {
    const stroke =
      r.kind === 'missing-in-actual'
        ? '#ef4444'
        : r.kind === 'extra-in-actual'
          ? '#2563eb'
          : r.kind === 'color-mismatch'
            ? '#a855f7'
            : '#f59e0b';

    const pad = 2;
    const rx = Math.max(0, r.x - pad);
    const ry = Math.max(0, r.y - pad);
    const rw = Math.min(width - rx, r.width + pad * 2);
    const rh = Math.min(height - ry, r.height + pad * 2);

    const label = `#${r.id}`;
    const badgeW = label.length * 8 + 10;
    const badgeH = 18;
    const badgeX = Math.min(rx, Math.max(0, width - badgeW));
    const badgeY = ry >= badgeH + 2 ? ry - badgeH - 2 : ry + 2;

    shapes.push(
      `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="${stroke}" stroke-width="2" stroke-dasharray="4 2" rx="2" />`,
      `<rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" fill="${stroke}" rx="3" />`,
      `<text x="${badgeX + 5}" y="${badgeY + 13}" fill="#ffffff" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="11" font-weight="700">${escapeXml(label)}</text>`
    );
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes.join('')}</svg>`;
  return Buffer.from(svg);
}
