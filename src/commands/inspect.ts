import pc from 'picocolors';
import { inspectImage } from '../core/image-loader.js';

export async function runInspectCommand(
  imagePath: string,
  opts: { json: boolean }
): Promise<void> {
  const info = await inspectImage(imagePath);

  if (opts.json) {
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  console.log();
  console.log(pc.bold('ui-align inspect') + pc.dim(`  ${info.path}`));
  console.log(`  Dimensions:   ${pc.cyan(`${info.width} x ${info.height}`)} (${info.aspectRatio})`);
  console.log(`  Format:       ${info.format} (${info.channels} channels)`);
  console.log(`  Theme:        ${info.theme} ${pc.dim(`(avg luma: ${info.averageLuma})`)}`);
  console.log();
  console.log(pc.bold('  Suggested browser viewports:'));
  for (const vp of info.suggestedViewports) {
    const marker = vp.likely ? pc.green('★') : pc.dim(' ');
    const note = vp.note ? pc.dim(` — ${vp.note}`) : '';
    console.log(
      `  ${marker} DPR ${vp.dpr}x  →  viewport ${pc.cyan(`${vp.width} x ${vp.height}`)}${note}`
    );
  }
  console.log();
}
