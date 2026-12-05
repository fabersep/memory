// S5 component benchmark. Runs locally with synthetic data and no agent CLI.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileGlobalL0, estimateTokens, renderEntryFullBody, renderGlobalL0 } from '../src/compiler.js';
import { defaultConfig, saveConfig } from '../src/config.js';
import { getEngineSpecs } from '../src/engines.js';
import { serializeEntryMarkdown } from '../src/frontmatter.js';
import { FaberMemoryMcpServer } from '../src/mcp.js';
import { buildScaleCorpus, queries, renderFullScaleInstructions, seedScaleStore } from './scale-fixture.js';
import { getPackageVersion } from '../src/version.js';

const sizes = [20, 100, 300];
const localScale = {
  compiler: { compileGlobalL0, estimateTokens, renderEntryFullBody, renderGlobalL0 },
  config: { defaultConfig, saveConfig },
  frontmatter: { serializeEntryMarkdown },
};

function measureSize(size: number) {
  const entries = buildScaleCorpus(size, defaultConfig().tokenBudget, localScale);
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-scale-'));
  try {
    const cwd = path.join(homeDir, 'workspace');
    fs.mkdirSync(cwd);
    const compiled = seedScaleStore(homeDir, entries, localScale);

    const server = new FaberMemoryMcpServer({ homeDir, cwd });
    const readTool = (name: string, args: Record<string, unknown>) => {
      const response = server.handleToolCall(name, args);
      if (response.isError) throw new Error(`Scale benchmark: ${name} failed`);
      return response.content[0].text;
    };
    const baseline = estimateTokens(renderFullScaleInstructions(entries, localScale));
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
