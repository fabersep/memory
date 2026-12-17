import * as os from 'node:os';
import * as path from 'node:path';

export const BLOCK_START = '<!-- faber-memory:start -->';
export const BLOCK_END = '<!-- faber-memory:end -->';
/** 15 FR-02: deterministic compiler-emitted notes shared across inline and import engines. */
export const ALL_EXPANDED_NOTE =
  '> Every active entry in this index is shown in full above (`###` sections). Apply them directly without calling memory_search or memory_get unless you need pending proposals.';
export const PROJECT_ALL_EXPANDED_NOTE =
  '> Every active entry in this project index is shown in full above (`###` sections). Apply them directly without calling memory_search or memory_get.';
export const PARTIAL_EXPANDED_NOTE =
  '> Entries shown as `###` sections above are already complete — apply them directly without fetching them again. Use memory_search or memory_get only for one-line summaries or unlisted topics.';
/** 16 FR-01: fixed layer note under the index title when a one-line entry or category is shown. */
export const LAYER_NOTE =
  '> This is the layer 0 memory index. Entries listed as `- id (type): summary` have fuller instructions or details. Before acting, fetch all entries that govern the task and whose bodies you have not yet seen, together in one `memory_get` call using `ids`. Apply complete `###` entries directly. Search for relevant topics missing from the index.';
/** 16 FR-02: fixed line when active search-only entries exist and nothing is listed as one line. */
export const SEARCH_ONLY_LINE =
  '> Some active entries are available only through `memory_search`. Search for relevant topics missing from this index.';
/** 16 FR-04: fixed layer guidance in the MCP initialize instructions. */
export const MCP_LAYER_INSTRUCTIONS =
  'FaberSEP Memory keeps rules in layers. When your instructions include its startup index, entries listed there as one line are summaries of fuller entries; before acting, fetch the full text of every entry that governs the task and that you have not seen, together in one memory_get call. When no startup index is loaded, first call memory_search with the task\'s topics, then fetch the missing bodies of the matches that govern the task in one memory_get call.';
/** 16 FR-03 (amends 06 FR-09): the fixed tool guidance line in engine instruction files. */
export const TOOL_GUIDANCE_LINE =
  'Use the faber-memory MCP tools: memory_get for the full text of entries the startup index lists as one line, memory_search for topics it does not list; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.';
/** 15 FR-02: non-contradictory footer for inline blocks whose compiled index is fully expanded. */
export const ALL_EXPANDED_TOOL_GUIDANCE_LINE =
  'All active entries in this index are shown in full above — apply them directly; use memory_search or memory_get only for pending proposals. When you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.';
export const PROJECT_HINT_LINE = 'Project memory: run npx @fabersep/memory init';
/** 09 FR-06 / 11 FR-08: Codex has no additive project file, so its global block asks for the project index. */
export const PROJECT_INDEX_LINE =
  'When this session is inside a Git repository, call memory_get with id "index:project" once at the start to load the project index; outside a Git repository skip it.';
/** 14 FR-01: above this many folders the Codex block keeps the general project-index line. */
export const MAX_LISTED_PROJECT_FOLDERS = 20;

/**
 * 14 FR-01: the Codex project-index line. No line when no remembered folder has enabled
 * spaces; a list of those folders up to the cap; the general line above it.
 */
export function renderProjectIndexLine(projectFolders: readonly string[]): string | undefined {
  if (projectFolders.length === 0) return undefined;
  if (projectFolders.length > MAX_LISTED_PROJECT_FOLDERS) return PROJECT_INDEX_LINE;
  return (
    'When this session\'s working folder is one of these folders or inside one of them, call memory_get with id "index:project" once at the start to load the project index; elsewhere skip it: ' +
    // JSON-quoted, so a folder name with a line break or quotes stays one data value.
    projectFolders.map((folder) => JSON.stringify(folder)).join(', ')
  );
}

/** Context an engine block may depend on besides the compiled index. */
export interface EngineBlockContext {
  /** 14 FR-01: remembered project folders that have at least one enabled space. */
  projectFolders: readonly string[];
}

export type EngineName = 'claude-code' | 'claude-desktop' | 'antigravity' | 'cursor' | 'codex';

export interface EngineSpec {
  name: EngineName;
  label: string;
  verifiedImport: boolean;
  gap: boolean;
  instructionFile?: (userHome: string) => string;
  mcpConfigFile?: (userHome: string) => string;
  mcpFormat?: 'json' | 'toml';
  /**
   * 09 FR-06: the instruction file cannot import another file, so the managed block
   * holds the compiled startup index text itself.
   */
  inlineIndex?: boolean;
  /** 09 FR-06: known size limit of the engine's global instruction file, in bytes. */
  instructionSizeLimit?: number;
  /** 09 FR-07: the MCP configuration supports per-tool approval. */
  perToolApproval?: boolean;
  renderBlock?: (compiledL0Path: string, compiledL0Text: string, context?: EngineBlockContext) => string;
}

/** 09 FR-06 / 15 FR-02: the managed block of an engine without file import. */
export function renderInlineIndexBlock(compiledL0Text: string, projectIndexLine?: string): string {
  const guidance =
    !projectIndexLine && compiledL0Text.includes(ALL_EXPANDED_NOTE)
      ? ALL_EXPANDED_TOOL_GUIDANCE_LINE
      : TOOL_GUIDANCE_LINE;
  const lines = [BLOCK_START, compiledL0Text.trimEnd(), guidance];
  if (projectIndexLine) lines.push(projectIndexLine);
  lines.push(BLOCK_END);
  return lines.join('\n');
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
      // Antigravity rules files are capped at 24,000 bytes (checked with Antigravity CLI 1.5.24).
      inlineIndex: true,
      instructionSizeLimit: 24000,
      renderBlock: (_l0Path, l0Text) => renderInlineIndexBlock(l0Text),
    },
    cursor: {
      name: 'cursor',
      label: 'Cursor',
      verifiedImport: false,
      gap: true,
      mcpConfigFile: (home) => path.join(home, '.cursor', 'mcp.json'),
    },
    // Codex CLI and the Codex desktop app share ~/.codex: global AGENTS.md
    // (no @-import, so the index is written into the block) and MCP servers in
    // config.toml. The global AGENTS.md is read whole; project_doc_max_bytes caps
    // only project files, which the tool never writes (codex-cli 0.173.0).
    codex: {
      name: 'codex',
      label: 'Codex',
      verifiedImport: false,
      gap: false,
      instructionFile: (home) => path.join(home, '.codex', 'AGENTS.md'),
      mcpConfigFile: (home) => path.join(home, '.codex', 'config.toml'),
      mcpFormat: 'toml',
      inlineIndex: true,
      perToolApproval: true,
      renderBlock: (_l0Path, l0Text, context) =>
        renderInlineIndexBlock(l0Text, renderProjectIndexLine(context?.projectFolders ?? [])),
    },
  };
}

export function getUserHome(): string {
  return process.env.FABER_USER_HOME || os.homedir();
}

/** 09 FR-06: one plain warning when a written instruction file exceeds the engine's known limit. */
export function instructionSizeWarning(spec: EngineSpec, filePath: string, content: string): string | undefined {
  if (!spec.instructionSizeLimit) return undefined;
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes <= spec.instructionSizeLimit) return undefined;
  return `${spec.label}: ${filePath} is ${bytes.toLocaleString('en-US')} bytes, over ${spec.label}'s ${spec.instructionSizeLimit.toLocaleString('en-US')}-byte limit per rules file; ${spec.label} may not load all of it. Trim the startup index (fewer "line" entries) or the rest of the file.`;
}
