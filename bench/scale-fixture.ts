import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { type MemoryEntry } from '../src/types.js';

interface ScaleMemory {
  compiler: Pick<typeof import('../src/compiler.js'),
    'compileGlobalL0' | 'estimateTokens' | 'renderEntryFullBody' | 'renderGlobalL0'>;
  config: Pick<typeof import('../src/config.js'), 'defaultConfig' | 'saveConfig'>;
  frontmatter: Pick<typeof import('../src/frontmatter.js'), 'serializeEntryMarkdown'>;
}

const systems = [
  'billing', 'catalog', 'search', 'inventory', 'notifications',
  'accounts', 'orders', 'shipping', 'analytics', 'exports',
  'reports', 'media', 'sessions', 'checkout', 'pricing',
  'webhooks', 'support', 'audit', 'profiles', 'queues',
];
const operations = [
  'timeout', 'retry', 'pagination', 'rollback', 'maintenance',
  'migration', 'validation', 'monitoring', 'recovery', 'batching',
  'retention', 'archiving', 'throttling', 'routing', 'deployment',
];

export const queries = [
  { system: 'billing', direct: 'billing timeout', paraphrase: 'billing requests taking too long' },
  { system: 'catalog', direct: 'catalog timeout', paraphrase: 'catalog request deadline' },
  { system: 'search', direct: 'search timeout', paraphrase: 'search response time limit' },
  { system: 'inventory', direct: 'inventory timeout', paraphrase: 'inventory service stops responding' },
  { system: 'notifications', direct: 'notifications timeout', paraphrase: 'notifications waiting too long' },
];

export function buildScaleCorpus(
  size: number,
  budget: number,
  memory: ScaleMemory,
  listAll = false,
  reserveSearchTargets = true,
): MemoryEntry[] {
  const extendedOperations = [...operations, ...['api', 'worker', 'event', 'stream', 'admin', 'storage', 'edge']
    .flatMap((area) => operations.slice(0, 5).map((operation) => `${area}-${operation}`))];
  const entries = extendedOperations.flatMap((operation, row) => systems.map((system, column): MemoryEntry => {
    const id = `${system}-${operation}`;
    return {
      id,
      scope: 'team',
      filePath: `${id}.md`,
      type: 'rule',
      status: 'active',
      l0: 'none',
      summary: `Use the platform standard for ${system} ${operation}.`,
      body: [
        `For ${system} ${operation}, use configuration profile orbit-${23 + 7 * row + column}-${column + 2}.`,
        'Keep the override in the service configuration and include the chosen profile in the change description.',
        'Check the configured value in staging before enabling the change in production.',
      ].join(' '),
      tags: [system, operation],
      links: [],
    };
  })).slice(0, size);

  // Reserve the same five lookups for search at larger sizes (and component search
  // benchmarks). When reserveSearchTargets is false (e.g. the realistic 20-rule
  // store), every entry uses the default l0: line so progressive L0 expansion is
  // measured without artificially forced search-only targets.
  const candidates = reserveSearchTargets
    ? entries.filter((entry) => !queries.some(({ direct }) => entry.id === direct.replace(' ', '-')))
    : entries;
  for (const entry of candidates) {
    entry.l0 = 'line';
    if (listAll || memory.compiler.estimateTokens(memory.compiler.renderGlobalL0(entries, [])) <= budget) continue;
    entry.l0 = 'none';
    break;
  }
  return entries;
}

export function git(repo: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: repo,
    env: {
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Benchmark',
      GIT_AUTHOR_EMAIL: 'bench@example.invalid',
      GIT_COMMITTER_NAME: 'Benchmark',
      GIT_COMMITTER_EMAIL: 'bench@example.invalid',
    },
    stdio: 'pipe',
    timeout: 10_000,
  });
}

export function seedSpace(
  repo: string, entries: MemoryEntry[], memory: ScaleMemory,
) {
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q');
  for (const entry of entries) {
    fs.writeFileSync(path.join(repo, entry.filePath), memory.frontmatter.serializeEntryMarkdown(entry, entry.body));
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '--allow-empty', '-qm', 'Seed synthetic benchmark rules');
}

export function seedScaleStore(homeDir: string, entries: MemoryEntry[], memory: ScaleMemory) {
  const repo = path.join(homeDir, 'scale');
  const personal = path.join(homeDir, 'personal');
  seedSpace(repo, entries, memory);
  seedSpace(personal, [], memory);
  const config = memory.config.defaultConfig();
  config.userTag = 'bench';
  config.spacesMigrated = true;
  config.spaces = [
    { name: 'personal', uuid: 'bench-personal', path: personal, everywhere: true, isDefault: true, pushMode: 'never' },
    { name: 'scale', uuid: 'bench-scale', path: repo, everywhere: true },
  ];
  memory.config.saveConfig(config, homeDir);
  const compiled = memory.compiler.compileGlobalL0(config, { homeDir, checkOnly: true });
  if (!compiled.ok || compiled.output === undefined) {
    throw new Error(`Scale benchmark could not compile ${entries.length} rules: ${compiled.errors.join('; ')}`);
  }
  return { ...compiled, output: compiled.output };
}

export function renderFullScaleInstructions(entries: MemoryEntry[], memory: ScaleMemory): string {
  return '# Team rules\n\n' + entries.map(memory.compiler.renderEntryFullBody).join('\n\n') + '\n';
}
