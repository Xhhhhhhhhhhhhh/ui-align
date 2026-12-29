import { describe, expect, it } from 'vitest';
import {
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
});
