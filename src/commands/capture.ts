import pc from 'picocolors';
import { capturePage } from '../core/capture.js';
import { parseRectString } from '../core/cropper.js';

export interface CaptureCommandOptions {
  output: string;
  design?: string;
  selector?: string;
  width?: string;
  height?: string;
  dpr?: string;
  fullPage: boolean;
  wait?: string;
  waitFor?: string;
  animations: boolean;
  scrollbars: boolean;
  freezeTime?: string;
  seedRandom?: string;
  mock?: string;
  css?: string;
  hide?: string[];
  click?: string[];
  eval?: string[];
  crop?: string;
  executablePath?: string;
  timeout?: string;
  json: boolean;
}

export async function runCaptureCommand(
  url: string,
  opts: CaptureCommandOptions
): Promise<void> {
  const result = await capturePage({
    url,
    output: opts.output,
    design: opts.design,
    selector: opts.selector,
    width: opts.width ? Number(opts.width) : undefined,
    height: opts.height ? Number(opts.height) : undefined,
    dpr: opts.dpr ? Number(opts.dpr) : undefined,
    fullPage: opts.fullPage,
    waitMs: opts.wait ? Number(opts.wait) : undefined,
    waitFor: opts.waitFor,
    disableAnimations: !opts.animations,
    hideScrollbars: !opts.scrollbars,
    freezeTime: opts.freezeTime,
    randomSeed: opts.seedRandom ? Number(opts.seedRandom) : undefined,
    mockFile: opts.mock,
    css: opts.css,
    hideSelectors: opts.hide,
    clicks: opts.click,
    evalScripts: opts.eval,
    crop: opts.crop ? parseRectString(opts.crop) : undefined,
    executablePath: opts.executablePath,
    timeout: opts.timeout ? Number(opts.timeout) : undefined,
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log();
  console.log(pc.bold('ui-align capture') + pc.dim(`  ${result.url}`));
  console.log(`  Saved to:    ${pc.cyan(result.output)}`);
  console.log(
    `  Viewport:    ${result.viewport.width}x${result.viewport.height} @${result.dpr}x` +
      (result.fullPage ? ' (fullPage)' : '')
  );
  if (result.selector) {
    console.log(
      `  Selector:    ${pc.cyan(result.selector)}` +
        (result.elementBoundingBox
          ? pc.dim(
              ` [${result.elementBoundingBox.x}, ${result.elementBoundingBox.y}, ${result.elementBoundingBox.width}x${result.elementBoundingBox.height}]`
            )
          : '')
    );
  }
  console.log(
    `  Output PNG:  ${result.actualImageDimensions.width}x${result.actualImageDimensions.height}`
  );
  if (result.cropApplied) {
    const c = result.cropApplied;
    console.log(`  Crop rect:   [${c.x}, ${c.y}, ${c.width}x${c.height}]`);
  }
  if (result.appliedMocks > 0) {
    console.log(`  Mock routes: ${result.appliedMocks} intercepted`);
  }
  console.log(`  Browser:     ${pc.dim(result.executablePath)}`);
  console.log();
}
