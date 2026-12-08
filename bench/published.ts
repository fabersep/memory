import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PACKAGE = '@fabersep/memory';
export const VERSION = '0.11.0';

export function resolvePublishedFile(packageRoot: string, relative: string, role: string): string {
  const expected = path.join(packageRoot, relative);
  if (fs.realpathSync(expected) !== expected) {
    throw new Error(`Published package check failed for ${role}: expected the installed file`);
  }
  return expected;
}

export async function loadPublished(prefix: string, checkout: string, expectedVersion = VERSION) {
  const install = fs.realpathSync(prefix);
  const root = path.join(install, 'node_modules', PACKAGE);
  const relative = path.relative(fs.realpathSync(checkout), install);
  if (!relative.startsWith('../') && relative !== '..' && !path.isAbsolute(relative)) {
    throw new Error('Install the published package in a temporary prefix outside the checkout');
  }
  if (fs.realpathSync(root) !== root) throw new Error('Published package directory resolves elsewhere');
  const manifest = resolvePublishedFile(root, 'package.json', 'package manifest');
  const metadata = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (metadata.name !== PACKAGE || metadata.version !== expectedVersion || metadata.bin?.['faber-memory'] !== 'dist/src/cli.js') {
    throw new Error(`Expected published ${PACKAGE}@${expectedVersion}`);
  }
  const files = {
    cli: resolvePublishedFile(root, metadata.bin['faber-memory'], 'CLI'),
    compiler: resolvePublishedFile(root, 'dist/src/compiler.js', 'compiler'),
    mcp: resolvePublishedFile(root, 'dist/src/mcp.js', 'MCP server'),
    config: resolvePublishedFile(root, 'dist/src/config.js', 'configuration'),
    engines: resolvePublishedFile(root, 'dist/src/engines.js', 'engine instructions'),
    frontmatter: resolvePublishedFile(root, 'dist/src/frontmatter.js', 'entry serialization'),
    proposals: resolvePublishedFile(root, 'dist/src/proposals.js', 'proposal store'),
    store: resolvePublishedFile(root, 'dist/src/store.js', 'project resolver'),
    tree: resolvePublishedFile(root, 'dist/src/tree.js', 'tree validation'),
    treeValidation: resolvePublishedFile(root, 'dist/src/summary-tree/validate.js', 'tree fingerprints'),
  };
  const load = (file: string) => import(pathToFileURL(file).href);
  const compiler: typeof import('../src/compiler.js') = await load(files.compiler);
  const mcp: typeof import('../src/mcp.js') = await load(files.mcp);
  const config: typeof import('../src/config.js') = await load(files.config);
  const engines: typeof import('../src/engines.js') = await load(files.engines);
  const frontmatter: typeof import('../src/frontmatter.js') = await load(files.frontmatter);
  const proposals: typeof import('../src/proposals.js') = await load(files.proposals);
  const store: typeof import('../src/store.js') = await load(files.store);
  const tree: typeof import('../src/tree.js') = await load(files.tree);
  const treeValidation: typeof import('../src/summary-tree/validate.js') = await load(files.treeValidation);
  return {
    metadata: { package: PACKAGE, version: expectedVersion, root, files },
    compiler, mcp, config, engines, frontmatter, proposals, store, tree, treeValidation,
    cli(args: string[], env: NodeJS.ProcessEnv, cwd: string, timeoutMs = 20_000) {
      return execFileSync(process.execPath, [files.cli, ...args], {
        cwd, env, encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    },
  };
}

export type PublishedMemory = Awaited<ReturnType<typeof loadPublished>>;
