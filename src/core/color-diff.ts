/**
 * Perceptual YIQ color difference & anti-aliasing detection.
 * Based on Kotsarenko & Ramos (2010) and V. Vysniauskas (2009).
 */

function blendChannel(c: number, a: number): number {
  return 255 + (c - 255) * a;
}

export function colorDelta(
  img1: Uint8Array,
  img2: Uint8Array,
  k: number,
  m: number,
  yOnly = false
): number {
  let r1 = img1[k] ?? 0;
  let g1 = img1[k + 1] ?? 0;
  let b1 = img1[k + 2] ?? 0;
  let a1 = img1[k + 3] ?? 255;

  let r2 = img2[m] ?? 0;
  let g2 = img2[m + 1] ?? 0;
  let b2 = img2[m + 2] ?? 0;
  let a2 = img2[m + 3] ?? 255;

  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;

  if (a1 < 255) {
    const alpha = a1 / 255;
    r1 = blendChannel(r1, alpha);
    g1 = blendChannel(g1, alpha);
    b1 = blendChannel(b1, alpha);
  }

  if (a2 < 255) {
    const alpha = a2 / 255;
    r2 = blendChannel(r2, alpha);
    g2 = blendChannel(g2, alpha);
    b2 = blendChannel(b2, alpha);
  }

  const y1 = r1 * 0.29889531 + g1 * 0.58662247 + b1 * 0.11448223;
  const y2 = r2 * 0.29889531 + g2 * 0.58662247 + b2 * 0.11448223;
  const y = y1 - y2;

  if (yOnly) return y;

  const i =
    (r1 * 0.59597799 - g1 * 0.2741761 - b1 * 0.32180189) -
    (r2 * 0.59597799 - g2 * 0.2741761 - b2 * 0.32180189);
  const q =
    (r1 * 0.21147017 - g1 * 0.52261711 + b1 * 0.31114694) -
    (r2 * 0.21147017 - g2 * 0.52261711 + b2 * 0.31114694);

  const delta = 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
  return y1 > y2 ? -delta : delta;
}

function hasManySiblings(
  img: Uint8Array,
  x1: number,
  y1: number,
  width: number,
  height: number,
  channelTolerance = 6
): boolean {
  const x0 = Math.max(x1 - 1, 0);
  const y0 = Math.max(y1 - 1, 0);
  const x2 = Math.min(x1 + 1, width - 1);
  const y2 = Math.min(y1 + 1, height - 1);
  const pos = (y1 * width + x1) * 4;
  let zeroes = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;

  const r0 = img[pos] ?? 0;
  const g0 = img[pos + 1] ?? 0;
  const b0 = img[pos + 2] ?? 0;
  const a0 = img[pos + 3] ?? 255;

  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue;
      const pos2 = (y * width + x) * 4;
      if (
        Math.abs(r0 - (img[pos2] ?? 0)) <= channelTolerance &&
        Math.abs(g0 - (img[pos2 + 1] ?? 0)) <= channelTolerance &&
        Math.abs(b0 - (img[pos2 + 2] ?? 0)) <= channelTolerance &&
        Math.abs(a0 - (img[pos2 + 3] ?? 255)) <= channelTolerance
      ) {
        zeroes++;
        if (zeroes > 2) return true;
      }
    }
  }
  return false;
}

export function isAntiAliased(
  img: Uint8Array,
  x1: number,
  y1: number,
  width: number,
  height: number,
  img2: Uint8Array,
  options: { channelTolerance?: number; lumaZeroTolerance?: number } = {}
): boolean {
  const channelTolerance = options.channelTolerance ?? 6;
  const lumaZeroTolerance = options.lumaZeroTolerance ?? 3;
  const x0 = Math.max(x1 - 1, 0);
  const y0 = Math.max(y1 - 1, 0);
  const x2 = Math.min(x1 + 1, width - 1);
  const y2 = Math.min(y1 + 1, height - 1);
  const pos = (y1 * width + x1) * 4;
  let zeroes = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
  let min = 0;
  let max = 0;
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;

  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue;
      const delta = colorDelta(img, img, pos, (y * width + x) * 4, true);

      if (Math.abs(delta) <= lumaZeroTolerance) {
        zeroes++;
        if (zeroes > 2) return false;
      } else if (delta < min) {
        min = delta;
        minX = x;
        minY = y;
      } else if (delta > max) {
        max = delta;
        maxX = x;
        maxY = y;
      }
    }
  }

  if (min === 0 || max === 0) return false;

  return (
    (hasManySiblings(img, minX, minY, width, height, channelTolerance) &&
      hasManySiblings(img2, minX, minY, width, height, channelTolerance)) ||
    (hasManySiblings(img, maxX, maxY, width, height, channelTolerance) &&
      hasManySiblings(img2, maxX, maxY, width, height, channelTolerance))
  );
}
