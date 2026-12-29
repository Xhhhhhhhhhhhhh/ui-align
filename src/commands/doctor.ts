import pc from 'picocolors';
import { findBrowserExecutable } from '../core/capture.js';
import { checkInstalledSkills, findGlobalCliBinary } from '../core/installer.js';

export async function runDoctorCommand(opts: { json: boolean }): Promise<void> {
  const [statuses, browserPath, globalBin] = await Promise.all([
    checkInstalledSkills(),
    Promise.resolve(findBrowserExecutable()),
    Promise.resolve(findGlobalCliBinary()),
  ]);

  const installed = statuses.filter((s) => s.installed);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          nodeVersion: process.version,
          globalCliBinary: globalBin,
          browserExecutable: browserPath,
          installedCount: installed.length,
          installed,
          allTargets: statuses,
        },
        null,
        2
      )
    );
    return;
  }

  console.log();
  console.log(pc.bold('ui-align doctor'));
  console.log(`  Node.js:          ${pc.cyan(process.version)}`);
  console.log(
    `  Global CLI:       ${
      globalBin
        ? pc.green(globalBin)
        : pc.yellow('Not installed globally — run `npm install -g @xh36/ui-align` for offline agent sandboxes')
    }`
  );
  console.log(
    `  Capture browser:  ${
      browserPath
        ? pc.green(browserPath)
        : pc.yellow('Not detected (agents with built-in browsers still work; or install Chrome/Playwright)')
    }`
  );
  console.log();

  if (installed.length === 0) {
    console.log(
      pc.yellow('  No installed ui-align skills found in current project or home directory.')
    );
    console.log(pc.dim('  Run `npx @xh36/ui-align init --yes` to install across all agents.'));
  } else {
    console.log(pc.bold(`  Installed skills (${installed.length}):`));
    for (const s of installed) {
      const ok = s.valid ? pc.green('✓') : pc.red('✗');
      console.log(
        `    ${ok} [${s.scope.padEnd(7)}] ${s.agentName.padEnd(34)} ${pc.dim(`(${s.method}) ${s.targetPath}`)}`
      );
    }
  }
  console.log();
}
