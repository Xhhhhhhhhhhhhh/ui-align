import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_TARGETS,
  detectInstalledAgents,
  getAgentById,
  resolveAgentSkillPath,
  SKILL_NAME,
  type AgentTarget,
} from '../registry/agents.js';

export interface InstallOptions {
  scope: 'project' | 'global';
  agents: 'auto' | 'all' | string[];
  copy?: boolean;
  cwd?: string;
  homeDir?: string;
  skillSourceDir?: string;
}

export interface InstalledEntry {
  agentId: string;
  agentName: string;
  targetPath: string;
  method: 'canonical' | 'symlink' | 'copy';
  status: 'installed' | 'updated';
}

export interface InstallResult {
  scope: 'project' | 'global';
  canonicalPath: string;
  entries: InstalledEntry[];
}

export function findGlobalCliBinary(): string | null {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const out = execFileSync(cmd, [SKILL_NAME], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const first = out.split(/\r?\n/).find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

export function resolveBundledSkillDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../skills', SKILL_NAME),
    path.resolve(here, '../../skills', SKILL_NAME),
    path.resolve(process.cwd(), 'skills', SKILL_NAME),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
      return dir;
    }
  }

  throw new Error(
    `Could not locate bundled ${SKILL_NAME}/SKILL.md directory. Checked:\n${candidates.join('\n')}`
  );
}

async function copyDirRecursive(src: string, dest: string): Promise<void> {
  await fsp.mkdir(dest, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      await fsp.copyFile(srcPath, destPath);
    }
  }
}

async function removePathIfExists(targetPath: string): Promise<boolean> {
  try {
    const stat = await fsp.lstat(targetPath);
    if (stat.isSymbolicLink() || stat.isFile()) {
      await fsp.unlink(targetPath);
    } else {
      await fsp.rm(targetPath, { recursive: true, force: true });
    }
    return true;
  } catch {
    return false;
  }
}

function selectTargets(
  agentsOpt: 'auto' | 'all' | string[],
  options: { cwd?: string; homeDir?: string }
): AgentTarget[] {
  if (agentsOpt === 'all') {
    return [...AGENT_TARGETS];
  }
  if (agentsOpt === 'auto') {
    return detectInstalledAgents(options);
  }

  const chosen: AgentTarget[] = [];
  const seen = new Set<string>();

  // Always include universal canonical source first
  const universal = getAgentById('universal');
  if (universal) {
    chosen.push(universal);
    seen.add(universal.id);
  }

  for (const rawId of agentsOpt) {
    const id = rawId.trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    const target = getAgentById(id);
    if (!target) {
      throw new Error(
        `Unknown agent "${id}". Valid agents: ${AGENT_TARGETS.map((a) => a.id).join(', ')}`
      );
    }
    chosen.push(target);
    seen.add(target.id);
  }

  return chosen;
}

export async function installSkill(
  options: InstallOptions
): Promise<InstallResult> {
  const sourceDir = options.skillSourceDir ?? resolveBundledSkillDir();
  const targets = selectTargets(options.agents, {
    cwd: options.cwd,
    homeDir: options.homeDir,
  });

  const canonicalTarget = AGENT_TARGETS.find((t) => t.isCanonical)!;
  const canonicalPath = resolveAgentSkillPath(canonicalTarget, options.scope, {
    cwd: options.cwd,
    homeDir: options.homeDir,
  });

  const existedCanonical = await removePathIfExists(canonicalPath);
  await copyDirRecursive(sourceDir, canonicalPath);

  const entries: InstalledEntry[] = [
    {
      agentId: canonicalTarget.id,
      agentName: canonicalTarget.name,
      targetPath: canonicalPath,
      method: 'canonical',
      status: existedCanonical ? 'updated' : 'installed',
    },
  ];

  for (const target of targets) {
    if (target.isCanonical) continue;

    const targetPath = resolveAgentSkillPath(target, options.scope, {
      cwd: options.cwd,
      homeDir: options.homeDir,
    });

    if (path.resolve(targetPath) === path.resolve(canonicalPath)) {
      continue;
    }

    const existed = await removePathIfExists(targetPath);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });

    let method: 'symlink' | 'copy' = options.copy ? 'copy' : 'symlink';
    if (!options.copy) {
      try {
        const relTarget = path.relative(path.dirname(targetPath), canonicalPath);
        await fsp.symlink(relTarget, targetPath, 'dir');
      } catch {
        // Fallback to copy if symlinks are unsupported (e.g., restricted Windows env)
        method = 'copy';
        await copyDirRecursive(canonicalPath, targetPath);
      }
    } else {
      await copyDirRecursive(canonicalPath, targetPath);
    }

    entries.push({
      agentId: target.id,
      agentName: target.name,
      targetPath,
      method,
      status: existed ? 'updated' : 'installed',
    });
  }

  return {
    scope: options.scope,
    canonicalPath,
    entries,
  };
}

export interface AgentDoctorStatus {
  agentId: string;
  agentName: string;
  scope: 'project' | 'global';
  targetPath: string;
  installed: boolean;
  valid: boolean;
  method: 'symlink' | 'directory' | 'missing';
}

export async function checkInstalledSkills(
  options: { cwd?: string; homeDir?: string } = {}
): Promise<AgentDoctorStatus[]> {
  const results: AgentDoctorStatus[] = [];

  for (const scope of ['project', 'global'] as const) {
    for (const target of AGENT_TARGETS) {
      const targetPath = resolveAgentSkillPath(target, scope, options);
      try {
        const lstat = await fsp.lstat(targetPath);
        const method = lstat.isSymbolicLink() ? 'symlink' : 'directory';
        const hasSkillMd = fs.existsSync(path.join(targetPath, 'SKILL.md'));
        results.push({
          agentId: target.id,
          agentName: target.name,
          scope,
          targetPath,
          installed: true,
          valid: hasSkillMd,
          method,
        });
      } catch {
        results.push({
          agentId: target.id,
          agentName: target.name,
          scope,
          targetPath,
          installed: false,
          valid: false,
          method: 'missing',
        });
      }
    }
  }

  return results;
}

export async function uninstallSkill(options: {
  scope: 'project' | 'global' | 'both';
  agents?: 'all' | string[];
  cwd?: string;
  homeDir?: string;
}): Promise<string[]> {
  const scopes: Array<'project' | 'global'> =
    options.scope === 'both' ? ['project', 'global'] : [options.scope];

  const targets =
    !options.agents || options.agents === 'all'
      ? AGENT_TARGETS
      : options.agents
          .map((id) => getAgentById(id.trim().toLowerCase()))
          .filter((a): a is AgentTarget => Boolean(a));

  const removed: string[] = [];
  for (const scope of scopes) {
    for (const target of targets) {
      const targetPath = resolveAgentSkillPath(target, scope, {
        cwd: options.cwd,
        homeDir: options.homeDir,
      });
      if (await removePathIfExists(targetPath)) {
        removed.push(targetPath);
      }
    }
  }

  return removed;
}
