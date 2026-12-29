export type ThemePolarity = 'light' | 'dark';

export type FitStrategy = 'auto' | 'strict' | 'contain-top' | 'scale-to-design';

export type SingleOverlayMode =
  | 'overlay'
  | 'blend'
  | 'diff-only'
  | 'side-by-side'
  | 'annotated';

export type OverlayMode = 'all' | SingleOverlayMode;

export interface SuggestedViewport {
  dpr: number;
  width: number;
  height: number;
  likely: boolean;
  note?: string;
}

export interface ImageInfo {
  path: string;
  width: number;
  height: number;
  format: string;
  channels: number;
  aspectRatio: string;
  theme: ThemePolarity;
  averageLuma: number;
  suggestedViewports: SuggestedViewport[];
}

export interface AlignedImages {
  width: number;
  height: number;
  design: Uint8Array;
  actual: Uint8Array;
  designOriginal: { width: number; height: number };
  actualOriginal: { width: number; height: number };
  designBounds: { width: number; height: number };
  actualBounds: { width: number; height: number };
  theme: ThemePolarity;
  scaleApplied: number;
  warnings: string[];
}

export type DiffRegionKind =
  | 'shift'
  | 'missing-in-actual'
  | 'extra-in-actual'
  | 'color-mismatch';

export interface DiffRegion {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  area: number;
  diffPixels: number;
  designOnlyPixels: number;
  actualOnlyPixels: number;
  colorDiffPixels: number;
  designRatio: number;
  actualRatio: number;
  colorDiffRatio: number;
  kind: DiffRegionKind;
  summary: string;
}

export interface DiffOutputs {
  overlay?: string;
  blend?: string;
  diffOnly?: string;
  sideBySide?: string;
  annotated?: string;
}

export interface DiffRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DiffOptions {
  output?: string;
  mode?: OverlayMode;
  fit?: FitStrategy;
  theme?: 'auto' | ThemePolarity;
  threshold?: number;
  ignoreAA?: boolean;
  ignoreRects?: DiffRect[];
  legend?: boolean;
  maxRegions?: number;
}

export interface DiffResult {
  width: number;
  height: number;
  designOriginal: { width: number; height: number };
  actualOriginal: { width: number; height: number };
  totalPixels: number;
  ignoredPixels: number;
  diffPixels: number;
  designOnlyPixels: number;
  actualOnlyPixels: number;
  colorDiffPixels: number;
  aaIgnoredPixels: number;
  diffRatio: number;
  matchRate: number;
  theme: ThemePolarity;
  warnings: string[];
  regions: DiffRegion[];
  outputs: DiffOutputs;
}
