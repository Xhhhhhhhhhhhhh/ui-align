import type { DiffRegion, DiffRegionKind, DiffRegionShift } from './types.js';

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

interface RawComponent {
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

export function computeAdaptiveCellSize(width: number, height: number): number {
  const minDim = Math.min(width, height);
  if (minDim <= 80) return 4;
  if (minDim <= 180) return 6;
  if (minDim <= 320) return 10;
  return 14;
}

function mergeRawComponents(a: RawComponent, b: RawComponent): RawComponent {
  return {
    diffPixels: a.diffPixels + b.diffPixels,
    designOnly: a.designOnly + b.designOnly,
    actualOnly: a.actualOnly + b.actualOnly,
    colorDiff: a.colorDiff + b.colorDiff,
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function shouldMergeBoxes(
  a: RawComponent,
  b: RawComponent,
  rowMergeGap: number,
  colMergeGap: number
): boolean {
  const aW = a.maxX - a.minX + 1;
  const aH = a.maxY - a.minY + 1;
  const bW = b.maxX - b.minX + 1;
  const bH = b.maxY - b.minY + 1;

  const hGap = Math.max(0, Math.max(a.minX, b.minX) - Math.min(a.maxX, b.maxX) - 1);
  const vGap = Math.max(0, Math.max(a.minY, b.minY) - Math.min(a.maxY, b.maxY) - 1);

  const hOverlap = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1);
  const vOverlap = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1);

  // 1. Nested or heavily overlapping bounding boxes -> always merge so annotated.png never draws boxes inside boxes
  if (hOverlap > 0 && vOverlap > 0) {
    const interArea = hOverlap * vOverlap;
    const minArea = Math.min(aW * aH, bW * bH);
    if (interArea / minArea >= 0.35) {
      return true;
    }
  }

  // 2. Same horizontal row (e.g. characters/punctuation/inline badges on one text line)
  const minH = Math.min(aH, bH);
  const sameRow = vOverlap > 0 && vOverlap / minH >= 0.35;
  if (sameRow && hGap <= rowMergeGap) {
    return true;
  }

  // 3. Tight vertical neighbors with horizontal overlap (e.g. diacritics, borders, split strokes)
  if (hOverlap > 0 && vGap <= colMergeGap) {
    return true;
  }

  // 4. Directly touching / near-touching corners within colMergeGap
  if (hGap <= colMergeGap && vGap <= colMergeGap) {
    return true;
  }

  return false;
}

export function detectDiffRegions(
  diffMap: Uint8Array,
  width: number,
  height: number,
  options: { cellSize?: number; minPixels?: number; maxRegions?: number } = {}
): DiffRegion[] {
  const minDim = Math.min(width, height);
  // Use fine 2px grid for exact pixel-accurate connected components (eliminates coarse grid-phase splits)
  const fineCell = options.cellSize
    ? Math.max(1, Math.min(options.cellSize, 4))
    : width * height > 1_000_000
      ? 4
      : 2;
  const adaptiveMinPixels = Math.max(6, Math.min(32, Math.round(width * height * 0.00025)));
  const minPixels = options.minPixels ?? adaptiveMinPixels;
  const maxRegions = options.maxRegions ?? 20;

  const rowMergeGap =
    options.cellSize !== undefined
      ? options.cellSize
      : Math.max(6, Math.min(18, Math.round(minDim * 0.085)));
  const colMergeGap =
    options.cellSize !== undefined
      ? Math.max(3, Math.round(options.cellSize * 0.5))
      : Math.max(3, Math.min(10, Math.round(minDim * 0.04)));

  const gridW = Math.ceil(width / fineCell);
  const gridH = Math.ceil(height / fineCell);
  const buckets = new Map<number, RawComponent>();

  for (let y = 0; y < height; y++) {
    const gy = Math.floor(y / fineCell);
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const cls = diffMap[rowOffset + x] ?? 0;
      if (cls === PIXEL_MATCH) continue;

      const gx = Math.floor(x / fineCell);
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

  // Stage 1: Fine 8-connected components
  const visited = new Set<number>();
  const components: RawComponent[] = [];

  for (const key of buckets.keys()) {
    if (visited.has(key)) continue;

    const queue: number[] = [key];
    visited.add(key);

    let comp: RawComponent = {
      diffPixels: 0,
      designOnly: 0,
      actualOnly: 0,
      colorDiff: 0,
      minX: width,
      minY: height,
      maxX: 0,
      maxY: 0,
    };

    while (queue.length > 0) {
      const curr = queue.pop()!;
      const bucket = buckets.get(curr)!;
      comp = mergeRawComponents(comp, bucket);

      const gx = curr % gridW;
      const gy = Math.floor(curr / gridW);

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

    components.push(comp);
  }

  // Stage 2: Iteratively merge nearby same-row / tight-vertical / nested bounding boxes
  let boxes = components;
  let changed = true;
  while (changed && boxes.length > 1) {
    changed = false;
    const next: RawComponent[] = [];
    const consumed = new Set<number>();

    for (let i = 0; i < boxes.length; i++) {
      if (consumed.has(i)) continue;
      let cur = boxes[i]!;
      consumed.add(i);

      for (let j = i + 1; j < boxes.length; j++) {
        if (consumed.has(j)) continue;
        const other = boxes[j]!;
        if (shouldMergeBoxes(cur, other, rowMergeGap, colMergeGap)) {
          cur = mergeRawComponents(cur, other);
          consumed.add(j);
          changed = true;
        }
      }
      next.push(cur);
    }
    boxes = next;
  }

  const rawRegions: Omit<DiffRegion, 'id'>[] = [];
  for (const box of boxes) {
    if (box.diffPixels < minPixels) continue;

    const regionW = box.maxX - box.minX + 1;
    const regionH = box.maxY - box.minY + 1;
    const designRatio = Number((box.designOnly / box.diffPixels).toFixed(3));
    const actualRatio = Number((box.actualOnly / box.diffPixels).toFixed(3));
    const colorDiffRatio = Number((box.colorDiff / box.diffPixels).toFixed(3));
    const { kind, summary } = classifyRegion(
      designRatio,
      actualRatio,
      colorDiffRatio
    );

    rawRegions.push({
      x: box.minX,
      y: box.minY,
      width: regionW,
      height: regionH,
      area: regionW * regionH,
      diffPixels: box.diffPixels,
      designOnlyPixels: box.designOnly,
      actualOnlyPixels: box.actualOnly,
      colorDiffPixels: box.colorDiff,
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

function formatShiftSummary(shift: DiffRegionShift): string {
  const parts: string[] = [];
  const fixes: string[] = [];
  if (shift.dx !== 0) {
    parts.push(`${Math.abs(shift.dx)}px ${shift.dx > 0 ? 'right' : 'left'}`);
    fixes.push(`move ${shift.dx > 0 ? 'left' : 'right'} ${Math.abs(shift.dx)}px`);
  }
  if (shift.dy !== 0) {
    parts.push(`${Math.abs(shift.dy)}px ${shift.dy > 0 ? 'down' : 'up'}`);
    fixes.push(`move ${shift.dy > 0 ? 'up' : 'down'} ${Math.abs(shift.dy)}px`);
  }
  if (parts.length === 0) {
    return 'In-place edge/size/typography difference (dx=0, dy=0) (Design=Red, Actual=Blue)';
  }
  return `Actual shifted ${parts.join(', ')} -> ${fixes.join(', ')} (Design=Red, Actual=Blue)`;
}

function lumaAt(rgba: Uint8Array, width: number, x: number, y: number): number {
  const idx = (y * width + x) * 4;
  return (
    0.299 * (rgba[idx] ?? 0) +
    0.587 * (rgba[idx + 1] ?? 0) +
    0.114 * (rgba[idx + 2] ?? 0)
  );
}

/**
 * Estimates the local (dx, dy) pixel translation of Actual relative to Design inside each
 * shift-type diff region using luminance MAE search, so agents get direct pixel fix vectors
 * without writing ad-hoc scripts.
 */
export function estimateRegionShifts(
  regions: DiffRegion[],
  design: Uint8Array,
  actual: Uint8Array,
  width: number,
  height: number
): DiffRegion[] {
  return regions.map((region) => {
    if (
      region.kind !== 'shift' ||
      region.diffPixels < 12 ||
      region.width < 4 ||
      region.height < 4
    ) {
      return region;
    }

    const measureBox = (
      bx0: number,
      by0: number,
      bx1: number,
      by1: number
    ): DiffRegionShift => {
      const bW = bx1 - bx0 + 1;
      const bH = by1 - by0 + 1;
      const maxSearchX = Math.min(20, Math.max(6, Math.round(bW * 0.4)));
      const maxSearchY = Math.min(20, Math.max(6, Math.round(bH * 0.4)));
      const coarseStep = bW * bH > 20_000 ? 2 : 1;

      const evalOffset = (dx: number, dy: number, step: number): number => {
        let err = 0;
        let count = 0;
        for (let y = by0; y <= by1; y += step) {
          const ay = y + dy;
          if (ay < 0 || ay >= height) continue;
          for (let x = bx0; x <= bx1; x += step) {
            const ax = x + dx;
            if (ax < 0 || ax >= width) continue;
            err += Math.abs(lumaAt(design, width, x, y) - lumaAt(actual, width, ax, ay));
            count++;
          }
        }
        return count > 0 ? err / count : Infinity;
      };

      const zeroMae = evalOffset(0, 0, coarseStep);
      if (!Number.isFinite(zeroMae) || zeroMae < 0.5) {
        return { dx: 0, dy: 0, confidence: 0 };
      }

      let bestDx = 0;
      let bestDy = 0;
      let bestMae = zeroMae;

      for (let dy = -maxSearchY; dy <= maxSearchY; dy += coarseStep) {
        for (let dx = -maxSearchX; dx <= maxSearchX; dx += coarseStep) {
          if (dx === 0 && dy === 0) continue;
          const mae = evalOffset(dx, dy, coarseStep);
          if (mae < bestMae) {
            bestMae = mae;
            bestDx = dx;
            bestDy = dy;
          }
        }
      }

      if (coarseStep > 1) {
        const fineZero = evalOffset(0, 0, 1);
        bestMae = evalOffset(bestDx, bestDy, 1);
        const cx = bestDx;
        const cy = bestDy;
        for (let dy = cy - 2; dy <= cy + 2; dy++) {
          if (dy < -maxSearchY || dy > maxSearchY) continue;
          for (let dx = cx - 2; dx <= cx + 2; dx++) {
            if (dx < -maxSearchX || dx > maxSearchX) continue;
            const mae = evalOffset(dx, dy, 1);
            if (mae < bestMae) {
              bestMae = mae;
              bestDx = dx;
              bestDy = dy;
            }
          }
        }
        const confidence =
          fineZero > 1e-6 ? Math.max(0, (fineZero - bestMae) / fineZero) : 0;
        return confidence >= 0.12
          ? { dx: bestDx, dy: bestDy, confidence: Number(confidence.toFixed(3)) }
          : { dx: 0, dy: 0, confidence: 0 };
      }

      const confidence =
        zeroMae > 1e-6 ? Math.max(0, (zeroMae - bestMae) / zeroMae) : 0;
      return confidence >= 0.12
        ? { dx: bestDx, dy: bestDy, confidence: Number(confidence.toFixed(3)) }
        : { dx: 0, dy: 0, confidence: 0 };
    };

    const pad = Math.min(12, Math.max(4, Math.round(Math.min(region.width, region.height) * 0.15)));
    const x0 = Math.max(0, region.x - pad);
    const y0 = Math.max(0, region.y - pad);
    const x1 = Math.min(width - 1, region.x + region.width - 1 + pad);
    const y1 = Math.min(height - 1, region.y + region.height - 1 + pad);

    let shift = measureBox(x0, y0, x1, y1);

    // On wide horizontal rows (e.g. price + pill grouped together), different inline elements may
    // shift by different amounts, partially canceling out the whole-row average. Check left/right
    // halves and surface the strongest genuine local shift if full-row shift was weak.
    if (
      region.width >= 160 &&
      region.width / Math.max(1, region.height) >= 3.5 &&
      (shift.confidence < 0.2 || Math.max(Math.abs(shift.dx), Math.abs(shift.dy)) <= 3)
    ) {
      const midX = Math.floor((x0 + x1) / 2);
      const leftShift = measureBox(x0, y0, midX, y1);
      const rightShift = measureBox(midX, y0, x1, y1);
      const subBest =
        leftShift.confidence >= rightShift.confidence ? leftShift : rightShift;
      const fullMag = Math.max(Math.abs(shift.dx), Math.abs(shift.dy));
      const subMag = Math.max(Math.abs(subBest.dx), Math.abs(subBest.dy));
      if (subBest.confidence >= 0.14 && subMag > fullMag) {
        shift = subBest;
      }
    }

    return {
      ...region,
      shift,
      summary:
        shift.dx !== 0 || shift.dy !== 0
          ? formatShiftSummary(shift)
          : region.summary,
    };
  });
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
  const boxShapes: string[] = [];
  const badgeShapes: string[] = [];
  const placedBadges: Array<{ x: number; y: number; w: number; h: number }> = [];

  const overlapsExistingBadge = (x: number, y: number, w: number, h: number): boolean =>
    placedBadges.some(
      (b) => x < b.x + b.w + 2 && x + w + 2 > b.x && y < b.y + b.h + 2 && y + h + 2 > b.y
    );

  const overlapArea = (
    ax: number,
    ay: number,
    aw: number,
    ah: number,
    bx: number,
    by: number,
    bw: number,
    bh: number
  ): number => {
    const ox = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
    const oy = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
    return ox * oy;
  };

  for (const r of regions) {
    const stroke =
      r.kind === 'missing-in-actual'
        ? '#ef4444'
        : r.kind === 'extra-in-actual'
          ? '#2563eb'
          : r.kind === 'color-mismatch'
            ? '#a855f7'
            : '#f59e0b';

    const pad = 3;
    const rx = Math.max(0, r.x - pad);
    const ry = Math.max(0, r.y - pad);
    const rw = Math.min(width - rx, r.width + pad * 2);
    const rh = Math.min(height - ry, r.height + pad * 2);

    const label = `#${r.id}`;
    const badgeW = label.length * 7 + 8;
    const badgeH = 16;

    // Generate clean candidate positions outside the region first, then score each candidate
    // to strictly avoid badge-to-badge collisions AND minimize overlap with any region's content.
    const candidates: Array<{ x: number; y: number; insidePenalty: number }> = [];
    const addCand = (x: number, y: number, insidePenalty: number) => {
      const cx = Math.max(0, Math.min(width - badgeW, Math.round(x)));
      const cy = Math.max(0, Math.min(height - badgeH, Math.round(y)));
      candidates.push({ x: cx, y: cy, insidePenalty });
    };

    // Above top-left / top-right / top-center
    if (ry >= badgeH - 1) {
      addCand(rx, ry - badgeH - 1, 0);
      addCand(rx + rw - badgeW, ry - badgeH - 1, 0);
      addCand(rx + rw * 0.5 - badgeW * 0.5, ry - badgeH - 1, 1);
    }
    // Below bottom-left / bottom-right
    if (ry + rh + badgeH + 1 <= height) {
      addCand(rx, ry + rh + 1, 0);
      addCand(rx + rw - badgeW, ry + rh + 1, 0);
    }
    // Alongside narrow vertical strips (prefer flush-on-strip edge positions first so we don't intrude into neighbor text)
    if (rw <= 20) {
      addCand(rx, ry - badgeH - 1, 2);
      addCand(rx, ry + rh + 1, 2);
      addCand(rx, ry, 5);
      addCand(rx, ry + rh * 0.5 - badgeH * 0.5, 5);
      addCand(rx, ry + rh - badgeH, 5);
      addCand(rx + rw + 2, ry + rh * 0.5 - badgeH * 0.5, 10);
      addCand(rx + rw + 2, ry, 10);
      addCand(rx + rw + 2, ry + rh - badgeH, 10);
    }
    // Inside fallbacks
    addCand(rx + 2, ry + 2, 50);
    addCand(rx + rw - badgeW - 2, ry + 2, 50);
    addCand(rx + 2, ry + rh - badgeH - 2, 50);

    let chosen = candidates[0]!;
    let bestScore = Infinity;

    for (const c of candidates) {
      const hitsBadge = overlapsExistingBadge(c.x, c.y, badgeW, badgeH);
      let contentOverlap = 0;
      for (const other of regions) {
        if (other.id === r.id) continue;
        contentOverlap += overlapArea(
          c.x,
          c.y,
          badgeW,
          badgeH,
          other.x,
          other.y,
          other.width,
          other.height
        );
      }
      const selfOverlap = overlapArea(c.x, c.y, badgeW, badgeH, r.x, r.y, r.width, r.height);
      const score =
        (hitsBadge ? 1_000_000 : 0) +
        contentOverlap * 100 +
        selfOverlap * 2 +
        c.insidePenalty;

      if (score < bestScore) {
        bestScore = score;
        chosen = c;
      }
    }
    placedBadges.push({ x: chosen.x, y: chosen.y, w: badgeW, h: badgeH });

    boxShapes.push(
      `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="5 3" rx="2" />`
    );
    badgeShapes.push(
      `<rect x="${chosen.x}" y="${chosen.y}" width="${badgeW}" height="${badgeH}" fill="${stroke}" rx="3" />`,
      `<text x="${chosen.x + Math.floor(badgeW / 2)}" y="${chosen.y + 12}" text-anchor="middle" fill="#ffffff" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="10" font-weight="700">${escapeXml(label)}</text>`
    );
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${boxShapes.join('')}${badgeShapes.join('')}</svg>`;
  return Buffer.from(svg);
}
