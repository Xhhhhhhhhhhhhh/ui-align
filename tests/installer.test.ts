import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkInstalledSkills,
  installSkill,
  uninstallSkill,
} from '../src/core/installer.js';
import { AGENT_TARGETS } from '../src/registry/agents.js';

let sandboxRoot: string;
let fakeCwd: string;
let fakeHome: string;
const skillSourceDir = path.resolve(process.cwd(), 'skills/ui-align');

beforeEach(async () => {
  sandboxRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ui-align-install-'));
  fakeCwd = path.join(sandboxRoot, 'project');
  fakeHome = path.join(sandboxRoot, 'home');
  await fsp.mkdir(fakeCwd, { recursive: true });
  await fsp.mkdir(fakeHome, { recursive: true });
});

afterEach(async () => {
  if (sandboxRoot) {
    await fsp.rm(sandboxRoot, { recursive: true, force: true });
  }
});

describe('cross-agent skill installer', () => {
  it('installs canonical skill + symlinks across ALL agents in project scope and uninstalls cleanly', async () => {
    const res = await installSkill({
      scope: 'project',
      agents: 'all',
      cwd: fakeCwd,
      homeDir: fakeHome,
      skillSourceDir,
    });

    expect(res.entries).toHaveLength(AGENT_TARGETS.length);
    expect(fs.existsSync(path.join(res.canonicalPath, 'SKILL.md'))).toBe(true);
    expect(
      fs.existsSync(path.join(res.canonicalPath, 'references/mock-alignment.md'))
    ).toBe(true);

    const claudeEntry = res.entries.find((e) => e.agentId === 'claude-code');
    expect(claudeEntry?.method).toBe('symlink');
    expect(fs.existsSync(path.join(claudeEntry!.targetPath, 'SKILL.md'))).toBe(
      true
    );

    const statuses = await checkInstalledSkills({
      cwd: fakeCwd,
      homeDir: fakeHome,
    });
    const projectInstalled = statuses.filter(
      (s) => s.scope === 'project' && s.installed
    );
    expect(projectInstalled).toHaveLength(AGENT_TARGETS.length);
    expect(projectInstalled.every((s) => s.valid)).toBe(true);

    const removed = await uninstallSkill({
      scope: 'project',
      agents: 'all',
      cwd: fakeCwd,
      homeDir: fakeHome,
    });
    expect(removed).toHaveLength(AGENT_TARGETS.length);

    const afterStatuses = await checkInstalledSkills({
      cwd: fakeCwd,
      homeDir: fakeHome,
    });
    expect(afterStatuses.filter((s) => s.installed)).toHaveLength(0);
  });

  it('auto-detects installed agent dirs in global scope and supports --copy mode', async () => {
    await fsp.mkdir(path.join(fakeHome, '.claude'), { recursive: true });
    await fsp.mkdir(path.join(fakeHome, '.cursor'), { recursive: true });

    const res = await installSkill({
      scope: 'global',
      agents: 'auto',
      copy: true,
      cwd: fakeCwd,
      homeDir: fakeHome,
      skillSourceDir,
    });

    const ids = res.entries.map((e) => e.agentId);
    expect(ids).toContain('universal');
    expect(ids).toContain('claude-code');
    expect(ids).toContain('cursor');
    expect(ids).not.toContain('trae');

    const cursorEntry = res.entries.find((e) => e.agentId === 'cursor');
    expect(cursorEntry?.method).toBe('copy');
    const stat = await fsp.lstat(cursorEntry!.targetPath);
    expect(stat.isSymbolicLink()).toBe(false);
    expect(stat.isDirectory()).toBe(true);
  });
});
