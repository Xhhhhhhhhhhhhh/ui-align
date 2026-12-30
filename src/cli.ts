import { Command } from 'commander';
import pc from 'picocolors';
import { runCaptureCommand } from './commands/capture.js';
import { runCropCommand } from './commands/crop.js';
import { runDiffCommand } from './commands/diff.js';
import { runDoctorCommand } from './commands/doctor.js';
import { runGridCommand } from './commands/grid.js';
import { runInitCommand } from './commands/init.js';
import { runInspectCommand } from './commands/inspect.js';
import { runLocateCommand } from './commands/locate.js';
import { runUninstallCommand } from './commands/uninstall.js';
import { AGENT_TARGETS } from './registry/agents.js';

const program = new Command();

program
  .name('ui-align')
  .description(
    'Cross-agent Skill + CLI for visual UI fidelity comparison (Red = Design, Blue = Actual)'
  )
  .version('0.1.5');

program
  .command('diff <design> <actual>')
  .description(
    'Compare design mockup (Red) against actual page screenshot (Blue) and generate Red-Blue overlay images'
  )
  .option(
    '-o, --output <path>',
    'Output directory (for --mode all) or PNG file path (for single mode)'
  )
  .option(
    '-m, --mode <mode>',
    'Output mode: all | overlay | blend | diff-only | side-by-side | annotated',
    'all'
  )
  .option(
    '--fit <strategy>',
    'Dimension alignment: auto | strict | contain-top | scale-to-design',
    'auto'
  )
  .option('--theme <theme>', 'Canvas polarity: auto | light | dark', 'auto')
  .option('-t, --threshold <0..1>', 'Perceptual diff sensitivity threshold', '0.1')
  .option('--no-aa', 'Do not ignore anti-aliasing edge differences')
  .option(
    '--ignore-rect <x,y,w,h>',
    'Mask rectangle(s) from diff & matchRate (repeatable; useful for on-canvas design redlines or live widgets)',
    (val, prev: string[]) => [...prev, val],
    []
  )
  .option('--legend', 'Add a Red/Blue/Purple legend header bar on single overlays', false)
  .option('--max-regions <n>', 'Maximum number of diff bounding boxes to report', '20')
  .option('--min-match <percent>', 'Completion gate minimum matchRate percentage (default: 90)', '90')
  .option('--max-shift <px>', 'Completion gate maximum allowed per-region shift in canvas px (default: 3)', '3')
  .option('--strict-gate', 'Exit with code 2 when completion gate fails (matchRate < minMatch or shift > maxShift)', false)
  .option('--fail-under <percent>', 'Shorthand to set --min-match and exit with code 2 if matchRate is below this percentage')
  .option('--json', 'Output machine-readable JSON report', false)
  .action(async (design, actual, opts) => {
    await runDiffCommand(design, actual, opts);
  });

program
  .command('inspect <image>')
  .description(
    'Inspect design/screenshot dimensions, aspect ratio, theme polarity, and recommended browser viewports (1x/2x/3x)'
  )
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (image, opts) => {
    await runInspectCommand(image, opts);
  });

program
  .command('capture <url>')
  .description(
    'Fallback headless page screenshot tool (for agents without a built-in browser) with viewport/DPR sync and mock support'
  )
  .requiredOption('-o, --output <file>', 'Destination PNG path')
  .option(
    '-d, --design <image>',
    'Auto-derive logical viewport & DPR from the given design mockup image'
  )
  .option(
    '-s, --selector <css>',
    'Capture only the first DOM element matching this CSS selector (module-level screenshot)'
  )
  .option('-W, --width <px>', 'Logical viewport width')
  .option('-H, --height <px>', 'Logical viewport height')
  .option('--dpr <n>', 'Device scale factor (1, 2, 3)')
  .option('--full-page', 'Capture full scrollable page', false)
  .option('--wait <ms>', 'Extra wait time in ms after network/fonts/images settle')
  .option('--wait-for <selector>', 'Wait until CSS selector is visible before capture')
  .option('--animations', 'Keep CSS animations/transitions enabled', false)
  .option('--scrollbars', 'Keep browser scrollbars visible', false)
  .option('--freeze-time <iso>', 'Freeze Date.now() / new Date() to ISO timestamp')
  .option('--seed-random <n>', 'Deterministic seed for Math.random()')
  .option('--mock <file>', 'Path to JSON mock config (API routes, storage, CSS, hide, clicks, eval, crop)')
  .option('--css <styles>', 'Inject extra CSS before capture')
  .option(
    '--hide <selector>',
    'Hide matching DOM element(s) before screenshot (repeatable, e.g. floating widgets)',
    (val, prev: string[]) => [...prev, val],
    []
  )
  .option(
    '--click <selector>',
    'Click selector(s) before screenshot (repeatable)',
    (val, prev: string[]) => [...prev, val],
    []
  )
  .option(
    '--eval <js>',
    'Run JS snippet(s) in page context before screenshot (repeatable, e.g. toggle component state)',
    (val, prev: string[]) => [...prev, val],
    []
  )
  .option('--crop <x,y,w,h>', 'Losslessly crop captured PNG to exact physical pixel rect after screenshot')
  .option('--executable-path <path>', 'Explicit Chrome/Chromium/Edge binary path')
  .option('--timeout <ms>', 'Navigation/action timeout in ms', '30000')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (url, opts) => {
    await runCaptureCommand(url, opts);
  });

program
  .command('grid <image>')
  .description(
    'Overlay a pixel coordinate ruler and grid on an image so agents can read exact crop rectangles without guessing'
  )
  .requiredOption('-o, --output <file>', 'Destination PNG path')
  .option('--step <px>', 'Major grid interval in pixels (default: 100 or 50 for small images)')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (image, opts) => {
    await runGridCommand(image, opts);
  });

program
  .command('crop <image>')
  .description(
    'Crop an image by full-width horizontal band (--band) or rectangle (--rect), with optional auto-trim and green-box preview'
  )
  .requiredOption('-o, --output <file>', 'Destination cropped PNG path')
  .option('--rect <x,y,w,h>', 'Crop rectangle in pixels (x,y,width,height)')
  .option('--band <y1,y2>', 'Full-width horizontal band crop from y1 to y2 (preserves left/right margins)')
  .option('--trim', 'Auto-trim uniform outer background margin around the cropped component', false)
  .option('--trim-threshold <n>', 'RGB tolerance for --trim (default: 12)')
  .option('--preview <file>', 'Save a green-box verification preview overlaid on the source image')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (image, opts) => {
    await runCropCommand(image, opts);
  });

program
  .command('locate <template> <target>')
  .description(
    'Locate a cropped design module inside a full actual screenshot via multi-scale edge+luma template matching and crop it'
  )
  .requiredOption('-o, --output <file>', 'Destination cropped actual module PNG path')
  .option(
    '--axis <both|y|x>',
    'Search axis: y (lock X for full-width bands), both (2D standalone component), or x',
    'both'
  )
  .option('--search-rect <x,y,w,h>', 'Restrict search to this region on target (disambiguates repeated cards)')
  .option('--scale <factor>', 'Explicit scale factor to apply to target before matching')
  .option('--design-width <px>', 'Full design canvas width (auto-computes scale = designWidth / targetWidth)')
  .option('--design-dpr <n>', 'Design export DPR (use with --actual-dpr)')
  .option('--actual-dpr <n>', 'Actual screenshot DPR (use with --design-dpr)')
  .option('--pad <px>', 'Symmetric padding in pixels around the located crop', '0')
  .option('--preview <file>', 'Save a green-box verification preview (with orange runner-up if ambiguous)')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (template, target, opts) => {
    await runLocateCommand(template, target, opts);
  });

program
  .command('init')
  .aliases(['install', 'deploy'])
  .description(
    'One-click install of the ui-align Agent Skill across all supported AI coding agents'
  )
  .option('-g, --global', 'Install globally into user home directories')
  .option('-p, --project', 'Install into current project workspace directories')
  .option(
    '-a, --agents <list>',
    `Comma-separated agent IDs, "auto", or "all" (${AGENT_TARGETS.map((a) => a.id).join(', ')})`
  )
  .option('--all', 'Install into all supported agent directories')
  .option('--copy', 'Copy files instead of creating symlinks', false)
  .option('-y, --yes', 'Skip interactive prompts (installs globally to all agents by default)', false)
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (opts) => {
    await runInitCommand(opts);
  });

program
  .command('doctor')
  .description('Verify installed ui-align skills across agents and browser capture readiness')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (opts) => {
    await runDoctorCommand(opts);
  });

program
  .command('uninstall')
  .description('Remove installed ui-align skills from agent directories')
  .option('-g, --global', 'Remove from global user directories')
  .option('-p, --project', 'Remove from current project directories')
  .option('-a, --agents <list>', 'Comma-separated agent IDs or "all"', 'all')
  .option('--json', 'Output machine-readable JSON', false)
  .action(async (opts) => {
    await runUninstallCommand(opts);
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(pc.red(`Error: ${message}`));
  process.exit(1);
});
