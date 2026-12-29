import pc from 'picocolors';
import {
  cropImage,
  parseBandString,
  parseRectString,
} from '../core/cropper.js';

export interface CropCommandOptions {
  output: string;
  rect?: string;
  band?: string;
  trim: boolean;
  trimThreshold?: string;
  preview?: string;
  json: boolean;
}

export async function runCropCommand(
  imagePath: string,
  opts: CropCommandOptions
): Promise<void> {
  if (opts.rect && opts.band) {
    throw new Error('Specify either --rect or --band, not both.');
  }

  const rect = opts.rect ? parseRectString(opts.rect) : undefined;
  const band = opts.band ? parseBandString(opts.band) : undefined;
  const trimThreshold = opts.trimThreshold
    ? Number(opts.trimThreshold)
    : undefined;

  const res = await cropImage(imagePath, {
    output: opts.output,
    rect,
    band,
    trim: opts.trim,
    trimThreshold,
    preview: opts.preview,
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.log();
  console.log(pc.bold('ui-align crop') + pc.dim(`  ${res.input}`));
  console.log(
    `  Source size:  ${res.sourceDimensions.width} x ${res.sourceDimensions.height}`
  );
  console.log(
    `  Crop rect:    ${pc.cyan(`[${res.cropRect.x}, ${res.cropRect.y}, ${res.cropRect.width}x${res.cropRect.height}]`)}` +
      (res.trimmed ? pc.dim(' (auto-trimmed)') : '')
  );
  console.log(`  Saved to:     ${pc.cyan(res.output)}`);
  if (res.preview) {
    console.log(`  Preview box:  ${pc.green(res.preview)}`);
  }
  console.log();
}
