import { describe, expect, it } from 'vitest';
import {
  buildAnnotationSvg,
  computeAdaptiveCellSize,
  detectDiffRegions,
  PIXEL_ACTUAL_ONLY,
  PIXEL_DESIGN_ONLY,
} from '../src/core/region-detector.js';

describe('detectDiffRegions', () => {
  it('clusters separate diff islands into sorted bounding boxes', () => {
    const w = 300;
    const h = 200;
    const map = new Uint8Array(w * h);

    // Region A (smaller): 20x10 at (10, 10) -> 200px Design-only
    for (let y = 10; y < 20; y++) {
      for (let x = 10; x < 30; x++) {
        map[y * w + x] = PIXEL_DESIGN_ONLY;
      }
    }

    // Region B (larger): 40x30 at (200, 120) -> 1200px Actual-only
    for (let y = 120; y < 150; y++) {
      for (let x = 200; x < 240; x++) {
        map[y * w + x] = PIXEL_ACTUAL_ONLY;
      }
    }

    const regions = detectDiffRegions(map, w, h);
    expect(regions).toHaveLength(2);

    // Sorted largest first
    expect(regions[0]?.id).toBe(1);
    expect(regions[0]?.x).toBe(200);
    expect(regions[0]?.y).toBe(120);
    expect(regions[0]?.width).toBe(40);
    expect(regions[0]?.height).toBe(30);
    expect(regions[0]?.kind).toBe('extra-in-actual');

    expect(regions[1]?.id).toBe(2);
    expect(regions[1]?.x).toBe(10);
    expect(regions[1]?.y).toBe(10);
    expect(regions[1]?.width).toBe(20);
    expect(regions[1]?.height).toBe(10);
    expect(regions[1]?.kind).toBe('missing-in-actual');
  });

  it('uses finer adaptive cellSize on compact module banners so distinct zones do not fuse into one box', () => {
    expect(computeAdaptiveCellSize(365, 65)).toBe(4);
    expect(computeAdaptiveCellSize(718, 128)).toBe(6);
    expect(computeAdaptiveCellSize(750, 1624)).toBe(14);

    const w = 365;
    const h = 65;
    const map = new Uint8Array(w * h);

    // Top-left element (y=12..28, x=15..80)
    for (let y = 12; y < 28; y++) {
      for (let x = 15; x < 80; x++) {
        map[y * w + x] = PIXEL_DESIGN_ONLY;
      }
    }
    // Bottom-left element separated by 12px vertically (y=40..54, x=15..120)
    for (let y = 40; y < 54; y++) {
      for (let x = 15; x < 120; x++) {
        map[y * w + x] = PIXEL_ACTUAL_ONLY;
      }
    }

    const regions = detectDiffRegions(map, w, h);
    expect(regions).toHaveLength(2);
  });

  it('keeps inline text with punctuation united on the same row and eliminates nested boxes', () => {
    const w = 400;
    const h = 120;
    const map = new Uint8Array(w * h);

    // Inline "49.9": three glyphs with 4px horizontal gaps (including a small bottom dot ".")
    const fill = (x0: number, y0: number, x1: number, y1: number, cls: number) => {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) map[y * w + x] = cls;
      }
    };
    fill(20, 20, 60, 56, PIXEL_DESIGN_ONLY);  // "49"
    fill(64, 48, 72, 56, PIXEL_DESIGN_ONLY);  // "."
    fill(76, 20, 100, 56, PIXEL_ACTUAL_ONLY); // "9"

    // Nested scenario on bottom row: outer spanning strip + inner island inside its bbox
    fill(20, 80, 120, 100, PIXEL_DESIGN_ONLY);
    fill(20, 100, 360, 114, PIXEL_ACTUAL_ONLY); // bottom bridge
    fill(200, 82, 260, 96, PIXEL_DESIGN_ONLY);  // island sitting inside outer bbox

    const regions = detectDiffRegions(map, w, h);
    // Should produce exactly 2 clean regions (top row united, bottom row united with no nested box)
    expect(regions).toHaveLength(2);
    const top = regions.find((r) => r.y < 60)!;
    expect(top.x).toBe(20);
    expect(top.x + top.width).toBe(100);

    // Badges rendered by buildAnnotationSvg must not overlap each other
    const svg = buildAnnotationSvg(w, h, regions).toString('utf8');
    expect(svg).toContain('#1');
    expect(svg).toContain('#2');
  });
});
