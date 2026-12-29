import * as p from '@clack/prompts';
import pc from 'picocolors';
import { findBrowserExecutable } from '../core/capture.js';
import { findGlobalCliBinary, installSkill } from '../core/installer.js';
import { AGENT_TARGETS, detectInstalledAgents } from '../registry/agents.js';

export interface InitCommandOptions {
  global?: boolean;
  project?: boolean;
  agents?: string;
  all?: boolean;
  copy?: boolean;
  yes?: boolean;
  json?: boolean;
}

export async function runInitCommand(opts: InitCommandOptions): Promise<void> {
  const nonInteractive = Boolean(
    opts.yes ||
      opts.json ||
      opts.all ||
      opts.agents ||
      !process.stdin.isTTY
  );

  let scope: 'project' | 'global' = opts.global
    ? 'global'
    : opts.project
      ? 'project'
      : 'global';

  let agentsSelection: 'auto' | 'all' | string[] = opts.all
    ? 'all'
    : opts.agents
      ? opts.agents === 'all' || opts.agents === 'auto'
        ? opts.agents
        : opts.agents.split(',').map((s) => s.trim()).filter(Boolean)
      : 'auto';

  let useCopy = Boolean(opts.copy);

  if (!nonInteractive) {
    p.intro(pc.bgCyan(pc.black(' @xh36/ui-align — Cross-Agent Skill Installer ')));

    if (!opts.global && !opts.project) {
      const chosenScope = await p.select({
        message: 'Where should the ui-align skill be installed?',
        options: [
          {
            value: 'global',
            label: 'Global (~/.agents/skills + all detected agents)',
            hint: 'Available in every project on this machine',
          },
          {
            value: 'project',
            label: 'Current project (./.agents/skills + project agent dirs)',
            hint: 'Shareable with your team via Git',
          },
        ],
      });
      if (p.isCancel(chosenScope)) {
        p.cancel('Installation cancelled.');
        return;
      }
      scope = chosenScope as 'project' | 'global';
    }

    const detected = detectInstalledAgents();
    const detectedIds = new Set(detected.map((a) => a.id));

    const targetMode = await p.select({
      message: 'Which AI agents should recognize ui-align?',
      options: [
        {
          value: 'all',
          label: `All supported agents (${AGENT_TARGETS.length} targets — Universal compatibility)`,
          hint: 'Claude Code, Cursor, Codex, Antigravity, Windsurf, Copilot, Gemini CLI, etc.',
        },
        {
          value: 'auto',
          label: `Detected agents on this machine (${detected.length} targets)`,
          hint: detected.map((a) => a.id).join(', '),
        },
        {
          value: 'custom',
          label: 'Select specific agents manually',
        },
      ],
    });

    if (p.isCancel(targetMode)) {
      p.cancel('Installation cancelled.');
      return;
    }

    if (targetMode === 'all') {
      agentsSelection = 'all';
    } else if (targetMode === 'auto') {
      agentsSelection = 'auto';
    } else {
      const picked = await p.multiselect({
        message: 'Select target agents (universal .agents/skills is always included):',
        options: AGENT_TARGETS.filter((t) => !t.isCanonical).map((t) => ({
          value: t.id,
          label: t.name,
          hint: detectedIds.has(t.id) ? 'detected' : undefined,
        })),
        initialValues: detected.filter((t) => !t.isCanonical).map((t) => t.id),
        required: false,
      });

      if (p.isCancel(picked)) {
        p.cancel('Installation cancelled.');
        return;
      }
      agentsSelection = picked as string[];
    }

    if (!opts.copy) {
      const linkMode = await p.select({
        message: 'How should agent directories link to the canonical skill?',
        options: [
          {
            value: 'symlink',
            label: 'Symlink to canonical .agents/skills/ui-align (Recommended)',
            hint: 'Single source of truth, zero drift',
          },
          {
            value: 'copy',
            label: 'Copy files independently into each agent directory',
          },
        ],
      });
      if (p.isCancel(linkMode)) {
        p.cancel('Installation cancelled.');
        return;
      }
      useCopy = linkMode === 'copy';
    }
  } else if (opts.yes && !opts.agents && !opts.all) {
    // One-click `--yes` defaults to all agents for universal out-of-the-box recognition
    agentsSelection = 'all';
  }

  const result = await installSkill({
    scope,
    agents: agentsSelection,
    copy: useCopy,
  });

  const globalBin = findGlobalCliBinary();
  const browserPath = findBrowserExecutable();

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ...result,
          globalCliBinary: globalBin,
          browserExecutable: browserPath,
          recommendedCommands: globalBin
            ? []
            : ['npm install -g @xh36/ui-align'],
        },
        null,
        2
      )
    );
    return;
  }

  console.log();
  console.log(
    pc.green(pc.bold(`✓ Installed ui-align skill (${result.scope} scope)`))
  );
  console.log(pc.dim(`  Canonical source: ${result.canonicalPath}`));
  console.log();
  for (const entry of result.entries) {
    const badge =
      entry.method === 'canonical'
        ? pc.cyan('[canonical]')
        : entry.method === 'symlink'
          ? pc.green('[symlink]  ')
          : pc.yellow('[copy]     ');
    console.log(`  ${badge} ${entry.agentName.padEnd(34)} ${pc.dim(entry.targetPath)}`);
  }

  console.log();
  console.log(pc.bold('Environment & Next Steps:'));
  if (globalBin) {
    console.log(`  ${pc.green('✓')} Global CLI ready: ${pc.dim(globalBin)}`);
  } else {
    console.log(
      `  ${pc.yellow('!')} ${pc.yellow(pc.bold('Global CLI not installed yet (Strongly Recommended)'))}`
    );
    console.log(
      pc.dim(
        '    Many AI Agents run commands inside an offline sandbox where `npx` cannot reach npm.'
      )
    );
    console.log(
      pc.dim(
        '    Install the CLI globally so every agent session can run `ui-align` offline:'
      )
    );
    console.log(`      ${pc.cyan('npm install -g @xh36/ui-align')}`);
  }

  if (browserPath) {
    console.log(`  ${pc.green('✓')} Fallback capture browser detected: ${pc.dim(browserPath)}`);
  } else {
    console.log(
      `  ${pc.yellow('!')} No local Chrome/Chromium/Edge detected for fallback \`ui-align capture\`.`
    );
    console.log(
      pc.dim(
        '    Agents with their own browser/DevTools still work; otherwise install Chrome or run:'
      )
    );
    console.log(`      ${pc.cyan('npx playwright install chromium')}`);
  }

  console.log();
  console.log(
    pc.dim('  Start a new Agent session so it reloads skills, then attach a design mockup image and ask to restyle or diff.')
  );
  console.log(
    pc.dim('  Verify anytime with: ') + pc.cyan(globalBin ? 'ui-align doctor' : 'npx @xh36/ui-align doctor')
  );
  console.log();
}
