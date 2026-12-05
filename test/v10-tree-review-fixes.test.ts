import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_CLIENTS, createCliModelClient } from '../src/summary-tree/clients.js';
import { validateSpaceName } from '../src/spaces.js';

test('review fix: a client that exits without reading stdin fails the call instead of crashing the process', async () => {
  const client = createCliModelClient({
    name: 'quits',
    command: process.execPath,
    args: ['-e', 'process.exit(3)'],
    promptMode: 'stdin',
    outputFormat: 'text',
  });
  // A large prompt makes the write outlive the child, which produces EPIPE on stdin.
  await assert.rejects(() => client.call('x'.repeat(4 * 1024 * 1024)), /exited with code 3/);
});

test('review fix: built-in clients use arguments the real CLIs accept and turn off MCP for Claude', () => {
  const claude = BUILTIN_CLIENTS.find((c) => c.name === 'claude')!;
  assert.ok(claude.disableToolsArgs!.includes('--strict-mcp-config'));
  const agy = BUILTIN_CLIENTS.find((c) => c.name === 'agy')!;
  assert.ok(!agy.args!.includes('chat'));
  assert.ok(!agy.disableToolsArgs!.includes('--no-tools'));
  assert.deepEqual(agy.args, ['--mode', 'plan']);
});

test('review fix: "cat" is a reserved space name (it is the category id prefix)', () => {
  assert.match(validateSpaceName('cat') || '', /reserved/);
});
