import { dueForReview } from './audit.js';
import * as path from 'node:path';
import { engines, InstructionHistory } from './instruction-history.js';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { estimateTokens, isL0ExpandEnabled, renderSpacesIndex } from './compiler.js';
import { getCompiledL0Path, getConfigPath, getHomeDir, loadConfig } from './config.js';
import { getDefaultBranch, getHeadSha, getUncommittedFiles, gitSync, hasRemote, isEmptyRemoteClone, isGitRepo, readHeadFile } from './git.js';
import { scanHygiene } from './hygiene.js';
import { BLOCK_END, BLOCK_START, classifyMcpEntry, codexMcpEntry, getEngineSpecs, getUserHome, hasCodexTomlEntry, instructionSizeWarning, missingCodexApprovals } from './init.js';
import { engineBlockContext, extractManagedBlockText, inlineIndexEngines } from './engine-blocks.js';
import { CompileMetricEvent, readMetrics } from './metrics.js';
import { getAheadInfo, getUnpushedReminder, readPersonalRemoteState } from './personal-remote.js';
import { listAllProposals } from './proposals.js';
import { checkMovesForDoctor } from './move.js';
import { checkProjectBlocksForDoctor } from './project-index.js';
import { countRecentDirectSaves, DIRECT_SAVE_RECENT_DAYS, isDirectUserSaveOn } from './direct-save.js';
import {
  getActiveSpacesForProject,
  getGlobalSpacesInSectionOrder,
  getSpaceDisplayName,
  getSpaces,
  projectFoldersWithEnabledSpaces,
} from './spaces.js';
import { L0_CHURN_WARN_THRESHOLD } from './stats.js';
import { loadScopeFromHead, loadSpaceFromHead, PROJECT_MEMORY_REL_DIR, resolveProjectRoot } from './store.js';
import {
  CATEGORY_ID_PREFIX,
  entriesToTreeItems,
  estimateTreeTokens,
  getSpaceTreeStatus,
  getTreeLimitsFromConfig,
  loadSpaceTreeFromHead,
  makeMemoryItemLineRenderer,
  resolveTreeClient,
} from './tree.js';
import { renderTreeSection } from './summary-tree/index.js';
import { MemoryEntry, UserConfig } from './types.js';
import { c, hr } from './ui.js';

export type DoctorStatus = 'PASS' | 'WARN' | 'FAIL';

export interface DoctorCheckResult {
  id: string;
  name: string;
  status: DoctorStatus;
  details: string[];
  hint?: string;
}

export interface DoctorReport {
  schemaVersion: number;
  strict: boolean;
  overall: DoctorStatus;
  exitCode: number;
  checks: DoctorCheckResult[];
}

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function extractManagedBlock(content: string): string | null {
  const startIdx = content.indexOf(BLOCK_START);
  if (startIdx === -1) return null;
  const endIdx = content.indexOf(BLOCK_END, startIdx + BLOCK_START.length);
  if (endIdx === -1) return null;
  return content.slice(startIdx + BLOCK_START.length, endIdx);
}

/** The `faber-memory` MCP entry in an engine's JSON config, or undefined when there is none. */
function readFaberMemoryMcpEntry(filePath: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers?: Record<string, unknown>;
    };
    const entry = raw && typeof raw === 'object' && raw.mcpServers && typeof raw.mcpServers === 'object'
      ? raw.mcpServers['faber-memory']
      : undefined;
    if (entry === undefined) return undefined;
    return entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
  } catch {
    return undefined;
  }
}

/** The same for Codex's TOML config; a table without a readable command counts as the user's own. */
function readCodexMcpEntry(filePath: string): Record<string, unknown> | undefined {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return codexMcpEntry(raw) ?? (hasCodexTomlEntry(raw) ? {} : undefined);
  } catch {
    return undefined;
  }
}

// 02 FR-06 amendment: memory indexes an engine file loads outside the managed block.
function extraMemoryIndexes(filePath: string, engine: 'claude-code' | 'antigravity'): string[] {
  if (!fs.existsSync(filePath)) return [];
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  const start = content.indexOf(BLOCK_START);
  const end = start === -1 ? -1 : content.indexOf(BLOCK_END, start + BLOCK_START.length);
  const outside = start !== -1 && end !== -1 ? content.slice(0, start) + content.slice(end + BLOCK_END.length) : content;
  const found = new Set<string>();
  if (engine === 'claude-code') {
    for (const m of outside.matchAll(/^\s*@(\S*MEMORY\.md)\s*$/gim)) found.add(m[1]);
  } else {
    for (const m of outside.matchAll(/(?:^|[\s`'"(])([~$\w./\\-]*[\/\\]MEMORY\.md)\b/gim)) found.add(m[1]);
  }
  return [...found];
}

export function runDoctor(options: {
  strict?: boolean;
  homeDir?: string;
  userHome?: string;
  cwd?: string;
  nowMs?: number;
} = {}): DoctorReport {
  const homeDir = options.homeDir || getHomeDir();
  const userHome = options.userHome || getUserHome();
  const cwd = options.cwd || process.cwd();
  const nowMs = options.nowMs ?? Date.now();
  const strict = Boolean(options.strict);

  const checks: DoctorCheckResult[] = [];

  // 1. Config & Git roots health
  let config: UserConfig | null = null;
  const cfgPath = getConfigPath(homeDir);
  const configDetails: string[] = [];
  let configStatus: DoctorStatus = 'PASS';
  let configHint: string | undefined;

  if (!fs.existsSync(cfgPath)) {
    configStatus = 'FAIL';
    configDetails.push(`Config file not found at ${cfgPath}.`);
    configHint = 'Run "faber-memory setup" to initialize your memory configuration.';
  } else {
    try {
      config = loadConfig(homeDir);
    } catch {
      configStatus = 'FAIL';
      configDetails.push(`Config file at ${cfgPath} is corrupt or unparseable JSON.`);
      configHint = 'Fix or recreate config.json (or run "faber-memory setup" after backing it up).';
    }
  }

  const projRes = resolveProjectRoot(undefined, cwd);

  if (config) {
    const hasPersonal = Boolean(config.roots.personal);
    const hasTeam = Boolean(config.roots.team);

    if (!hasPersonal && !hasTeam) {
      configStatus = 'FAIL';
      configDetails.push('Neither personal nor team memory root is configured.');
      configHint = 'Run "faber-memory setup" to configure a personal or team memory root.';
    } else {
      const configuredRoots = [config.roots.personal, config.roots.team].filter(Boolean);
      for (const root of configuredRoots) {
        if (!root) continue;
        if (!fs.existsSync(root.path)) {
          configStatus = 'FAIL';
          configDetails.push(`${root.scope} root path does not exist: ${root.path}`);
          configHint = `Restore the ${root.scope} repo or update its path with "faber-memory config set-path ${root.scope} <path>".`;
          continue;
        }
        if (!isGitRepo(root.path)) {
          configStatus = 'FAIL';
          configDetails.push(`${root.scope} root is not a valid Git repository: ${root.path}`);
          configHint = `Re-initialize the ${root.scope} root with "faber-memory setup".`;
          continue;
        }
        const sha = getHeadSha(root.path);
        if (!sha && isEmptyRemoteClone(root.path)) {
          // 11 FR-17: an empty remote is a known state, not a broken root.
          if (configStatus !== 'FAIL') configStatus = 'WARN';
          configDetails.push(`${root.scope} root remote is empty; no commit to read yet: ${root.path}`);
          if (!configHint) configHint = `Push a first commit to the ${root.scope} remote, then run "faber-memory sync".`;
          continue;
        }
        if (!sha) {
          configStatus = 'FAIL';
          configDetails.push(`${root.scope} root has no valid HEAD commit: ${root.path}`);
          configHint = `Create an initial commit in ${root.path}.`;
          continue;
        }
        configDetails.push(`${root.scope} root OK (HEAD ${sha.slice(0, 8)}).`);
        const uncommitted = getUncommittedFiles(root.path);
        if (uncommitted.length > 0) {
          if (configStatus !== 'FAIL') configStatus = 'WARN';
          configDetails.push(
            `${root.scope} root has ${uncommitted.length} uncommitted file(s): ${uncommitted.slice(0, 5).join(', ')}`,
          );
          if (!configHint) {
            configHint = `Commit or discard uncommitted edits in the ${root.scope} memory root.`;
          }
        }
      }

      if (!hasPersonal && hasTeam) {
        if (configStatus !== 'FAIL') configStatus = 'WARN';
        configDetails.push('Team root is configured, but no personal memory root is configured.');
        if (!configHint) {
          configHint = 'Run "faber-memory setup" if you also want a personal memory root.';
        }
      }

      if (projRes.source !== 'none' && projRes.projectRoot) {
        const projUncommitted = getUncommittedFiles(projRes.projectRoot, PROJECT_MEMORY_REL_DIR);
        if (projUncommitted.length > 0) {
          if (configStatus !== 'FAIL') configStatus = 'WARN';
          configDetails.push(
            `project memory has ${projUncommitted.length} uncommitted file(s): ${projUncommitted.slice(0, 5).join(', ')}`,
          );
          if (!configHint) {
            configHint = 'Commit pending project memory files in .faber/memory/ to activate them.';
          }
        }
      }
    }
  }

  // 13 FR-04 / PLE-14: a non-boolean l0Expand is ignored by compile (default on); say so here.
  if (config) {
    const rawExpand = readRawConfigField(cfgPath, 'l0Expand');
    if (rawExpand !== undefined && typeof rawExpand !== 'boolean') {
      if (configStatus !== 'FAIL') configStatus = 'WARN';
      configDetails.push(
        `Setting l0Expand is ${JSON.stringify(rawExpand)}, not true or false; compile uses the default (true).`,
      );
      if (!configHint) configHint = 'Set "l0Expand" in config.json to true or false, or remove it.';
    }
  }

  checks.push({
    id: 'config-and-roots',
    name: 'Config & Git roots',
    status: configStatus,
    details: configDetails,
    ...(configHint ? { hint: configHint } : {}),
  });

  // Load active spaces once (read-only from HEAD; never standalone cwd fallback)
  const globalSpaces = config ? getGlobalSpacesInSectionOrder(config) : [];
  const activeSpaces = config ? getActiveSpacesForProject(config, projRes.projectId) : [];
  const loadedSpaces = activeSpaces
    .filter((s) => isGitRepo(s.path))
    .map((s) => ({ space: s, loaded: loadSpaceFromHead(s) }));
  const globalLoadedSpaces = globalSpaces
    .filter((s) => isGitRepo(s.path))
    .map((s) => ({ space: s, loaded: loadSpaceFromHead(s) }));
  const projectScope =
    projRes.source !== 'none' && projRes.projectRoot && projRes.memoryDir && isGitRepo(projRes.projectRoot)
      ? loadScopeFromHead(projRes.projectRoot, 'project', PROJECT_MEMORY_REL_DIR)
      : undefined;

  // Entries due for review (17 FR-08): information only, never changes the overall status.
  {
    const due = dueForReview(
      [
        ...loadedSpaces.flatMap((s) => s.loaded.entries),
        ...(projectScope ? projectScope.entries : []),
      ],
      nowMs,
    );
    if (due.length > 0) {
      const shown = due.slice(0, 5).map((e) => `${e.space ?? e.scope}:${e.id} (review_at ${e.review_at})`);
      const details = [`${due.length} entr${due.length === 1 ? 'y is' : 'ies are'} due for review: ${shown.join(', ')}.`];
      if (due.length > 5) details.push(`${due.length - 5} more not shown.`);
      checks.push({
        id: 'review-due',
        name: 'Entries due for review',
        status: 'PASS',
        details,
        hint: 'Run "faber-memory audit" for the full list.',
      });
    }
  }

  // 2. Compiled L0 health
  const l0Path = getCompiledL0Path(homeDir);
  const l0Details: string[] = [];
  let l0Status: DoctorStatus = 'PASS';
  let l0Hint: string | undefined;

  if (!config) {
    l0Status = 'FAIL';
    l0Details.push('Skipped because config.json could not be loaded.');
    l0Hint = 'Fix config.json first, then run "faber-memory compile".';
  } else if (!fs.existsSync(l0Path)) {
    l0Status = 'FAIL';
    l0Details.push(`Compiled L0 MEMORY.md is missing at ${l0Path}.`);
    l0Hint = 'Run "faber-memory compile" to generate compiled L0 MEMORY.md.';
  } else {
    const onDiskText = fs.readFileSync(l0Path, 'utf8');
    const onDiskTokens = estimateTokens(onDiskText);
    const rendered = renderSpacesIndex(
      globalLoadedSpaces.map(({ space, loaded }) => ({
        name: space.name,
        label: getSpaceDisplayName(space),
        entries: loaded.entries,
      })),
      {
        budget: config.tokenBudget,
        expand: isL0ExpandEnabled(config),
        guidanceScope: 'global',
        hasProjectEnabledSpaces: projectFoldersWithEnabledSpaces(config).length > 0,
      },
    );

    if (rendered.pinnedOverflow) {
      l0Status = 'FAIL';
      l0Details.push(
        `Compiled L0 pinned entries exceed token budget (${rendered.pinnedTokens} > ${config.tokenBudget} estimated tokens) across spaces: ${rendered.overflowSpaces.join(', ')}.`,
      );
      l0Hint = 'Move lower-priority entries to l0: line or none, then run "faber-memory compile".';
    } else if (sha256(onDiskText) !== sha256(rendered.output)) {
      l0Status = 'WARN';
      l0Details.push(
        `Compiled L0 MEMORY.md is stale (differs from current committed HEAD global spaces).`,
      );
      l0Hint = 'Run "faber-memory compile" to refresh compiled L0 MEMORY.md.';
    } else {
      l0Details.push(
        `Compiled L0 is up to date (${rendered.entryTokens}/${config.tokenBudget} entry tokens, ${onDiskTokens} total).`,
      );
    }
  }

  checks.push({
    id: 'compiled-l0',
    name: 'Compiled L0',
    status: l0Status,
    details: l0Details,
    ...(l0Hint ? { hint: l0Hint } : {}),
  });

  // 3. Schema, ID & hygiene integrity (does NOT repeat Check 2's over-budget check)
  const integrityDetails: string[] = [];
  let integrityStatus: DoctorStatus = 'PASS';
  let integrityHint: string | undefined;

  if (!config) {
    integrityStatus = 'FAIL';
    integrityDetails.push('Skipped because config.json could not be loaded.');
    integrityHint = 'Fix config.json first.';
  } else {
    const scopesToCheck = [
      ...loadedSpaces.map(({ space, loaded }) => ({ label: space.name, sc: loaded })),
      ...(projectScope ? [{ label: 'project', sc: projectScope }] : []),
    ];
    const activeIdsBySpace = new Map<string, Set<string>>();

    for (const { label, sc } of scopesToCheck) {
      for (const err of sc.errors) {
        integrityStatus = 'FAIL';
        integrityDetails.push(`[${label}] ${err.filePath}: ${err.message}`);
      }

      const seenInScope = new Set<string>();
      for (const entry of sc.entries) {
        const hygiene = scanHygiene(`${entry.summary}\n${entry.body}`);
        if (hygiene.length > 0) {
          integrityStatus = 'FAIL';
          integrityDetails.push(
            `[${label}] ${entry.filePath}: ${hygiene.map((h) => h.category).join(', ')} hygiene violation (${hygiene.length} finding(s)).`,
          );
        }
        if (entry.status === 'active') {
          if (seenInScope.has(entry.id)) {
            integrityStatus = 'FAIL';
            integrityDetails.push(`Duplicate active ID "${entry.id}" within ${label}.`);
          }
          seenInScope.add(entry.id);
        }
      }
      activeIdsBySpace.set(label, seenInScope);
    }

    // 11 FR-10 (SPC-54, SPC-124): duplicate ID across active spaces is reported as a possible conflict (WARN)
    const spaceLabels = loadedSpaces.map(({ space }) => space.name);
    for (let i = 0; i < spaceLabels.length; i++) {
      for (let j = i + 1; j < spaceLabels.length; j++) {
        const a = spaceLabels[i];
        const b = spaceLabels[j];
        const setA = activeIdsBySpace.get(a);
        const setB = activeIdsBySpace.get(b);
        if (!setA || !setB) continue;
        for (const id of setA) {
          if (setB.has(id)) {
            if (integrityStatus !== 'FAIL') integrityStatus = 'WARN';
            integrityDetails.push(
              `Possible conflict: active ID "${id}" exists in both active spaces "${a}" and "${b}".`,
            );
          }
        }
      }
    }

    // Project scope colliding with an active space
    const projSet = activeIdsBySpace.get('project');
    if (projSet) {
      for (const a of spaceLabels) {
        const setA = activeIdsBySpace.get(a);
        if (!setA) continue;
        for (const id of projSet) {
          if (setA.has(id)) {
            integrityStatus = 'FAIL';
            integrityDetails.push(`Duplicate active ID "${id}" across scopes "project" and "${a}".`);
          }
        }
      }
    }

    if (integrityStatus === 'FAIL') {
      integrityHint =
        'Fix the reported frontmatter, duplicate ID, or hygiene violations, commit, and re-run "faber-memory compile --check".';
    } else {
      const totalChecked = scopesToCheck.reduce(
        (sum, item) => sum + ((item.sc?.entries as MemoryEntry[] | undefined)?.length || 0),
        0,
      );
      integrityDetails.push(`Checked ${totalChecked} committed entry/entries: schema, IDs, and hygiene OK.`);
    }
  }

  checks.push({
    id: 'hygiene-and-schema',
    name: 'Schema, ID & hygiene',
    status: integrityStatus,
    details: integrityDetails,
    ...(integrityHint ? { hint: integrityHint } : {}),
  });

  // 4. Engine wiring check (read-only, respects FABER_USER_HOME, never executes the command)
  const wiringDetails: string[] = [];
  let wiringStatus: DoctorStatus = 'PASS';
  let wiringHint: string | undefined;

  const specs = getEngineSpecs();
  const wiredEngines: string[] = [];
  const mismatchedEngines: string[] = [];
  const extraIndexEngines: string[] = [];
  const legacyNpxEngines: string[] = [];
  const missingCommandEngines: string[] = [];
  const noteMcpEntry = (engineName: string, command: unknown, kind: string) => {
    if (kind === 'legacy-npx') {
      legacyNpxEngines.push(engineName);
      wiringDetails.push(`${engineName}: the MCP entry still starts Memory through npx.`);
    } else if (kind === 'global' && typeof command === 'string' && path.isAbsolute(command) && !fs.existsSync(command)) {
      missingCommandEngines.push(engineName);
      wiringDetails.push(`${engineName}: the MCP entry points to ${command}, which no longer exists.`);
    }
  };

  for (const engineName of ['claude-code', 'claude-desktop', 'antigravity', 'cursor', 'codex'] as const) {
    const spec = specs[engineName];
    const configFile = spec.mcpConfigFile?.(userHome);
    const mcpEntry = configFile
      ? spec.mcpFormat === 'toml'
        ? readCodexMcpEntry(configFile)
        : readFaberMemoryMcpEntry(configFile)
      : undefined;
    const mcpWired = mcpEntry !== undefined;
    if (mcpEntry) noteMcpEntry(engineName, mcpEntry.command, classifyMcpEntry(mcpEntry.command, mcpEntry.args));

    let instrWired = false;
    let instrMismatch = false;
    if (spec.instructionFile && (engineName === 'claude-code' || engineName === 'antigravity' || engineName === 'codex')) {
      const instrPath = spec.instructionFile(userHome);
      if (fs.existsSync(instrPath)) {
        try {
          const content = fs.readFileSync(instrPath, 'utf8');
          const block = extractManagedBlock(content);
          if (block !== null) {
            instrWired = true;
            if (engineName === 'claude-code') {
              const expectedLine = `@${l0Path}`;
              if (!block.includes(expectedLine)) {
                instrMismatch = true;
              }
            }
            // Antigravity's and Codex's blocks hold the index itself (09 FR-06); the inline-index check covers them.
          }
        } catch {
          // Ignore read errors
        }
      }
    }

    if (spec.instructionFile && (engineName === 'claude-code' || engineName === 'antigravity')) {
      const extras = extraMemoryIndexes(spec.instructionFile(userHome), engineName);
      if (extras.length > 0) {
        extraIndexEngines.push(engineName);
        wiringDetails.push(`${engineName}: loads another memory index outside the managed block: ${extras.join(', ')}.`);
      }
    }

    if (instrMismatch) {
      mismatchedEngines.push(engineName);
      wiringDetails.push(`${engineName}: managed L0 block path does not match ${l0Path}.`);
    }
    if (mcpWired || instrWired) {
      const parts: string[] = [];
      if (instrWired) parts.push('L0');
      if (mcpWired) parts.push('MCP');
      wiredEngines.push(`${engineName} (${parts.join('+')})`);
    }
  }

  if (extraIndexEngines.length > 0) {
    wiringStatus = 'WARN';
    wiringHint =
      'Remove the other memory index lines so only the faber-memory managed block loads memory.';
  }
  if (legacyNpxEngines.length > 0 || missingCommandEngines.length > 0) {
    wiringStatus = 'WARN';
    wiringHint = [
      wiringHint,
      'Install the global command with "npm install -g @fabersep/memory" if needed, then run "faber-memory init" to point the MCP entries at it.',
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (mismatchedEngines.length > 0) {
    wiringStatus = 'WARN';
    wiringHint = [wiringHint, 'Run "faber-memory init" to update engine pointers to the current compiled MEMORY.md path.']
      .filter(Boolean)
      .join(' ');
  } else if (extraIndexEngines.length > 0) {
    // already WARN with its hint
  } else if (wiredEngines.length === 0) {
    wiringStatus = 'WARN';
    wiringDetails.push('No AI coding engine appears wired for faber-memory.');
    wiringHint = 'Run "faber-memory init" to wire Claude Code, Antigravity, Claude Desktop, Cursor, or Codex.';
  } else {
    wiringDetails.push(`Wired engines: ${wiredEngines.join(', ')}.`);
  }

  for (const engine of engines) {
    try {
      const history = new InstructionHistory(homeDir, engine, userHome);
      if (!history.baseline) continue;
      const warning = history.warning(history.live());
      if (warning) {
        wiringDetails.push(warning);
        wiringStatus = 'FAIL';
      }
    } catch (error) {
      wiringDetails.push('Cannot inspect instruction history: ' + String(error));
      if (wiringStatus === 'PASS') wiringStatus = 'WARN';
    }
  }
  checks.push({
    id: 'engine-wiring',
    name: 'Engine wiring',
    status: wiringStatus,
    details: wiringDetails,
    ...(wiringHint ? { hint: wiringHint } : {}),
  });

  // 4b. 09 FR-06/FR-07: inlined startup index blocks and read-tool pre-approval
  {
    const details: string[] = [];
    let status: DoctorStatus = 'PASS';
    const hints: string[] = [];
    let compiledText: string | null = null;
    try {
      compiledText = fs.readFileSync(l0Path, 'utf8');
    } catch {
      compiledText = null;
    }
    for (const spec of inlineIndexEngines()) {
      const file = spec.instructionFile!(userHome);
      let content: string;
      try {
        content = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const block = extractManagedBlockText(content);
      if (block === null) continue;
      const bytes = Buffer.byteLength(block, 'utf8');
      details.push(`${spec.label} block: ${bytes} bytes (~${estimateTokens(block)} estimated tokens) in ${file}.`);
      if (compiledText !== null && block !== spec.renderBlock!(l0Path, compiledText, engineBlockContext(config))) {
        status = 'WARN';
        details.push(`${spec.label}: the memory block in ${file} is stale (it differs from the current compiled index).`);
        if (!hints.includes('Run "faber-memory compile" to rewrite the stale block.')) {
          hints.push('Run "faber-memory compile" to rewrite the stale block.');
        }
      }
      const size = instructionSizeWarning(spec, file, content);
      if (size) {
        status = 'WARN';
        details.push(size);
      }
    }
    for (const spec of Object.values(specs)) {
      if (!spec.perToolApproval || !spec.mcpConfigFile) continue;
      const file = spec.mcpConfigFile(userHome);
      let raw: string;
      try {
        raw = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (!hasCodexTomlEntry(raw)) continue;
      const missing = missingCodexApprovals(raw);
      if (missing.length === 0) continue;
      status = 'WARN';
      details.push(
        `${spec.label}: ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not pre-approved in ${file}, so each lookup may wait for permission. Add these lines:`,
      );
      for (const tool of missing) {
        details.push(`  [mcp_servers.faber-memory.tools.${tool}]`);
        details.push('  approval_mode = "approve"');
      }
    }
    if (details.length > 0) {
      checks.push({
        id: 'inline-index',
        name: 'Startup index in instruction files',
        status,
        details,
        ...(hints.length > 0 ? { hint: hints.join(' ') } : {}),
      });
    }
  }

  // 5. Pre-memory queue health (strictly read-only: uses listAllProposals, never deletes files)
  const queueDetails: string[] = [];
  let queueStatus: DoctorStatus = 'PASS';
  let queueHint: string | undefined;

  const rawProposals = listAllProposals(homeDir);
  const activeProposals = rawProposals.filter((p) => {
    if (p.status === 'awaiting_commit' && p.projectRootPath && p.targetFilePath) {
      const committed = readHeadFile(p.projectRootPath, p.targetFilePath);
      if (committed !== null) return false;
    }
    return true;
  });

  const staleDays = config?.staleDays ?? 14;
  const staleMs = staleDays * 24 * 60 * 60 * 1000;
  let staleCount = 0;
  let pushFailedCount = 0;
  let awaitingCommitCount = 0;

  for (const p of activeProposals) {
    const createdMs = Date.parse(p.createdAt);
    if (Number.isFinite(createdMs) && nowMs - createdMs > staleMs) {
      staleCount++;
    }
    if (p.status === 'push_failed') pushFailedCount++;
    if (p.status === 'awaiting_commit') awaitingCommitCount++;
  }

  if (staleCount > 0) {
    queueStatus = 'WARN';
    queueDetails.push(`${staleCount} stale proposal(s) older than ${staleDays} days.`);
  }
  if (pushFailedCount > 0) {
    queueStatus = 'WARN';
    queueDetails.push(`${pushFailedCount} team proposal(s) in push_failed state.`);
  }
  if (awaitingCommitCount > 0) {
    queueStatus = 'WARN';
    queueDetails.push(`${awaitingCommitCount} project proposal(s) awaiting git commit.`);
  }

  // 06 FR-06: direct saves are information, never a failure.
  const recentDirect = countRecentDirectSaves(homeDir);
  queueDetails.push(
    `Direct save is ${config && !isDirectUserSaveOn(config) ? 'off' : 'on'}; ${recentDirect} memor${recentDirect === 1 ? 'y' : 'ies'} added directly on the user's word in the last ${DIRECT_SAVE_RECENT_DAYS} days.`,
  );

  if (queueStatus === 'WARN') {
    queueHint = 'Run "faber-memory status" and "faber-memory review" to resolve queued proposals.';
  } else {
    queueDetails.push(`Pre-memory queue healthy (${activeProposals.length} pending proposal(s)).`);
  }

  checks.push({
    id: 'pre-memory-queue',
    name: 'Pre-memory queue',
    status: queueStatus,
    details: queueDetails,
    ...(queueHint ? { hint: queueHint } : {}),
  });

  // 6. Cache stability check
  const stabilityDetails: string[] = [];
  let stabilityStatus: DoctorStatus = 'PASS';
  let stabilityHint: string | undefined;

  const metrics = readMetrics(homeDir);
  if (!metrics.exists) {
    stabilityDetails.push('No metrics.jsonl ledger yet; skipping L0 churn check.');
  } else {
    const sevenDayCutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const recentChanges = metrics.events.filter(
      (e): e is CompileMetricEvent =>
        e.type === 'compile' && e.changed && Date.parse(e.ts) >= sevenDayCutoffMs,
    ).length;
    if (recentChanges > L0_CHURN_WARN_THRESHOLD) {
      stabilityStatus = 'WARN';
      stabilityDetails.push(
        `Frequent L0 hash changes detected: ${recentChanges} changes in the last 7 days (threshold: ${L0_CHURN_WARN_THRESHOLD}).`,
      );
      stabilityHint = 'Batch memory approvals at session end to preserve LLM prompt-cache reuse.';
    } else {
      stabilityDetails.push(`L0 stability OK (${recentChanges} hash change(s) in the last 7 days).`);
    }
  }

  checks.push({
    id: 'cache-stability',
    name: 'Cache stability',
    status: stabilityStatus,
    details: stabilityDetails,
    ...(stabilityHint ? { hint: stabilityHint } : {}),
  });

  // 7. Personal remote (feature 03 FR-03, FR-05); only when a personal root is configured.
  const personal = config?.roots.personal;
  if (personal && isGitRepo(personal.path)) {
    const details: string[] = [];
    let status: DoctorStatus = 'PASS';
    let hint: string | undefined;
    const warn = (detail: string, fix: string) => {
      status = 'WARN';
      details.push(detail);
      hint = hint ? `${hint} ${fix}` : fix;
    };
    if (personal.readOnly) {
      details.push('Read-only host: this machine only pulls the personal memory.');
      if (!hasRemote(personal.path)) warn('The read-only clone has no origin.', 'Re-run faber-memory setup --read-only <url>.');
      if (getUncommittedFiles(personal.path).length > 0) {
        warn('The read-only clone has local edits; sync will not pull it.', `Discard the edits in ${personal.path}.`);
      }
      const branch = gitSync(['--no-optional-locks', '-C', personal.path, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
      const expected = personal.defaultBranch || getDefaultBranch(personal.path);
      if (branch && branch !== expected) {
        warn(`The read-only clone is on ${branch}, not ${expected}.`, `Run git -C ${personal.path} checkout ${expected}.`);
      }
      if (getAheadInfo(personal.path).ahead > 0) {
        warn('The read-only clone has local commits.', 'Reset it to origin; a read-only host never commits.');
      }
      const lastPull = readPersonalRemoteState(homeDir).lastPullAt;
      const ageDays = lastPull ? Math.floor((nowMs - Date.parse(lastPull)) / 86400000) : null;
      if (ageDays === null) {
        warn('No successful pull recorded yet.', 'Run faber-memory sync.');
      } else if (ageDays > 7) {
        warn(`Last successful pull was ${ageDays} days ago.`, 'Run faber-memory sync and check the host can reach origin.');
      } else {
        details.push(`Last successful pull ${ageDays} day(s) ago.`);
      }
    } else if (!hasRemote(personal.path)) {
      warn('The personal root has no remote; approved memory stays on this machine.', 'Run faber-memory remote add <url> with a private repository.');
    } else {
      const reminder = config ? getUnpushedReminder(config, homeDir) : null;
      if (reminder) {
        warn(reminder, 'Run faber-memory push.');
      } else {
        details.push('The personal root is in step with origin.');
      }
    }
    checks.push({ id: 'personal-remote', name: 'Personal remote', status, details, ...(hint ? { hint } : {}) });
  }

  // 8. Spaces check (feature 11 FR-05, FR-17: unpushed commits per space, path-only project)
  if (config) {
    const allSpaces = getSpaces(config);
    const spaceDetails: string[] = [];
    let spaceStatus: DoctorStatus = 'PASS';
    let spaceHint: string | undefined;

    const rootPaths = new Set([config.roots.personal?.path, config.roots.team?.path].filter(Boolean));
    for (const sp of allSpaces) {
      if (!isGitRepo(sp.path)) {
        spaceStatus = 'FAIL';
        spaceDetails.push(`Space "${sp.name}" folder is missing or not a Git repo: ${sp.path}`);
        continue;
      }
      if (isEmptyRemoteClone(sp.path)) {
        // 11 FR-17: reported once, by the roots check, when the space is a configured root.
        if (!rootPaths.has(sp.path)) {
          if (spaceStatus !== 'FAIL') spaceStatus = 'WARN';
          spaceDetails.push(`Space "${sp.name}" remote is empty; no commit to read yet.`);
          spaceHint = spaceHint || 'Push a first commit to that remote, then run "faber-memory sync".';
        }
        continue;
      }
      const ahead = getAheadInfo(sp.path);
      if (ahead.hasRemote && ahead.ahead > 0) {
        if (spaceStatus !== 'FAIL') spaceStatus = 'WARN';
        spaceDetails.push(
          `Space "${sp.name}" has ${ahead.ahead} unpushed commit(s).`,
        );
        spaceHint = spaceHint || 'Run "faber-memory push" to push unpushed commits.';
      }
    }

    if (projRes.source !== 'none' && projRes.isPathBased && projRes.projectId) {
      const enabledCount = config.projects?.[projRes.projectId]?.enabledSpaces.length || 0;
      if (enabledCount > 0) {
        if (spaceStatus !== 'FAIL') spaceStatus = 'WARN';
        spaceDetails.push(
          `Project "${projRes.projectId}" has no remote and is identified by path only; its enables will not survive a move or another machine.`,
        );
      }
    }

    if (projRes.source !== 'none' && projRes.projectId && projRes.projectRoot) {
      const blockCheck = checkProjectBlocksForDoctor(
        config,
        projRes.projectId,
        projRes.projectRoot,
        userHome,
      );
      for (const issue of blockCheck.issues) {
        if (spaceStatus !== 'FAIL') spaceStatus = 'WARN';
        spaceDetails.push(issue);
      }
      if (blockCheck.hints.length > 0 && !spaceHint) {
        spaceHint = blockCheck.hints[0];
      }
    }

    const moveCheck = checkMovesForDoctor(config, homeDir);
    for (const w of moveCheck.warnings) {
      if (spaceStatus !== 'FAIL') spaceStatus = 'WARN';
      spaceDetails.push(w);
    }
    for (const e of moveCheck.errors) {
      spaceStatus = 'FAIL';
      spaceDetails.push(e);
    }

    if (spaceDetails.length > 0) {
      checks.push({
        id: 'spaces',
        name: 'Spaces',
        status: spaceStatus,
        details: spaceDetails,
        ...(spaceHint ? { hint: spaceHint } : {}),
      });
    }

    // 10 FR-13 (CTI-155..CTI-159): Category Tree health category
    const treeDetails: string[] = [];
    let treeStatus: DoctorStatus = 'PASS';
    let treeHint: string | undefined;

    const resolvedClient = resolveTreeClient(config);
    if (resolvedClient.chosenExplicitly && !resolvedClient.disabled && resolvedClient.activeDef && !resolvedClient.installed) {
      treeStatus = 'WARN';
      treeDetails.push(
        `Chosen tree model client "${resolvedClient.activeDef.name}" (${resolvedClient.activeDef.command}) is not installed on PATH.`,
      );
      treeHint = 'Install the client or run "faber-memory config set-tree-model <client> [model]".';
    }

    let hasAnyTree = false;
    const limits = getTreeLimitsFromConfig(config);
    for (const sp of getSpaces(config)) {
      const loadedSp = loadSpaceFromHead(sp);
      const loadedTree = loadSpaceTreeFromHead(sp, loadedSp.entries, config);
      if (loadedTree.exists) hasAnyTree = true;
      const st = getSpaceTreeStatus(config, sp, homeDir);

      if (loadedTree.exists && !loadedTree.valid) {
        treeStatus = 'FAIL';
        treeDetails.push(
          `Space "${sp.name}": invalid memory-tree.json (${loadedTree.errors.join('; ')}). Ignored during compile.`,
        );
        treeHint = `Run "faber-memory tree check ${sp.name}" or "faber-memory tree build ${sp.name}".`;
        continue;
      }

      if (!loadedTree.exists) {
        const listedTokens = loadedSp.entries
          .filter((e) => e.status === 'active' && e.l0 === 'line')
          .reduce((sum, e) => sum + estimateTokens(`- \`${e.id}\` (${e.type}): ${e.summary}`), 0);
        if (listedTokens >= Math.ceil(config.tokenBudget * 0.8)) {
          if (treeStatus !== 'FAIL') treeStatus = 'WARN';
          const pct = Math.round((listedTokens / config.tokenBudget) * 100);
          treeDetails.push(
            `Space "${sp.name}": listed entries use ${pct}% of the flat budget (${listedTokens}/${config.tokenBudget} tokens) with no tree. Run "faber-memory tree build ${sp.name}".`,
          );
          treeHint = `Run "faber-memory tree build ${sp.name}" or use the web UI Tree page.`;
        }
        continue;
      }

      // Valid tree checks
      if (st.unplacedCount > 0) {
        if (treeStatus !== 'FAIL') treeStatus = 'WARN';
        treeDetails.push(
          `Space "${sp.name}": ${st.unplacedCount} unplaced listed entr${st.unplacedCount === 1 ? 'y' : 'ies'}.`,
        );
        if (!treeHint) treeHint = `Run "faber-memory tree update ${sp.name}".`;
      }
      if (st.staleCount > 0) {
        if (treeStatus !== 'FAIL') treeStatus = 'WARN';
        treeDetails.push(
          `Space "${sp.name}": ${st.staleCount} stale categor${st.staleCount === 1 ? 'y' : 'ies'} (${st.staleSlugs.join(', ')}).`,
        );
        if (!treeHint) treeHint = `Run "faber-memory tree update ${sp.name}".`;
      }
      if (st.suggestFullBuild) {
        if (treeStatus !== 'FAIL') treeStatus = 'WARN';
        treeDetails.push(
          `Space "${sp.name}": full build suggested (General: ${Math.round(st.generalShare * 100)}%, update-created leaves: ${Math.round(st.updateLeafShare * 100)}%).`,
        );
        if (!treeHint) treeHint = `Run "faber-memory tree build ${sp.name}".`;
      }
      for (const w of loadedTree.validation?.warnings || []) {
        if (
          w.code === 'high_avg_membership' ||
          w.code === 'missing_member' ||
          w.code === 'oversized_leaf' ||
          w.code === 'oversized_branch'
        ) {
          if (treeStatus !== 'FAIL') treeStatus = 'WARN';
          treeDetails.push(`Space "${sp.name}": ${w.message}`);
        }
      }
      if (loadedTree.tree) {
        const items = entriesToTreeItems(loadedSp.entries);
        const rendered = renderTreeSection(loadedTree.tree, items, {
          idPrefix: `${CATEGORY_ID_PREFIX}${sp.name}:`,
          budget: limits.treeBudget,
          renderItemLine: makeMemoryItemLineRenderer(loadedSp.entries),
          estimateTokens: estimateTreeTokens,
          limits,
        });
        if (rendered.anyDropped) {
          if (treeStatus !== 'FAIL') treeStatus = 'WARN';
          treeDetails.push(
            `Space "${sp.name}": tree slice (${limits.treeBudget} tokens) drops content during compile.`,
          );
        }
      }
    }

    if (hasAnyTree || treeDetails.length > 0) {
      if (treeDetails.length === 0) {
        treeDetails.push('No category tree issues detected.');
      }
      checks.push({
        id: 'tree',
        name: 'Category Tree',
        status: treeStatus,
        details: treeDetails,
        ...(treeHint ? { hint: treeHint } : {}),
      });
    }
  }

  const hasFail = checks.some((ch) => ch.status === 'FAIL');
  const hasWarn = checks.some((ch) => ch.status === 'WARN');
  const overall: DoctorStatus = hasFail ? 'FAIL' : hasWarn ? 'WARN' : 'PASS';
  const exitCode = hasFail || (strict && hasWarn) ? 1 : 0;

  return {
    schemaVersion: 1,
    strict,
    overall,
    exitCode,
    checks,
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];
  lines.push(c.bold('FaberSEP Memory Doctor (read-only)'));
  lines.push(c.dim(hr('─', 64)));

  for (const ch of report.checks) {
    const badge =
      ch.status === 'PASS'
        ? c.green('[PASS]')
        : ch.status === 'WARN'
          ? c.yellow('[WARN]')
          : c.red('[FAIL]');
    lines.push(`${badge} ${c.bold(ch.name)}`);
    for (const d of ch.details) {
      lines.push(`  ${d}`);
    }
    if (ch.hint) {
      lines.push(c.cyan(`  Hint: ${ch.hint}`));
    }
  }

  lines.push(c.dim(hr('─', 64)));
  const passCount = report.checks.filter((ch) => ch.status === 'PASS').length;
  const warnCount = report.checks.filter((ch) => ch.status === 'WARN').length;
  const failCount = report.checks.filter((ch) => ch.status === 'FAIL').length;
  lines.push(
    `Summary: ${c.green(`${passCount} PASS`)} | ${c.yellow(`${warnCount} WARN`)} | ${c.red(`${failCount} FAIL`)}${report.strict ? ' (strict mode)' : ''}`,
  );
  return lines.join('\n');
}

/** Reads one top-level field of config.json as written, before loadConfig drops invalid values. */
function readRawConfigField(cfgPath: string, field: string): unknown {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return (raw as Record<string, unknown>)[field];
    }
  } catch {
    // Unreadable or invalid JSON is already reported by the config check above.
  }
  return undefined;
}
