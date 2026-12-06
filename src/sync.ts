import { getHomeDir } from './config.js';
import { compileGlobalL0 } from './compiler.js';
import { getHeadSha, gitPullFfOnly, hasRemote } from './git.js';
import { CompileTrigger } from './metrics.js';
import { reconcilePendingMoves } from './move.js';
import { getSpaces, isDefaultSpace } from './spaces.js';
import { UserConfig } from './types.js';
import { recordSuccessfulPull } from './personal-remote.js';

export interface SyncResult {
  ok: boolean;
  advanced: boolean;
  warnings: string[];
  errors: string[];
  recompiled: boolean;
}

export async function syncAllRoots(
  config: UserConfig,
  options: {
    homeDir?: string;
    timeoutMs?: number;
    recompile?: boolean;
    trigger?: CompileTrigger;
  } = {},
): Promise<SyncResult> {
  const homeDir = options.homeDir || getHomeDir();
  const timeoutMs = options.timeoutMs ?? 5000;
  const shouldRecompile = options.recompile !== false;
  const warnings: string[] = [];
  const errors: string[] = [];
  let advanced = false;

  // FR-12 (SPC-62, SPC-63): pull every configured space, whether or not active here;
  // one unreachable space never stops the others.
  const spaces = getSpaces(config);

  for (const space of spaces) {
    if (!hasRemote(space.path)) continue;

    const beforeSha = getHeadSha(space.path);
    const pull = await gitPullFfOnly(space.path, timeoutMs, { coalesce: true });
    if (!pull.ok) {
      const msg = `[${space.name}] ${pull.error || 'pull failed'}`;
      errors.push(msg);
      warnings.push(msg);
      continue;
    }
    if (isDefaultSpace(space)) recordSuccessfulPull(homeDir);
    const afterSha = getHeadSha(space.path);
    if (beforeSha !== afterSha) {
      advanced = true;
    }
  }

  // FR-13 (SPC-66, SPC-112, SPC-134): reconcile pending moves after pulling
  const moved = await reconcilePendingMoves(config, homeDir);
  warnings.push(...moved.warnings);
  errors.push(...moved.errors);

  let recompiled = false;
  if (shouldRecompile) {
    // Recompile using each space's last committed content even if one remote failed.
    const comp = compileGlobalL0(config, { homeDir, trigger: options.trigger || 'sync' });
    warnings.push(...(comp.engineWarnings || []));
    if (comp.ok) {
      recompiled = true;
    } else {
      errors.push(...comp.errors);
    }
  }

  return {
    ok: errors.length === 0,
    advanced,
    warnings,
    errors,
    recompiled,
  };
}
