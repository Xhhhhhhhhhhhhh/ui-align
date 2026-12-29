import pc from 'picocolors';
import { renderCoordinateGrid } from '../core/cropper.js';

export async function runGridCommand(
  imagePath: string,
  opts: { output: string; step?: string; json: boolean }
): Promise<void> {
  const step = opts.step ? Number(opts.step) : undefined;
  if (step !== undefined && (Number.isNaN(step) || step < 10)) {
    throw new Error(`Invalid --step "${opts.step}". Expected number >= 10.`);
  }

  const res = await renderCoordinateGrid(imagePath, opts.output, { step });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.log();
  console.log(pc.bold('ui-align grid') + pc.dim(`  ${res.input}`));
  console.log(`  Image size:   ${pc.cyan(`${res.imageWidth} x ${res.imageHeight}`)}`);
  console.log(`  Grid step:    ${res.step}px (minor: ${Math.round(res.step / 2)}px)`);
  console.log(`  Saved to:     ${pc.cyan(res.output)}`);
  console.log();
}
