// S5 component benchmark. Runs locally with synthetic data and no agent CLI.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileGlobalL0, estimateTokens, renderEntryFullBody, renderGlobalL0 } from '../src/compiler.js';
import { defaultConfig, saveConfig } from '../src/config.js';
import { getEngineSpecs } from '../src/engines.js';
import { serializeEntryMarkdown } from '../src/frontmatter.js';
import { FaberMemoryMcpServer } from '../src/mcp.js';
import { type MemoryEntry } from '../src/types.js';
import { getPackageVersion } from '../src/version.js';

const sizes = [20, 100, 300];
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

const queries = [
  { system: 'billing', direct: 'billing timeout', paraphrase: 'billing requests taking too long' },
  { system: 'catalog', direct: 'catalog timeout', paraphrase: 'catalog request deadline' },
  { system: 'search', direct: 'search timeout', paraphrase: 'search response time limit' },
  { system: 'inventory', direct: 'inventory timeout', paraphrase: 'inventory service stops responding' },
  { system: 'notifications', direct: 'notifications timeout', paraphrase: 'notifications waiting too long' },
];

export function buildScaleCorpus(size: number, budget: number): MemoryEntry[] {
  const entries = operations.flatMap((operation, row) => systems.map((system, column): MemoryEntry => {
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

  // Reserve the same five lookups for search at every size. Fill the rest in
  // corpus order up to the real compiler's default budget.
  const candidates = entries.filter((entry) => !queries.some(({ direct }) => entry.id === direct.replace(' ', '-')));
  for (const entry of candidates) {
    entry.l0 = 'line';
    if (estimateTokens(renderGlobalL0(entries, [])) <= budget) continue;
    entry.l0 = 'none';
    break;
  }
  return entries;
}

function git(repo: string, ...args: string[]): void {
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

export function seedScaleStore(homeDir: string, entries: MemoryEntry[]) {
  const repo = path.join(homeDir, 'team');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q');
  for (const entry of entries) {
    fs.writeFileSync(path.join(repo, entry.filePath), serializeEntryMarkdown(entry, entry.body));
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '-qm', 'Seed synthetic benchmark rules');
  const config = defaultConfig();
  config.userTag = 'bench';
  config.roots.team = { uuid: 'bench-team', path: repo, scope: 'team' };
  saveConfig(config, homeDir);
  const compiled = compileGlobalL0(config, { homeDir, checkOnly: true });
  if (!compiled.ok || compiled.output === undefined) {
    throw new Error(`Scale benchmark could not compile ${entries.length} rules: ${compiled.errors.join('; ')}`);
  }
  return { ...compiled, output: compiled.output };
}

export function renderFullScaleInstructions(entries: MemoryEntry[]): string {
  return '# Team rules\n\n' + entries.map(renderEntryFullBody).join('\n\n') + '\n';
}

function measureSize(size: number) {
  const entries = buildScaleCorpus(size, defaultConfig().tokenBudget);
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-scale-'));
  try {
    const cwd = path.join(homeDir, 'workspace');
    fs.mkdirSync(cwd);
    const compiled = seedScaleStore(homeDir, entries);

    const server = new FaberMemoryMcpServer({ homeDir, cwd });
    const readTool = (name: string, args: Record<string, unknown>) => {
      const response = server.handleToolCall(name, args);
      if (response.isError) throw new Error(`Scale benchmark: ${name} failed`);
      return response.content[0].text;
    };
    const baseline = estimateTokens(renderFullScaleInstructions(entries));
    // Use a stable example path so the count doesn't depend on the host's temp directory.
    const instructions = getEngineSpecs()['claude-code'].renderBlock!('~/.config/faber-memory/state/MEMORY.md', '');
    const startup = compiled.estimatedTokens + estimateTokens(instructions) + estimateTokens(JSON.stringify(server.listTools()));
    const ranks = queries.map(({ direct, paraphrase }) => {
      const target = direct.replace(' ', '-');
      const lookup = (query: string) => {
        const searchArgs = { query };
        const search = readTool('memory_search', searchArgs);
        const payload: { results: { id: string }[] } = JSON.parse(search);
        const rank = payload.results.findIndex(({ id }) => id === target) + 1;
        const first = payload.results[0];
        if (!first) return { rank, tokens: estimateTokens(JSON.stringify(searchArgs)) + estimateTokens(search) };

        const getArgs = { ids: [first.id] };
        const get = readTool('memory_get', getArgs);
        const entry = entries.find(({ id }) => id === first.id);
        const fetched: { entries: { id: string; body: string }[] } = JSON.parse(get);
        if (!entry || fetched.entries[0]?.id !== entry.id || fetched.entries[0]?.body !== entry.body) {
          throw new Error(`Scale benchmark could not retrieve body for ${first.id}`);
        }
        return {
          rank,
          tokens: estimateTokens(JSON.stringify(searchArgs)) + estimateTokens(search)
            + estimateTokens(JSON.stringify(getArgs)) + estimateTokens(get),
        };
      };
      return { direct: lookup(direct), paraphrase: lookup(paraphrase) };
    });
    const directHits = ranks.filter(({ direct }) => direct.rank === 1).length;
    const paraphraseHits = ranks.filter(({ paraphrase }) => paraphrase.rank === 1).length;
    const paraphraseTop5 = ranks.filter(({ paraphrase }) => paraphrase.rank > 0 && paraphrase.rank <= 5).length;
    const lookupTokens = Math.round(ranks.reduce((sum, { direct }) => sum + direct.tokens, 0) / queries.length);
    return {
      size, baseline, indexed: entries.filter(({ l0 }) => l0 === 'line').length,
      l0: compiled.estimatedTokens, startup, lookupTokens, directHits, paraphraseHits, paraphraseTop5,
    };
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
}

export function renderScaleTable(): string {
  const rows = sizes.map(measureSize);
  return [
    '| Rules | Full Markdown | FaberSEP index | FaberSEP startup | Startup reduction | FaberSEP with one lookup | Direct top 1 | Paraphrase top 1 | Paraphrase top 5 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...rows.map((row) =>
      `| ${row.size} | ${row.baseline} | ${row.l0} (${row.indexed} rules) | ${row.startup} | `
      + `${Math.round(100 * (1 - row.startup / row.baseline))}% | ${row.startup + row.lookupTokens} | `
      + `${row.directHits}/${queries.length} | ${row.paraphraseHits}/${queries.length} | ${row.paraphraseTop5}/${queries.length} |`),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(`<!-- Scale benchmark v1 · FaberSEP Memory ${getPackageVersion()} · Node ${process.versions.node} -->`);
  console.log(renderScaleTable());
}
