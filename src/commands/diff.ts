import pc from 'picocolors';
import { parseRectString } from '../core/cropper.js';
import { compareImages } from '../core/red-blue-overlay.js';
import type { FitStrategy, OverlayMode, ThemePolarity } from '../core/types.js';

export interface DiffCommandOptions {
  output?: string;
  mode: OverlayMode;
  fit: FitStrategy;
  theme: 'auto' | ThemePolarity;
  threshold: string;
  aa: boolean;
  ignoreRect?: string[];
  legend: boolean;
  maxRegions: string;
  minMatch?: string;
  maxShift?: string;
  strictGate?: boolean;
  failUnder?: string;
  json: boolean;
}

export async function runDiffCommand(
  designPath: string,
  actualPath: string,
  opts: DiffCommandOptions
): Promise<void> {
  const threshold = Number(opts.threshold);
  if (Number.isNaN(threshold) || threshold < 0 || threshold > 1) {
    throw new Error(`Invalid --threshold "${opts.threshold}". Expected 0..1.`);
  }

  const maxRegions = Number(opts.maxRegions);
  if (Number.isNaN(maxRegions) || maxRegions < 1) {
    throw new Error(`Invalid --max-regions "${opts.maxRegions}". Expected >= 1.`);
  }

  const rawMinMatch = opts.failUnder ?? opts.minMatch ?? '90';
  const minMatch = Number(rawMinMatch);
  if (Number.isNaN(minMatch) || minMatch < 0 || minMatch > 100) {
    throw new Error(`Invalid --min-match "${rawMinMatch}". Expected 0..100.`);
  }

  const maxShift = Number(opts.maxShift ?? '3');
  if (Number.isNaN(maxShift) || maxShift < 0) {
    throw new Error(`Invalid --max-shift "${opts.maxShift}". Expected >= 0.`);
  }

  const ignoreRects = (opts.ignoreRect ?? []).map(parseRectString);

  const result = await compareImages(designPath, actualPath, {
    output: opts.output,
    mode: opts.mode,
    fit: opts.fit,
    theme: opts.theme,
    threshold,
    ignoreAA: opts.aa,
    ignoreRects,
    legend: opts.legend,
    maxRegions,
    minMatch,
    maxShift,
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log();
    console.log(
      pc.bold('ui-align diff') +
        pc.dim(`  (${result.width}x${result.height}, theme: ${result.theme})`)
    );
    console.log(
      `  Match rate: ${
        result.matchRate >= 95
          ? pc.green(pc.bold(`${result.matchRate.toFixed(2)}%`))
          : result.matchRate >= minMatch
            ? pc.yellow(pc.bold(`${result.matchRate.toFixed(2)}%`))
            : pc.red(pc.bold(`${result.matchRate.toFixed(2)}%`))
      }  ` +
        pc.dim(
          `(diff pixels: ${result.diffPixels.toLocaleString()} / ${result.totalPixels.toLocaleString()}, AA ignored: ${result.aaIgnoredPixels.toLocaleString()})`
        )
    );
    console.log(
      `  Gate:       ${
        result.gate.passed
          ? pc.green(pc.bold(`PASS (target >= ${result.gate.minMatch}%, max shift <= ${result.gate.maxShift}px)`))
          : pc.red(pc.bold(`FAIL (target >= ${result.gate.minMatch}%, max shift <= ${result.gate.maxShift}px)`))
      }`
    );
    if (!result.gate.passed) {
      for (const reason of result.gate.reasons) {
        console.log(pc.red(`    ✗ ${reason}`));
      }
    }
    console.log(
      `  Breakdown:  ${pc.red(`Design-only (Red): ${result.designOnlyPixels.toLocaleString()}`)}  |  ` +
        `${pc.blue(`Actual-only (Blue): ${result.actualOnlyPixels.toLocaleString()}`)}  |  ` +
        `${pc.magenta(`Color-diff (Purple): ${result.colorDiffPixels.toLocaleString()}`)}`
    );

    if (result.warnings.length > 0) {
      console.log();
      console.log(pc.yellow(pc.bold('  Warnings:')));
      for (const w of result.warnings) {
        console.log(pc.yellow(`    ! ${w}`));
      }
    }

    console.log();
    console.log(pc.bold('  Generated images:'));
    for (const [key, filePath] of Object.entries(result.outputs)) {
      if (filePath) {
        console.log(`    ${pc.cyan(key.padEnd(12))} ${filePath}`);
      }
    }

    if (result.regions.length > 0) {
      console.log();
      console.log(
        pc.bold(`  Top diff regions (${result.regions.length}):`)
      );
      for (const r of result.regions.slice(0, 10)) {
        const badge =
          r.kind === 'missing-in-actual'
            ? pc.red(r.kind)
            : r.kind === 'extra-in-actual'
              ? pc.blue(r.kind)
              : r.kind === 'color-mismatch'
                ? pc.magenta(r.kind)
                : pc.yellow(r.kind);
        const shiftInfo =
          r.shift && (r.shift.dx !== 0 || r.shift.dy !== 0)
            ? pc.cyan(
                `  shift=(${r.shift.dx >= 0 ? '+' : ''}${r.shift.dx}px, ${r.shift.dy >= 0 ? '+' : ''}${r.shift.dy}px)`
              )
            : '';
        console.log(
          `    #${String(r.id).padEnd(2)} [${r.x}, ${r.y}, ${r.width}x${r.height}]  ${badge}${shiftInfo}  ` +
            pc.dim(`(${r.diffPixels}px | R:${Math.round(r.designRatio * 100)}% B:${Math.round(r.actualRatio * 100)}% P:${Math.round(r.colorDiffRatio * 100)}%)`)
        );
      }
    } else {
      console.log();
      console.log(pc.green('  No significant visual differences detected!'));
    }
    console.log();
  }

  if (opts.strictGate && !result.gate.passed) {
    process.exitCode = 2;
  } else if (opts.failUnder !== undefined && result.matchRate < minMatch) {
    process.exitCode = 2;
  }
}
