// Real-home guard (feature 05, FR-05). A benchmark session runs with a temporary HOME, but an agent can still
// write to the maintainer's real home through an absolute path. The runner snapshots the maintainer's agent
// instruction and memory files before every cell and checks them after it: any change is restored, the
// changed copy is kept as evidence, and the run stops.
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Files under the maintainer's real home that a benchmark session must never change. */
export const WATCHED = [
  '.claude/CLAUDE.md',
  '.claude/settings.json',
  '.gemini/GEMINI.md',
  '.gemini/config/mcp_config.json',
  '.gemini/antigravity-cli/settings.json',
  '.codex/AGENTS.md',
  '.codex/AGENTS.override.md',
  '.codex/config.toml',
  'AGENTS.md',
  'CLAUDE.md',
  '.config/faber-memory/config.json',
];

export interface HomeSnapshot {
  home: string;
  files: Record<string, string | null>; // relative path -> base64 content, null when absent
}

function read(file: string): string | null {
  try {
    return fs.readFileSync(file).toString('base64');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function snapshotHome(home: string, watched: string[] = WATCHED): HomeSnapshot {
  const files: Record<string, string | null> = {};
  for (const rel of watched) files[rel] = read(path.join(home, rel));
  return { home, files };
}

/**
 * Compares the home with its snapshot. Every changed file is copied to `evidenceDir` (when given) and put back
 * as it was; a file that appeared is removed. Returns the changed relative paths, empty when nothing changed.
 */
export function restoreHome(snap: HomeSnapshot, evidenceDir?: string): string[] {
  const changed: string[] = [];
  for (const [rel, before] of Object.entries(snap.files)) {
    const file = path.join(snap.home, rel);
    const after = read(file);
    if (after === before) continue;
    changed.push(rel);
    if (evidenceDir && after !== null) {
      const out = path.join(evidenceDir, 'real-home-after', rel);
      fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
      fs.writeFileSync(out, Buffer.from(after, 'base64'), { mode: 0o600 });
    }
    if (before === null) fs.rmSync(file, { force: true });
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(before, 'base64'));
    }
  }
  return changed;
}

/** Claude Code settings that deny file tools any path under the real home (a second line behind the snapshot). */
export function denyRealHome(realHome: string): string[] {
  const abs = '/' + realHome.replace(/^\/+/, '');
  return ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].map((t) => `${t}(/${abs}/**)`);
}

const ROLES: Record<string, string> = {
  '.claude/CLAUDE.md': 'Claude user instructions',
  '.claude/settings.json': 'Claude user settings',
  '.gemini/GEMINI.md': 'Gemini user instructions',
  '.gemini/config/mcp_config.json': 'Antigravity MCP servers',
  '.gemini/antigravity-cli/settings.json': 'Antigravity CLI settings',
  '.codex/AGENTS.md': 'Codex user instructions',
  '.codex/AGENTS.override.md': 'Codex user instruction override',
  '.codex/config.toml': 'Codex user settings',
  'AGENTS.md': 'home agent instructions',
  'CLAUDE.md': 'home Claude instructions',
  '.config/faber-memory/config.json': 'Memory configuration',
};

export class HomeGuard {
  private readonly marker: string;

  constructor(private readonly home: string, private readonly state: string,
    private readonly watched = WATCHED, private readonly roles = ROLES) {
    fs.mkdirSync(state, { recursive: true, mode: 0o700 });
    this.marker = path.join(state, 'unfinished.json');
  }

  reconcile(): void {
    if (!fs.existsSync(this.marker)) return;
    const lock: { pid: number; before: HomeSnapshot } = JSON.parse(fs.readFileSync(this.marker, 'utf8'));
    if (lock.before.home !== this.home) throw new Error('Real-home recovery requires the original home');
    try {
      process.kill(lock.pid, 0);
      throw new Error('A benchmark session owns the real-home guard');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
    const current = snapshotHome(this.home, Object.keys(lock.before.files));
    const roles = this.changedRoles(lock.before, current);
    const recovery = fs.mkdtempSync(path.join(this.state, 'recovery-'));
    fs.writeFileSync(path.join(recovery, 'before.json'), JSON.stringify(lock.before), { mode: 0o600 });
    fs.writeFileSync(path.join(recovery, 'observed.json'), JSON.stringify(current), { mode: 0o600 });
    throw new Error(`Unfinished session requires owner recovery: ${roles.join(', ') || 'no file changes observed'}`);
  }

  run<T>(evidenceDir: string, launch: () => T): { result: T; changedRoles: string[] } {
    const before = snapshotHome(this.home, this.watched);
    const staged = path.join(this.state, `snapshot-${randomUUID()}.json`);
    fs.writeFileSync(staged, JSON.stringify({ pid: process.pid, before }), { mode: 0o600, flush: true });
    try {
      fs.linkSync(staged, this.marker);
    } finally {
      fs.unlinkSync(staged);
    }
    let changedRoles: string[] = [];
    let result: T;
    try {
      result = launch();
    } finally {
      try {
        changedRoles = this.changedRoles(before, snapshotHome(this.home, this.watched));
        restoreHome(before, evidenceDir);
      } catch (error) {
        const roles = changedRoles.join(', ');
        throw new Error(
          `Real-home restore failed${roles ? ` for ${roles}` : ''}; all stages require owner recovery`,
          { cause: error },
        );
      }
      fs.unlinkSync(this.marker);
    }
    return { result, changedRoles };
  }

  async runAsync<T>(evidenceDir: string, launch: () => Promise<T>): Promise<{ result: T; changedRoles: string[] }> {
    const before = snapshotHome(this.home, this.watched);
    const staged = path.join(this.state, `snapshot-${randomUUID()}.json`);
    fs.writeFileSync(staged, JSON.stringify({ pid: process.pid, before }), { mode: 0o600, flush: true });
    try {
      fs.linkSync(staged, this.marker);
    } finally {
      fs.unlinkSync(staged);
    }
    let changedRoles: string[] = [];
    let result: T;
    try {
      result = await launch();
    } finally {
      try {
        changedRoles = this.changedRoles(before, snapshotHome(this.home, this.watched));
        restoreHome(before, evidenceDir);
      } catch (error) {
        const roles = changedRoles.join(', ');
        throw new Error(
          `Real-home restore failed${roles ? ` for ${roles}` : ''}; all stages require owner recovery`,
          { cause: error },
        );
      }
      fs.unlinkSync(this.marker);
    }
    return { result, changedRoles };
  }

  private changedRoles(before: HomeSnapshot, after: HomeSnapshot): string[] {
    return Object.keys(before.files).filter((key) => before.files[key] !== after.files[key])
      .map((key) => this.roles[key] ?? 'protected file');
  }
}
