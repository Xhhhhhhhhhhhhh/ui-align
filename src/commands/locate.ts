import pc from 'picocolors';
import { parseRectString } from '../core/cropper.js';
import { locateAndCrop, type LocateAxis } from '../core/locator.js';

export interface LocateCommandOptions {
  output: string;
  axis: LocateAxis;
  searchRect?: string;
  scale?: string;
  designDpr?: string;
  actualDpr?: string;
  designWidth?: string;
  pad?: string;
  preview?: string;
  json: boolean;
}

export async function runLocateCommand(
  templatePath: string,
  targetPath: string,
  opts: LocateCommandOptions
): Promise<void> {
  const searchRect = opts.searchRect
    ? parseRectString(opts.searchRect)
    : undefined;

  const res = await locateAndCrop(templatePath, targetPath, {
    output: opts.output,
    axis: opts.axis,
    searchRect,
    scale: opts.scale ? Number(opts.scale) : undefined,
    designDpr: opts.designDpr ? Number(opts.designDpr) : undefined,
    actualDpr: opts.actualDpr ? Number(opts.actualDpr) : undefined,
    designWidth: opts.designWidth ? Number(opts.designWidth) : undefined,
    pad: opts.pad ? Number(opts.pad) : undefined,
    preview: opts.preview,
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.log();
  console.log(pc.bold('ui-align locate') + pc.dim(`  (axis: ${res.axis})`));
  console.log(
    `  Match rect:   ${pc.cyan(`[${res.match.x}, ${res.match.y}, ${res.match.width}x${res.match.height}]`)}  ` +
      `score: ${
        res.match.score >= 0.7
          ? pc.green(pc.bold(res.match.score.toFixed(4)))
          : res.match.score >= 0.45
            ? pc.yellow(pc.bold(res.match.score.toFixed(4)))
            : pc.red(pc.bold(res.match.score.toFixed(4)))
      }`
  );
  if (res.scaleApplied !== 1) {
    console.log(
      `  Scale:        ${res.scaleApplied}x (${res.targetOriginalDimensions.width}x${res.targetOriginalDimensions.height} → ${res.targetScaledDimensions.width}x${res.targetScaledDimensions.height})`
    );
  }
  if (res.runnerUp) {
    console.log(
      pc.dim(
        `  Runner-up:    [${res.runnerUp.x}, ${res.runnerUp.y}] score: ${res.runnerUp.score.toFixed(4)}`
      )
    );
  }
  console.log(`  Saved to:     ${pc.cyan(res.output)}`);
  if (res.preview) {
    console.log(`  Preview box:  ${pc.green(res.preview)}`);
  }

  if (res.warnings.length > 0) {
    console.log();
    console.log(pc.yellow(pc.bold('  Warnings:')));
    for (const w of res.warnings) {
      console.log(pc.yellow(`    ! ${w}`));
    }
  }
  console.log();
}
