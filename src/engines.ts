import * as os from 'node:os';
import * as path from 'node:path';

export const BLOCK_START = '<!-- faber-memory:start -->';
export const BLOCK_END = '<!-- faber-memory:end -->';
export const TOOL_GUIDANCE_LINE =
  'Use the faber-memory MCP tools: memory_search and memory_get for the details behind these lines; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.';
export const PROJECT_HINT_LINE = 'Project memory: run npx @fabersep/memory init';

export type EngineName = 'claude-code' | 'claude-desktop' | 'antigravity' | 'cursor' | 'codex';

export interface EngineSpec {
  name: EngineName;
  label: string;
  verifiedImport: boolean;
  gap: boolean;
  instructionFile?: (userHome: string) => string;
  mcpConfigFile?: (userHome: string) => string;
  mcpFormat?: 'json' | 'toml';
  renderBlock?: (compiledL0Path: string) => string;
}

function renderReadInstructionBlock(l0Path: string): string {
  return `${BLOCK_START}\nAt session start, read ${l0Path} (global L0 memory).\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`;
}

export function getEngineSpecs(): Record<EngineName, EngineSpec> {
  return {
    'claude-code': {
      name: 'claude-code',
      label: 'Claude Code',
      verifiedImport: true,
      gap: false,
      instructionFile: (home) => path.join(home, '.claude', 'CLAUDE.md'),
      mcpConfigFile: (home) => path.join(home, '.claude.json'),
      renderBlock: (l0Path) =>
        `${BLOCK_START}\n@${l0Path}\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`,
    },
    'claude-desktop': {
      name: 'claude-desktop',
      label: 'Claude Desktop',
      verifiedImport: false,
      gap: false,
      mcpConfigFile: (home) =>
        process.platform === 'darwin'
          ? path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
          : path.join(home, '.config', 'Claude', 'claude_desktop_config.json'),
    },
    antigravity: {
      name: 'antigravity',
      label: 'Antigravity',
      verifiedImport: true,
      gap: false,
      instructionFile: (home) => path.join(home, '.gemini', 'GEMINI.md'),
      mcpConfigFile: (home) => path.join(home, '.gemini', 'config', 'mcp_config.json'),
      renderBlock: renderReadInstructionBlock,
    },
    cursor: {
      name: 'cursor',
      label: 'Cursor',
      verifiedImport: false,
      gap: true,
      mcpConfigFile: (home) => path.join(home, '.cursor', 'mcp.json'),
    },
    // Codex CLI and the Codex desktop app share ~/.codex: global AGENTS.md
    // (no @-import, so an explicit read instruction like Antigravity) and
    // MCP servers in config.toml.
    codex: {
      name: 'codex',
      label: 'Codex',
      verifiedImport: false,
      gap: false,
      instructionFile: (home) => path.join(home, '.codex', 'AGENTS.md'),
      mcpConfigFile: (home) => path.join(home, '.codex', 'config.toml'),
      mcpFormat: 'toml',
      renderBlock: renderReadInstructionBlock,
    },
  };
}

export function getUserHome(): string {
  return process.env.FABER_USER_HOME || os.homedir();
}
