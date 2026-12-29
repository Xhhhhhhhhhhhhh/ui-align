import pc from 'picocolors';
import { uninstallSkill } from '../core/installer.js';

export async function runUninstallCommand(opts: {
  global?: boolean;
  project?: boolean;
  agents?: string;
  json?: boolean;
}): Promise<void> {
  const scope =
    opts.global && opts.project
      ? 'both'
      : opts.global
        ? 'global'
        : opts.project
          ? 'project'
          : 'both';

  const agents =
    !opts.agents || opts.agents === 'all'
      ? 'all'
      : opts.agents.split(',').map((s) => s.trim()).filter(Boolean);

  const removed = await uninstallSkill({ scope, agents });

  if (opts.json) {
    console.log(JSON.stringify({ scope, removed }, null, 2));
    return;
  }

  console.log();
  if (removed.length === 0) {
    console.log(pc.yellow('No ui-align skill installations found to remove.'));
  } else {
    console.log(pc.green(pc.bold(`✓ Removed ${removed.length} ui-align skill installation(s):`)));
    for (const p of removed) {
      console.log(`  ${pc.dim(p)}`);
    }
  }
  console.log();
}
