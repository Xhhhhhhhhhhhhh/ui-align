import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AgentTarget {
  id: string;
  name: string;
  projectDir: string;
  globalDir: string;
  detectGlobalDirs: string[];
  detectProjectDirs: string[];
  isCanonical?: boolean;
}

export const SKILL_NAME = 'ui-align';

export const AGENT_TARGETS: AgentTarget[] = [
  {
    id: 'universal',
    name: 'Universal (Agent Skills Standard)',
    projectDir: '.agents/skills',
    globalDir: '.agents/skills',
    detectGlobalDirs: ['.agents'],
    detectProjectDirs: ['.agents'],
    isCanonical: true,
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    projectDir: '.claude/skills',
    globalDir: '.claude/skills',
    detectGlobalDirs: ['.claude'],
    detectProjectDirs: ['.claude'],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    projectDir: '.cursor/skills',
    globalDir: '.cursor/skills',
    detectGlobalDirs: ['.cursor'],
    detectProjectDirs: ['.cursor'],
  },
  {
    id: 'codex',
    name: 'OpenAI Codex',
    projectDir: '.codex/skills',
    globalDir: '.codex/skills',
    detectGlobalDirs: ['.codex'],
    detectProjectDirs: ['.codex'],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    projectDir: '.agent/skills',
    globalDir: '.gemini/antigravity/skills',
    detectGlobalDirs: ['.gemini/antigravity', '.gemini/config'],
    detectProjectDirs: ['.agent', '.agents'],
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    projectDir: '.gemini/skills',
    globalDir: '.gemini/skills',
    detectGlobalDirs: ['.gemini'],
    detectProjectDirs: ['.gemini'],
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    projectDir: '.windsurf/skills',
    globalDir: '.codeium/windsurf/skills',
    detectGlobalDirs: ['.codeium/windsurf', '.windsurf'],
    detectProjectDirs: ['.windsurf'],
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    projectDir: '.github/skills',
    globalDir: '.copilot/skills',
    detectGlobalDirs: ['.copilot'],
    detectProjectDirs: ['.github'],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    projectDir: '.opencode/skills',
    globalDir: '.config/opencode/skills',
    detectGlobalDirs: ['.config/opencode', '.opencode'],
    detectProjectDirs: ['.opencode'],
  },
  {
    id: 'cline',
    name: 'Cline',
    projectDir: '.cline/skills',
    globalDir: '.cline/skills',
    detectGlobalDirs: ['.cline'],
    detectProjectDirs: ['.cline'],
  },
  {
    id: 'roo',
    name: 'Roo Code',
    projectDir: '.roo/skills',
    globalDir: '.roo/skills',
    detectGlobalDirs: ['.roo'],
    detectProjectDirs: ['.roo'],
  },
  {
    id: 'trae',
    name: 'Trae',
    projectDir: '.trae/skills',
    globalDir: '.trae/skills',
    detectGlobalDirs: ['.trae'],
    detectProjectDirs: ['.trae'],
  },
  {
    id: 'kiro',
    name: 'Kiro',
    projectDir: '.kiro/skills',
    globalDir: '.kiro/skills',
    detectGlobalDirs: ['.kiro'],
    detectProjectDirs: ['.kiro'],
  },
  {
    id: 'amp',
    name: 'Amp',
    projectDir: '.amp/skills',
    globalDir: '.config/amp/skills',
    detectGlobalDirs: ['.config/amp', '.amp'],
    detectProjectDirs: ['.amp'],
  },
];

export function resolveAgentSkillPath(
  target: AgentTarget,
  scope: 'project' | 'global',
  options: { cwd?: string; homeDir?: string } = {}
): string {
  const base =
    scope === 'global'
      ? (options.homeDir ?? os.homedir())
      : (options.cwd ?? process.cwd());
  const relDir = scope === 'global' ? target.globalDir : target.projectDir;
  return path.join(base, relDir, SKILL_NAME);
}

export function detectInstalledAgents(
  options: { cwd?: string; homeDir?: string } = {}
): AgentTarget[] {
  const cwd = options.cwd ?? process.cwd();
  const home = options.homeDir ?? os.homedir();

  return AGENT_TARGETS.filter((target) => {
    if (target.isCanonical) return true;
    const hasGlobal = target.detectGlobalDirs.some((d) =>
      fs.existsSync(path.join(home, d))
    );
    const hasProject = target.detectProjectDirs.some((d) =>
      fs.existsSync(path.join(cwd, d))
    );
    return hasGlobal || hasProject;
  });
}

export function getAgentById(id: string): AgentTarget | undefined {
  return AGENT_TARGETS.find((a) => a.id === id);
}
