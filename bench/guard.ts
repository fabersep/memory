// Real-home guard (feature 05, FR-05). A benchmark session runs with a temporary HOME, but an agent can still
// write to the maintainer's real home through an absolute path. The runner snapshots the maintainer's agent
// instruction and memory files before every cell and checks them after it: any change is restored, the
// changed copy is kept as evidence, and the run stops.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Files under the maintainer's real home that a benchmark session must never change. */
export const WATCHED = [
  '.claude/CLAUDE.md',
  '.claude/settings.json',
  '.gemini/GEMINI.md',
  '.codex/AGENTS.md',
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
  } catch {
    return null;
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
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(after, 'base64'));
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
