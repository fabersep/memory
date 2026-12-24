#!/usr/bin/env node
import { runHistoryCommand } from './history-command.js';
import { withHistoryLock } from './instruction-history.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { compileGlobalL0, compileProjectIndex } from './compiler.js';
import {
  generateUuid,
  getCompiledL0Path,
  getDefaultPersonalPath,
  getDefaultSpacePath,
  getHomeDir,
  loadConfig,
  saveConfig,
  syncLegacyRootsFromSpaces,
} from './config.js';
import {
  countRecentDirectSaves,
  DIRECT_SAVE_RECENT_DAYS,
  isDirectUserSaveOn,
  undoDirectSave,
} from './direct-save.js';
import { formatAuditReport, runAudit } from './audit.js';
import { formatDoctorReport, runDoctor } from './doctor.js';
import {
  findGitRoot,
  getDefaultBranch,
  getHeadSha,
  getRemoteUrl,
  gitCloneTeamRepo,
  gitInitSoloRepo,
  gitSync,
  hasRemote,
  isGitRepo,
} from './git.js';
import { ImportSourceType, runImport } from './importer.js';
import {
  EngineName,
  formatInitSummary,
  formatPlanBeforeAfter,
  MISSING_GLOBAL_COMMAND_MESSAGE,
  planOrApplyInit,
  resolveGlobalCommand,
} from './init.js';
import { FaberMemoryMcpServer } from './mcp.js';
import {
  approveProposalsBatch,
  approveTreeProposal,
  findProposalById,
  reconcileAwaitingCommitProposals,
  rejectProposal,
  rejectTreeProposal,
  resolveProposalSpace,
  retargetProposal,
  saveProposal,
} from './proposals.js';
import {
  findTreeProposalById,
  formatTreeDiff,
  listTreeProposals,
  loadSpaceTreeFromHead,
} from './tree.js';
import {
  runInitTreeQuestions,
  runTreeCommand,
  runTreeConfigCommand,
} from './tree-command.js';
import {
  removeAllRememberedProjectFiles,
  syncProjectIndexFilesForFolder,
} from './project-index.js';
import { refreshInlineIndexBlocksForProjects } from './engine-blocks.js';
import { cancelMove, startMove } from './move.js';
import {
  applyImportSettings,
  exportPortableSettings,
  planImportSettings,
  PortableSettingsExport,
} from './config-export.js';
import {
  addSpace,
  detectProjectIdentity,
  disableSpaceInProject,
  enableSpaceInProject,
  findSpaceByName,
  formatSpaceList,
  getDefaultSpace,
  getProjectEnabledSpacesInSectionOrder,
  getSpaceDisplayName,
  getSpaces,
  isDefaultSpace,
  removeSpace,
  setSpaceEverywhere,
  setSpaceSubmitMode,
  stripRemoteCredentials,
  validateSpaceName,
} from './spaces.js';
import {
  buildShareableBenchmark,
  computeStats,
  formatShareableMarkdown,
  formatStatsReport,
  validateDaysArg,
} from './stats.js';
import { loadAllScopes, loadSpaceFromHead, resolveProjectRoot } from './store.js';
import { syncAllRoots } from './sync.js';
import {
  addPersonalRemote,
  getLinkBlocker,
  hasPushHold,
  checkRepoVisibility,
  DEFAULT_READ_ONLY_PATH,
  getAheadInfo,
  getPushMode,
  getUnpushedReminder,
  isReadOnlyRoot,
  pushPersonalRoot,
  READ_ONLY_MESSAGE,
  removePersonalRemote,
} from './personal-remote.js';
import { getPackageVersion } from './version.js';
import { Proposal, PushMode, Scope, TeamSubmitMode, UserConfig } from './types.js';
import {
  c,
  hr,
  inferErrorAnchor,
  normalizeTeamUrl,
  troubleshootingLink,
} from './ui.js';
import {
  InitialWebView,
  openBrowserBestEffort,
  startWebServer,
  validateIdleTimeoutArg,
  validatePortArg,
} from './web.js';

// Flags that never take a value, so `init --preview ~/notes` keeps ~/notes as a positional.
const BOOLEAN_FLAGS = new Set([
  'apply', 'undo', 'preview', 'dry-run', 'details', 'check', 'json', 'strict', 'cache', 'share', 'yes',
  'y', 'force', 'allow-large',
  'all', 'approve', 'approve-all', 'split-headings', 'normalize-paths', 'project-hint',
  'include-personal-repo', 'clear', 'accept', 'help', 'allow-public', 'web', 'no-open', 'everywhere',
  'cancel',
]);

function parseFlags(args: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith('--') && !BOOLEAN_FLAGS.has(key)) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function promptLine(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((resolve) => {
      rl.question(question, (ans) => resolve(ans.trim()));
    });
  } finally {
    rl.close();
  }
}

function createPrompter(): { ask: (question: string) => Promise<string>; close: () => void } {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const iter = rl[Symbol.asyncIterator]();
  return {
    ask: async (question: string): Promise<string> => {
      process.stdout.write(question);
      const next = await iter.next();
      return next.done ? '' : String(next.value).trim();
    },
    close: () => rl.close(),
  };
}

function printErrorWithHelp(errMsg: string): void {
  console.error(c.red(`Error: ${errMsg}`));
  const anchor = inferErrorAnchor(errMsg);
  if (anchor) {
    console.error(c.dim(`  Details: ${troubleshootingLink(anchor)}`));
  }
}

// Feature 03 FR-02: an interactive terminal (tests set FABER_MEMORY_ASSUME_TTY=1 to drive the prompt).
function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY) || process.env.FABER_MEMORY_ASSUME_TTY === '1';
}

type Ask = (question: string) => Promise<string | null>;

// After an approve committed to the personal root: push per pushMode, or say what is left.
async function afterPersonalCommit(config: UserConfig, homeDir: string, ask: Ask | undefined): Promise<void> {
  const root = config.roots.personal;
  if (!root || isReadOnlyRoot(root)) return;
  const info = getAheadInfo(root.path);
  if (!info.hasRemote || info.ahead === 0) return;
  const mode = getPushMode(root);
  if (mode === 'never') return;
  const held = hasPushHold(root.path);
  let push = mode === 'auto' && !held;
  if (mode === 'ask' && ask && !held) {
    const answer = await ask(`Push ${info.ahead} commit(s) to origin now? [Y/n] `);
    push = answer !== null && ['', 'y', 'yes'].includes(answer.trim().toLowerCase());
  }
  if (push) {
    const res = await pushPersonalRoot(root, homeDir);
    console.log(res.ok ? c.green(res.message) : c.red(res.message));
    if (res.ok) return;
  }
  const reminder = getUnpushedReminder(config, homeDir);
  if (reminder) console.log(c.yellow(reminder));
}

/** Creates the folder and makes it the personal root in `config`; the caller saves the config. */
function createPersonalRoot(config: UserConfig, personalPath: string): void {
  const existed = isGitRepo(personalPath);
  gitInitSoloRepo(personalPath, 'main');
  const uuid = config.roots.personal?.uuid || getDefaultSpace(config)?.uuid || generateUuid();
  const branch = existed ? getDefaultBranch(personalPath) : 'main';
  config.roots.personal = {
    uuid,
    path: personalPath,
    scope: 'personal',
    defaultBranch: branch,
  };
  const spaces = getSpaces(config);
  const existingIdx = spaces.findIndex((s) => isDefaultSpace(s));
  const defaultSpace = {
    uuid,
    name: 'personal',
    path: personalPath,
    defaultBranch: branch,
    everywhere: true,
    isDefault: true,
  };
  if (existingIdx >= 0) spaces[existingIdx] = { ...spaces[existingIdx], ...defaultSpace };
  else spaces.unshift(defaultSpace);
  config.spaces = spaces;
  // The root keeps what the space holds (read-only, push mode) even before the config is saved.
  syncLegacyRootsFromSpaces(config);
}

// Notes already in a chosen folder are not active until they are in Git HEAD.
function printUncommittedNotesHint(dir: string): void {
  let count = 0;
  try {
    const res = gitSync(['--no-optional-locks', '-C', dir, 'status', '--porcelain', '-uall']);
    if (!res.ok) return;
    count = res.stdout.split('\n').filter((l) => /\.md"?$/i.test(l.trim())).length;
  } catch {
    return;
  }
  if (count > 0) {
    console.log(
      c.yellow(
        `Found ${count} Markdown file(s) in ${dir} that are not committed yet; memory only reads committed notes. Commit them, or bring them in for review with: faber-memory import --from markdown-dir ${dir}`,
      ),
    );
  }
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const { positional, flags } = parseFlags(argv.slice(1));
  const homeDir = getHomeDir();

  if (argv.slice(1).includes('-h')) flags.help = true; // also when -h was read as an option's value
  // Every command prints help instead of running when asked for it; history and restore print their own.
  if (flags.help && cmd !== 'history' && cmd !== 'restore') {
    printHelp();
    return 0;
  }

  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    console.log(getPackageVersion());
    return 0;
  }

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return 0;
  }

  if (cmd === 'history' || cmd === 'restore') return runHistoryCommand(cmd, positional, flags, homeDir, promptLine);
  if (cmd === 'tree') {
    return runTreeCommand(positional, flags, homeDir, promptLine, isInteractive());
  }

  if (cmd === 'serve') {
    const server = new FaberMemoryMcpServer({ homeDir, cwd: process.cwd() });
    server.serveStdio();
    return 0;
  }

  if (cmd === 'setup') {
    const config = loadConfig(homeDir);
    if (flags['read-only']) {
      const url = String(flags['read-only']);
      if (url === 'true') {
        console.error('Usage: faber-memory setup --read-only <git-url> [path]');
        return 1;
      }
      const dest = typeof flags.path === 'string' ? path.resolve(flags.path) : positional[0] ? path.resolve(positional[0]) : DEFAULT_READ_ONLY_PATH;
      const branch = isGitRepo(dest) ? getDefaultBranch(dest) : gitCloneTeamRepo(url, dest);
      const uuid = config.roots.personal?.uuid || getDefaultSpace(config)?.uuid || generateUuid();
      config.roots.personal = {
        uuid,
        path: dest,
        scope: 'personal',
        remote: url,
        defaultBranch: branch,
        readOnly: true,
      };
      const spaces = getSpaces(config);
      const idx = spaces.findIndex((s) => isDefaultSpace(s));
      const roSpace = {
        uuid,
        name: 'personal',
        path: dest,
        remote: url,
        defaultBranch: branch,
        readOnly: true,
        everywhere: true,
        isDefault: true,
      };
      if (idx >= 0) spaces[idx] = roSpace;
      else spaces.unshift(roSpace);
      config.spaces = spaces;
      saveConfig(config, homeDir);
      const res = await syncAllRoots(config, { homeDir, recompile: true });
      for (const e of res.errors) printErrorWithHelp(e);
      console.log(c.green(`Configured a read-only personal root at ${dest} (branch: ${branch}). This host only pulls; propose changes on a writing machine.`));
      return res.ok ? 0 : 1;
    }
    if (flags.team) {
      const rawUrl = String(flags.team);
      const { url, normalized } = normalizeTeamUrl(rawUrl);
      if (normalized) {
        console.log(c.dim(`Normalized team URL: ${rawUrl} -> ${url}`));
      }
      const dest =
        typeof flags.path === 'string'
          ? path.resolve(flags.path)
          : path.join(homeDir, 'clones', 'team');
      const submitMode =
        flags['submit-mode'] === 'pr' ? 'pr' : ('auto' as TeamSubmitMode);
      const defaultBranch = isGitRepo(dest)
        ? getDefaultBranch(dest)
        : gitCloneTeamRepo(url, dest);
      const uuid = config.roots.team?.uuid || generateUuid();
      config.roots.team = {
        uuid,
        path: dest,
        scope: 'team',
        remote: url,
        defaultBranch,
        submitMode,
      };
      const spaces = getSpaces(config);
      const idx = spaces.findIndex((s) => !isDefaultSpace(s) && s.name === 'team');
      const teamSpace = {
        uuid,
        name: 'team',
        path: dest,
        remote: url,
        defaultBranch,
        submitMode,
        everywhere: true,
        isDefault: false,
      };
      if (idx >= 0) spaces[idx] = teamSpace;
      else spaces.push(teamSpace);
      config.spaces = spaces;
      saveConfig(config, homeDir);
      console.log(
        c.green(
          `Configured team root at ${dest} (branch: ${defaultBranch}, uuid: ${config.roots.team.uuid})`,
        ),
      );
      return 0;
    }

    // Linking a remote without a path keeps the configured root instead of switching to the default one.
    const configuredPath = typeof flags.remote === 'string' ? config.roots.personal?.path : undefined;
    const personalPath =
      typeof flags.path === 'string'
        ? path.resolve(flags.path)
        : positional[0]
          ? path.resolve(positional[0])
          : configuredPath || getDefaultPersonalPath();
    // Refuse before anything is created or committed in the folder or around it.
    const blocker = typeof flags.remote === 'string' ? getLinkBlocker(personalPath) : null;
    if (blocker) {
      printErrorWithHelp(blocker);
      return 1;
    }
    // While a remote is being linked, a root configured before stays the active one.
    const keepPrevious = typeof flags.remote === 'string' && Boolean(config.roots.personal);
    createPersonalRoot(config, personalPath);
    if (!keepPrevious) saveConfig(config, homeDir);
    console.log(
      c.green(
        `Initialized personal memory root at ${personalPath} (uuid: ${config.roots.personal!.uuid})`,
      ),
    );
    printUncommittedNotesHint(personalPath);
    if (typeof flags.remote === 'string') {
      const res = await addPersonalRemote(config, flags.remote, { allowPublic: Boolean(flags['allow-public']), homeDir });
      for (const m of res.messages) console.log(m);
      for (const e of res.errors) printErrorWithHelp(e);
      if (res.ok) saveConfig(config, homeDir);
      return res.ok ? 0 : 1;
    }
    return 0;
  }

  if (cmd === 'remote') {
    const config = loadConfig(homeDir);
    const sub = positional[0];
    if (sub === 'add' && positional[1]) {
      const res = await addPersonalRemote(config, positional[1], { allowPublic: Boolean(flags['allow-public']), homeDir });
      for (const m of res.messages) console.log(m);
      for (const e of res.errors) printErrorWithHelp(e);
      if (res.ok) saveConfig(config, homeDir);
      return res.ok ? 0 : 1;
    }
    if (sub === 'remove') {
      const res = removePersonalRemote(config, homeDir);
      for (const m of res.messages) console.log(m);
      for (const e of res.errors) printErrorWithHelp(e);
      return res.ok ? 0 : 1;
    }
    console.error('Usage: faber-memory remote add <git-url> [--allow-public] | faber-memory remote remove');
    return 1;
  }

  if (cmd === 'space') {
    const config = loadConfig(homeDir);
    const sub = positional[0];

    if (sub === 'list') {
      console.log(formatSpaceList(config));
      return 0;
    }

    if (sub === 'add') {
      const interactive = isInteractive() && !flags.yes;
      let name = positional[1];
      if (!name && !interactive) {
        console.error(
          'Usage: faber-memory space add [<name>] [--path <dir>] [--remote <url>] [--submit-mode auto|pr] [--everywhere] [--read-only] [--yes]',
        );
        return 1;
      }
      let folder = typeof flags.path === 'string' ? flags.path : undefined;
      let remote = typeof flags.remote === 'string' ? flags.remote : undefined;
      let submitMode =
        flags['submit-mode'] === 'pr' || flags['submit-mode'] === 'auto'
          ? (flags['submit-mode'] as TeamSubmitMode)
          : undefined;
      let everywhere = flags.everywhere === true ? true : undefined;
      const readOnly = Boolean(flags['read-only']);
      let enableHere = false;

      if (interactive) {
        const prompter = createPrompter();
        try {
          // 11 FR-03: the name is asked too, so `space add` alone is enough.
          if (!name) {
            console.log(c.bold('Add a space: rules for a team, a company or a client. Enter takes the [default].'));
            for (let tries = 0; tries < 3 && !name; tries++) {
              const ans = await prompter.ask('Name (lowercase letters, digits, dashes; e.g. acme): ');
              const err = ans ? validateSpaceName(ans) : 'A name is needed.';
              if (err) console.error(c.red(err));
              else name = ans;
            }
            if (!name) return 1;
          }
          const defaultFolder = getDefaultSpacePath(name);
          if (folder === undefined) {
            const ans = await prompter.ask(`1. Folder [${defaultFolder}]: `);
            folder = ans || defaultFolder;
          }
          if (remote === undefined) {
            const ans = await prompter.ask(
              '2. Git remote to share it, e.g. git@github.com:acme/memory.git (Enter: this machine only): ',
            );
            remote = ans || undefined;
          }
          if (submitMode === undefined) {
            if (remote) {
              const ans = (
                await prompter.ask('3. Save changes directly (auto) or as a pull request (pr)? [auto]: ')
              ).toLowerCase();
              submitMode = ans === 'pr' ? 'pr' : 'auto';
            } else {
              submitMode = 'auto';
            }
          }
          if (everywhere === undefined) {
            const ans = (
              await prompter.ask('4. On everywhere (every project)? No means only in projects you turn it on in [y/N]: ')
            ).toLowerCase();
            everywhere = ans === 'y' || ans === 'yes';
          }
          // 11 FR-03: inside a project, offer to turn a not-everywhere space on here right away.
          if (!everywhere && findGitRoot(process.cwd())) {
            const ans = (await prompter.ask('5. Turn it on in this project now? [Y/n]: ')).toLowerCase();
            enableHere = !(ans === 'n' || ans === 'no');
          }
        } finally {
          prompter.close();
        }
      }

      const res = addSpace(
        config,
        {
          name,
          folder,
          remote,
          submitMode: submitMode || 'auto',
          everywhere: Boolean(everywhere),
          readOnly,
        },
        homeDir,
      );
      for (const m of res.messages) console.log(c.green(m));
      if (!res.ok) {
        for (const e of res.errors) printErrorWithHelp(e);
        return 1;
      }
      if (res.space?.everywhere) {
        const comp = compileGlobalL0(config, { homeDir, trigger: 'cli' });
        if (!comp.ok) {
          for (const e of comp.errors) printErrorWithHelp(e);
          return 1;
        }
        console.log(
          c.green(`Compiled global index (${comp.estimatedTokens}/${comp.budget} estimated tokens).`),
        );
      }
      if (enableHere && res.space) {
        const gitRoot = findGitRoot(process.cwd());
        if (gitRoot) {
          const en = enableSpaceInProject(config, res.space.name, gitRoot, homeDir);
          for (const m of en.messages) console.log(c.green(m));
          for (const e of en.errors) printErrorWithHelp(e);
          if (en.ok && en.project) {
            const synced = syncProjectIndexFilesForFolder(config, en.project.id, gitRoot, { homeDir });
            for (const w of synced.warnings) console.warn(c.yellow(`Warning: ${w}`));
            // 14 FR-01: the Codex block lists the folders that have enabled spaces.
            const codexBlock = refreshInlineIndexBlocksForProjects(config, { homeDir });
            for (const w of codexBlock.warnings) console.warn(c.yellow(`Warning: ${w}`));
          }
        }
      } else if (res.space && !res.space.everywhere) {
        console.log(
          c.dim(`Next: run "faber-memory space enable ${res.space.name}" inside a project to use its rules there.`),
        );
      }
      return 0;
    }

    if (sub === 'set') {
      const name = positional[1];
      const field = positional[2];
      const value = positional[3];
      if (!name || !field || !value) {
        console.error(
          'Usage: faber-memory space set <name> everywhere on|off | faber-memory space set <name> submit-mode auto|pr',
        );
        return 1;
      }
      if (field === 'everywhere' && (value === 'on' || value === 'off')) {
        const res = setSpaceEverywhere(config, name, value === 'on', homeDir);
        for (const m of res.messages) console.log(c.green(m));
        if (!res.ok) {
          for (const e of res.errors) printErrorWithHelp(e);
          return 1;
        }
        const comp = compileGlobalL0(config, { homeDir, trigger: 'cli' });
        if (!comp.ok) {
          for (const e of comp.errors) printErrorWithHelp(e);
          return 1;
        }
        return 0;
      }
      if (field === 'submit-mode' && (value === 'auto' || value === 'pr')) {
        const res = setSpaceSubmitMode(config, name, value, homeDir);
        for (const m of res.messages) console.log(c.green(m));
        if (!res.ok) {
          for (const e of res.errors) printErrorWithHelp(e);
          return 1;
        }
        return 0;
      }
      console.error(
        'Usage: faber-memory space set <name> everywhere on|off | faber-memory space set <name> submit-mode auto|pr',
      );
      return 1;
    }

    if (sub === 'remove') {
      const name = positional[1];
      if (!name) {
        console.error('Usage: faber-memory space remove <name> [--yes]');
        return 1;
      }
      if (!flags.yes && isInteractive()) {
        const ans = (
          await promptLine(c.yellow(`Remove space "${name}" from configuration (files stay)? [y/N]: `))
        ).toLowerCase();
        if (ans !== 'y' && ans !== 'yes') {
          console.log('Cancelled.');
          return 0;
        }
      }
      const res = removeSpace(config, name, homeDir);
      for (const m of res.messages) console.log(c.green(m));
      if (!res.ok) {
        for (const e of res.errors) printErrorWithHelp(e);
        return 1;
      }
      compileGlobalL0(config, { homeDir, trigger: 'cli' });
      return 0;
    }

    if (sub === 'enable' || sub === 'disable') {
      const name = positional[1];
      if (!name) {
        console.error(`Usage: faber-memory space ${sub} <name>`);
        return 1;
      }
      const gitRoot = findGitRoot(process.cwd());
      if (!gitRoot) {
        printErrorWithHelp('Not inside a Git repository; project spaces can only be enabled inside a Git repository.');
        return 1;
      }
      const res =
        sub === 'enable'
          ? enableSpaceInProject(config, name, gitRoot, homeDir)
          : disableSpaceInProject(config, name, gitRoot, homeDir);
      for (const m of res.messages) console.log(c.green(m));
      if (!res.ok) {
        for (const e of res.errors) printErrorWithHelp(e);
        return 1;
      }
      if (res.project) {
        const synced = syncProjectIndexFilesForFolder(config, res.project.id, gitRoot, { homeDir });
        for (const w of synced.warnings) console.warn(c.yellow(`Warning: ${w}`));
        // 14 FR-01: the Codex block lists the folders that have enabled spaces.
        const codexBlock = refreshInlineIndexBlocksForProjects(config, { homeDir });
        for (const w of codexBlock.warnings) console.warn(c.yellow(`Warning: ${w}`));
      }
      return 0;
    }

    if (!sub) {
      const spaces = getSpaces(config);
      const gitRoot = findGitRoot(process.cwd());
      if (!gitRoot) {
        console.log(c.bold('Active spaces (outside a Git repository):'));
        for (const s of spaces) {
          if (isDefaultSpace(s) || s.everywhere) {
            console.log(`  - ${getSpaceDisplayName(s)} (${isDefaultSpace(s) ? 'always on' : 'everywhere'})`);
          }
        }
        return 0;
      }

      const identity = detectProjectIdentity(gitRoot);
      const enabledSet = new Set(config.projects?.[identity.id]?.enabledSpaces || []);
      console.log(c.bold(`Spaces for project ${identity.id}:`));
      const toggleable: { num: number; name: string; enabled: boolean }[] = [];
      spaces.forEach((s, idx) => {
        const num = idx + 1;
        if (isDefaultSpace(s)) {
          console.log(`  ${num}. ${getSpaceDisplayName(s)} — always on (locked)`);
        } else if (s.everywhere) {
          console.log(`  ${num}. ${s.name} — on everywhere (locked)`);
        } else {
          const on = enabledSet.has(s.name);
          console.log(`  ${num}. ${s.name} — ${on ? c.green('on') : c.dim('off')}`);
          toggleable.push({ num, name: s.name, enabled: on });
        }
      });

      if (isInteractive() && toggleable.length > 0) {
        const raw = await promptLine('Enter space number(s) to toggle (comma-separated, Enter to skip): ');
        if (raw) {
          const picks = raw
            .split(/[,\s]+/)
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n));
          for (const pick of picks) {
            const target = toggleable.find((t) => t.num === pick);
            if (!target) continue;
            const res = target.enabled
              ? disableSpaceInProject(config, target.name, gitRoot, homeDir)
              : enableSpaceInProject(config, target.name, gitRoot, homeDir);
            for (const m of res.messages) console.log(c.green(m));
            for (const e of res.errors) printErrorWithHelp(e);
          }
          const synced = syncProjectIndexFilesForFolder(config, identity.id, gitRoot, { homeDir });
          for (const w of synced.warnings) console.warn(c.yellow(`Warning: ${w}`));
          // 14 FR-01: the Codex block lists the folders that have enabled spaces.
          const codexBlock = refreshInlineIndexBlocksForProjects(config, { homeDir });
          for (const w of codexBlock.warnings) console.warn(c.yellow(`Warning: ${w}`));
        }
      }
      return 0;
    }

    console.error('Unknown space subcommand. Use: space [list | add | set | remove | enable | disable]');
    return 1;
  }

  if (cmd === 'push') {
    const config = loadConfig(homeDir);
    const spaces = getSpaces(config);
    if (spaces.length === 0) {
      printErrorWithHelp('No spaces are configured.');
      return 1;
    }
    let failed = false;
    let pushedAny = false;
    for (const space of spaces) {
      if (space.readOnly) continue;
      if (!isDefaultSpace(space) && (space.submitMode || 'auto') === 'pr') continue;
      if (!hasRemote(space.path)) {
        if (isDefaultSpace(space) && spaces.length === 1) {
          printErrorWithHelp('personal memory has no remote; run faber-memory remote add <url>');
          return 1;
        }
        continue;
      }
      const res = await pushPersonalRoot(
        {
          uuid: space.uuid,
          path: space.path,
          scope: isDefaultSpace(space) ? 'personal' : 'team',
          remote: space.remote,
          defaultBranch: space.defaultBranch,
          pushMode: space.pushMode,
          readOnly: space.readOnly,
        },
        homeDir,
        { byUser: true },
      );
      pushedAny = true;
      if (res.ok) {
        console.log(c.green(`[${space.name}] ${res.message}`));
      } else {
        printErrorWithHelp(`[${space.name}] ${res.message}`);
        failed = true;
      }
    }
    if (!pushedAny && !failed) {
      if (isReadOnlyRoot(config.roots.personal) && spaces.length === 1) {
        printErrorWithHelp(READ_ONLY_MESSAGE);
        return 1;
      }
      console.log('No pushable spaces with a remote.');
    }
    return failed ? 1 : 0;
  }

  if (cmd === 'move') {
    const config = loadConfig(homeDir);
    const ref = positional[0];
    if (!ref || !ref.includes(':')) {
      console.error(
        'Usage: faber-memory move <space>:<id> --to <space> | faber-memory move --cancel <space>:<id>',
      );
      return 1;
    }
    const colonIdx = ref.indexOf(':');
    const fromSpace = ref.slice(0, colonIdx);
    const entryId = ref.slice(colonIdx + 1);
    if (flags.cancel) {
      const res = cancelMove(fromSpace, entryId, homeDir);
      for (const m of res.messages) console.log(c.green(m));
      for (const e of res.errors) printErrorWithHelp(e);
      return res.ok ? 0 : 1;
    }
    const toSpace = typeof flags.to === 'string' ? flags.to.trim() : '';
    if (!toSpace) {
      console.error('Usage: faber-memory move <space>:<id> --to <space>');
      return 1;
    }
    const res = startMove(config, fromSpace, entryId, toSpace, homeDir);
    for (const m of res.messages) console.log(c.green(m));
    for (const e of res.errors) printErrorWithHelp(e);
    return res.ok ? 0 : 1;
  }

  if (cmd === 'config') {
    const sub = positional[0];
    const config = loadConfig(homeDir);
    if (sub === 'export') {
      const outFile = positional[1];
      const res = exportPortableSettings(config, outFile);
      console.log(c.green(`Exported portable settings to ${res.filePath}.`));
      for (const n of res.notes) console.log(c.yellow(n));
      return 0;
    }
    if (sub === 'import') {
      const inFile = positional[1];
      if (!inFile) {
        console.error('Usage: faber-memory config import <file> [--yes]');
        return 1;
      }
      const absIn = path.resolve(inFile);
      if (!fs.existsSync(absIn)) {
        printErrorWithHelp(`Export file not found: ${absIn}`);
        return 1;
      }
      let incoming: PortableSettingsExport;
      try {
        incoming = JSON.parse(fs.readFileSync(absIn, 'utf8')) as PortableSettingsExport;
      } catch (err: unknown) {
        printErrorWithHelp(`Invalid export JSON: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
      }
      const plan = planImportSettings(config, incoming);
      console.log(c.bold('Import preview:'));
      if (plan.toAdd.length > 0) {
        console.log(`  Spaces to add: ${plan.toAdd.map((s) => s.name).join(', ')}`);
      }
      if (plan.toUpdate.length > 0) {
        console.log(`  Spaces to update: ${plan.toUpdate.map((s) => s.name).join(', ')}`);
      }
      if (plan.conflicts.length > 0) {
        console.log(
          c.yellow(
            `  Spaces skipped (remote differs): ${plan.conflicts.map((x) => x.name).join(', ')}`,
          ),
        );
      }
      console.log(`  Project enables to apply: ${plan.projectEnablesCount}`);
      for (const w of plan.warnings) console.warn(c.yellow(`Warning: ${w}`));

      const interactive = isInteractive() && !flags.yes;
      const folderOverrides: Record<string, string> = {};
      if (interactive) {
        const prompter = createPrompter();
        try {
          const conf = (await prompter.ask('Apply these settings? [y/N]: ')).toLowerCase();
          if (conf !== 'y' && conf !== 'yes') {
            console.log('Import cancelled. Nothing changed.');
            return 0;
          }
          for (const sp of plan.toAdd) {
            const defFolder = sp.isDefault
              ? getDefaultPersonalPath()
              : getDefaultSpacePath(sp.name);
            const ans = await prompter.ask(`Folder for space "${sp.name}" [${defFolder}]: `);
            folderOverrides[sp.name] = ans || defFolder;
          }
        } finally {
          prompter.close();
        }
      }

      const applied = applyImportSettings(config, incoming, { homeDir, folderOverrides });
      for (const m of applied.messages) console.log(c.green(m));
      for (const w of applied.warnings) console.warn(c.yellow(`Warning: ${w}`));
      for (const e of applied.errors) printErrorWithHelp(e);
      return applied.ok ? 0 : 1;
    }
    if (sub === 'set-path') {
      const scope = positional[1] as 'personal' | 'team';
      const newPath = positional[2];
      if (!scope || !newPath || !['personal', 'team'].includes(scope)) {
        console.error('Usage: faber-memory config set-path <personal|team> <new-path>');
        return 1;
      }
      const root = config.roots[scope];
      if (!root) {
        console.error(`Root "${scope}" is not configured yet.`);
        return 1;
      }
      const resolved = path.resolve(newPath);
      root.path = resolved;
      const sp = config.spaces?.find((s) => s.name === scope);
      if (sp) sp.path = resolved;
      saveConfig(config, homeDir);
      console.log(c.green(`Updated ${scope} root path to ${root.path} (uuid preserved: ${root.uuid})`));
      return 0;
    }
    if (sub === 'set-submit-mode') {
      const mode = positional[1] as TeamSubmitMode;
      if (!['auto', 'pr'].includes(mode) || !config.roots.team) {
        console.error('Usage: faber-memory config set-submit-mode <auto|pr>');
        return 1;
      }
      config.roots.team.submitMode = mode;
      const sp = config.spaces?.find((s) => s.name === 'team');
      if (sp) sp.submitMode = mode;
      saveConfig(config, homeDir);
      console.log(c.green(`Updated team submit mode to ${mode}`));
      return 0;
    }
    if (sub === 'set-push-mode') {
      const mode = positional[1] as PushMode;
      if (!['ask', 'auto', 'never'].includes(mode) || !config.roots.personal) {
        console.error('Usage: faber-memory config set-push-mode <ask|auto|never> (needs a personal root)');
        return 1;
      }
      config.roots.personal.pushMode = mode;
      const sp = config.spaces?.find((s) => isDefaultSpace(s));
      if (sp) sp.pushMode = mode;
      saveConfig(config, homeDir);
      console.log(c.green(`Updated personal push mode to ${mode}`));
      return 0;
    }
    const treeConfigCode = runTreeConfigCommand(sub, positional, config, homeDir);
    if (treeConfigCode !== null) return treeConfigCode;

    if (sub === 'set-direct-save') {
      const value = positional[1];
      if (value !== 'on' && value !== 'off') {
        console.error('Usage: faber-memory config set-direct-save <on|off>');
        return 1;
      }
      config.directUserSave = value === 'on';
      saveConfig(config, homeDir);
      console.log(
        c.green(
          value === 'on'
            ? 'Direct save is on: memories you ask the agent to remember are saved to personal memory at once.'
            : 'Direct save is off: memories you ask the agent to remember wait for review like any proposal.',
        ),
      );
      return 0;
    }
    if (sub === 'unset') {
      const scope = positional[1] as 'personal' | 'team';
      if (!scope || !['personal', 'team'].includes(scope)) {
        console.error('Usage: faber-memory config unset <personal|team>');
        return 1;
      }
      const existing = config.roots[scope];
      if (!existing) {
        console.log(`Root "${scope}" is not configured.`);
        return 0;
      }
      delete config.roots[scope];
      if (config.spaces) {
        config.spaces = config.spaces.filter((s) => s.name !== scope);
      }
      saveConfig(config, homeDir);
      console.log(
        c.green(
          `Disconnected ${scope} root from config (files on disk at ${existing.path} were kept intact).`,
        ),
      );
      return 0;
    }
    console.log(JSON.stringify(config, null, 2));
    return 0;
  }

  if (cmd === 'compile') {
    const config = loadConfig(homeDir);
    const checkOnly = Boolean(flags.check);
    const standaloneRepoDir = typeof flags.repo === 'string' ? path.resolve(flags.repo) : undefined;
    const res = compileGlobalL0(config, {
      homeDir,
      checkOnly,
      includeProjectCheck: checkOnly,
      cwd: process.cwd(),
      standaloneRepoDir,
    });
    for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
    if (!res.ok) {
      for (const e of res.errors) printErrorWithHelp(e);
      return 1;
    }
    const whole = formatWholeCount(res.expandedCount ?? 0);
    if (checkOnly) {
      console.log(
        c.green(
          `OK: compile --check passed (${res.estimatedTokens}/${res.budget} estimated tokens; ${whole} in the global index).`,
        ),
      );
    } else {
      console.log(
        c.green(
          `Compiled L0 to ${res.outputPath} (${res.estimatedTokens}/${res.budget} estimated tokens; ${whole} in the global index).`,
        ),
      );
      if (res.migrationNote) {
        console.log(c.cyan(res.migrationNote));
      }
    }
    // 13 FR-04: the current project's index, when there is one; other refreshed projects are not reported.
    const projRes = resolveProjectRoot(undefined, process.cwd());
    if (projRes.projectId && getProjectEnabledSpacesInSectionOrder(config, projRes.projectId).length > 0) {
      const proj = compileProjectIndex(config, projRes.projectId);
      if (proj.ok) {
        console.log(c.green(`Project index: ${formatWholeCount(proj.expandedCount ?? 0)}.`));
      }
    }
    return 0;
  }

  if (cmd === 'sync') {
    const config = loadConfig(homeDir);
    const timeoutMs = typeof flags.timeout === 'string' ? Number(flags.timeout) : 5000;
    const res = await syncAllRoots(config, { homeDir, timeoutMs, recompile: true });
    for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
    if (!res.ok) {
      for (const e of res.errors) printErrorWithHelp(e);
      return 1;
    }
    console.log(
      c.green(
        res.advanced
          ? 'Synced remote updates and recompiled L0.'
          : 'Already up to date; L0 compiled.',
      ),
    );
    return 0;
  }

  if (cmd === 'approve') {
    const config = loadConfig(homeDir);
    const allSpaces = getSpaces(config);
    if (allSpaces.length > 0 && allSpaces.every((s) => s.readOnly)) {
      printErrorWithHelp(READ_ONLY_MESSAGE);
      return 1;
    }
    const ids = positional;
    if (ids.length === 0) {
      console.error('Usage: faber-memory approve <proposal-id> [...]');
      return 1;
    }
    const proposals = [];
    const treeProposals = [];
    for (const id of ids) {
      const tp = findTreeProposalById(id, homeDir);
      if (tp) {
        treeProposals.push(tp);
        continue;
      }
      const p = findProposalById(id, homeDir);
      if (!p) {
        console.error(c.red(`Error: Proposal "${id}" not found.`));
        return 1;
      }
      proposals.push(p);
    }
    const modeOverride =
      flags.mode === 'pr' || flags.mode === 'auto' ? (flags.mode as TeamSubmitMode) : undefined;
    let personalCommittedAny = false;
    if (proposals.length > 0) {
      const outcome = await approveProposalsBatch(config, proposals, {
        homeDir,
        teamSubmitModeOverride: modeOverride,
      });
      for (const m of outcome.messages) console.log(m);
      if (!outcome.ok) {
        for (const e of outcome.errors) printErrorWithHelp(e);
        return 1;
      }
      if (outcome.personalCommitted) personalCommittedAny = true;
    }
    for (const tp of treeProposals) {
      const outcome = await approveTreeProposal(config, tp, {
        homeDir,
        teamSubmitModeOverride: modeOverride,
      });
      for (const m of outcome.messages) console.log(m);
      if (!outcome.ok) {
        for (const e of outcome.errors) printErrorWithHelp(e);
        return 1;
      }
      if (outcome.personalCommitted) personalCommittedAny = true;
    }
    if (personalCommittedAny) {
      const ask: Ask | undefined = isInteractive() && !flags.yes ? (q) => promptLine(q) : undefined;
      await afterPersonalCommit(config, homeDir, ask);
    }
    return 0;
  }

  if (cmd === 'undo') {
    const config = loadConfig(homeDir);
    const entryId = positional[0];
    if (!entryId) {
      console.error('Usage: faber-memory undo <entry-id>   (undo a memory saved directly on your word)');
      return 1;
    }
    const res = undoDirectSave(config, entryId, homeDir);
    for (const m of res.messages) console.log(m);
    if (!res.ok) {
      for (const e of res.errors) printErrorWithHelp(e);
      return 1;
    }
    const ask: Ask | undefined = isInteractive() && !flags.yes ? (q) => promptLine(q) : undefined;
    await afterPersonalCommit(config, homeDir, ask);
    return 0;
  }

  if (cmd === 'reject') {
    if (flags.all) {
      const proposals = reconcileAwaitingCommitProposals(homeDir);
      if (proposals.length === 0) {
        console.log('No pending proposals to reject.');
        return 0;
      }
      if (!flags.yes) {
        const ans = (
          await promptLine(
            c.yellow(`Reject and delete all ${proposals.length} pending proposal(s)? [y/N]: `),
          )
        ).toLowerCase();
        if (ans !== 'y' && ans !== 'yes') {
          console.log('Cancelled. No proposals were removed.');
          return 0;
        }
      }
      for (const p of proposals) {
        rejectProposal(p.id, homeDir);
      }
      console.log(c.green(`Rejected and removed ${proposals.length} pending proposal(s).`));
      return 0;
    }

    const id = positional[0];
    if (!id) {
      console.error('Usage: faber-memory reject <proposal-id> | faber-memory reject --all [--yes]');
      return 1;
    }
    try {
      const tp = findTreeProposalById(id, homeDir);
      if (tp) {
        const removed = rejectTreeProposal(id, homeDir);
        console.log(c.green(`Rejected and removed tree proposal ${removed.id}.`));
        return 0;
      }
      const removed = rejectProposal(id, homeDir);
      console.log(c.green(`Rejected and removed proposal ${removed.id}.`));
      return 0;
    } catch (err: unknown) {
      printErrorWithHelp(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  if (cmd === 'reset') {
    const config = loadConfig(homeDir);
    const includePersonal = Boolean(flags['include-personal-repo']);
    const personalPath = config.roots.personal?.path;

    console.log(c.bold(c.yellow('FaberSEP Memory Reset')));
    console.log('This will:');
    console.log('  1. Undo agent wiring (remove faber-memory blocks & MCP entries).');
    console.log(
      `  2. Delete local state directory: ${homeDir} (config, compiled L0, pre-memory, metrics.jsonl, team clone).`,
    );
    if (includePersonal && personalPath) {
      console.log(c.red(`  3. Delete personal memory Git repository: ${personalPath}`));
    } else if (personalPath) {
      console.log(
        c.dim(
          `  (Personal Git repo at ${personalPath} will be kept. Pass --include-personal-repo to delete it too.)`,
        ),
      );
    }

    if (!flags.yes) {
      const ans = (
        await promptLine(c.yellow('Continue with reset? [y/N]: '))
      ).toLowerCase();
      if (ans !== 'y' && ans !== 'yes') {
        console.log('Reset cancelled.');
        return 0;
      }
    }

    withHistoryLock(homeDir, () => {
      try {
        planOrApplyInit(config, { undo: true, homeDir, resetting: true });
      } catch {
        // Best-effort undo even if config is partial.
      }
      try {
        removeAllRememberedProjectFiles(config);
      } catch {
        // Best-effort cleanup of project files.
      }
      fs.rmSync(homeDir, { recursive: true, force: true });
    });
    if (includePersonal && personalPath && fs.existsSync(personalPath)) {
      fs.rmSync(personalPath, { recursive: true, force: true });
    }

    console.log(c.green('Reset complete.'));
    return 0;
  }

  async function runWebCommand(initialView: InitialWebView): Promise<number> {
    const portCheck = validatePortArg(flags.port);
    if (!portCheck.ok) {
      printErrorWithHelp(portCheck.error);
      return 1;
    }
    const idleCheck = validateIdleTimeoutArg(flags['idle-timeout']);
    if (!idleCheck.ok) {
      printErrorWithHelp(idleCheck.error);
      return 1;
    }

    let srv;
    try {
      srv = await startWebServer({
        homeDir,
        cwd: process.cwd(),
        port: portCheck.port,
        idleTimeoutMinutes: idleCheck.minutes,
        readOnly: Boolean(flags['read-only']),
        initialView,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      printErrorWithHelp(`Failed to start local web UI: ${msg}`);
      return 1;
    }

    const onSignal = () => {
      void srv.close();
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    try {
      const modeLabel = srv.readOnly ? 'read-only' : 'writable';
      const timeoutLabel = idleCheck.minutes > 0 ? `${idleCheck.minutes}m idle timeout` : 'idle timeout disabled';
      console.log(c.bold('FaberSEP Memory Web UI'));
      console.log(`URL: ${srv.authUrl}`);
      console.log(c.dim(`Mode: ${modeLabel} | Loopback only (127.0.0.1) | ${timeoutLabel}`));

      if (!flags['no-open'] && isInteractive()) {
        const opened = openBrowserBestEffort(srv.authUrl);
        if (!opened) {
          console.log(c.dim('Could not launch browser automatically; open the URL above manually.'));
        }
      }

      const reason = await srv.waitForClose;
      if (reason === 'idle') {
        console.log(c.dim('Local web UI shut down after idle timeout.'));
      }
    } finally {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
    return 0;
  }

  if (cmd === 'web') {
    return runWebCommand('auto');
  }

  if (cmd === 'review') {
    if (flags.web) {
      return runWebCommand('review');
    }
    const config = loadConfig(homeDir);
    if (isReadOnlyRoot(config.roots.personal)) {
      printErrorWithHelp(READ_ONLY_MESSAGE);
      return 1;
    }
    const rawProposals = reconcileAwaitingCommitProposals(homeDir).filter(
      (p) => p.status !== 'awaiting_commit',
    );
    const pendingTreeProposals = listTreeProposals(homeDir);
    if (rawProposals.length === 0 && pendingTreeProposals.length === 0) {
      console.log('No pending proposals to review.');
      return 0;
    }
    // 10 FR-10 / CTI-138: show pending tree proposals as readable diffs
    if (pendingTreeProposals.length > 0) {
      for (const tp of pendingTreeProposals) {
        const sp = findSpaceByName(config, tp.space);
        const loadedSp = sp ? loadSpaceFromHead(sp) : undefined;
        const currentTree = sp && loadedSp ? loadSpaceTreeFromHead(sp, loadedSp.entries, config).tree : undefined;
        console.log(`\n${c.dim(hr('═', 68))}`);
        console.log(c.bold(c.cyan(`Tree Proposal ${tp.id} (${tp.source}) — space: ${tp.space}`)));
        // 12 FR-06: persistent proposal warnings (e.g. auto-placed entries) come before the diff.
        for (const w of tp.warnings || []) console.log(c.yellow(`Warning: ${w}`));
        console.log(
          formatTreeDiff(currentTree, tp.tree, loadedSp?.entries || [], tp.space, config),
        );
        console.log(
          c.dim(`Approve: faber-memory approve ${tp.id}  |  Reject: faber-memory reject ${tp.id}`),
        );
      }
      if (rawProposals.length === 0) {
        return 0;
      }
    }
    // FR-12 (SPC-59): group pending proposals by target space
    const proposals = [...rawProposals].sort((a, b) => {
      const sa = a.scope === 'project' ? 'project' : (resolveProposalSpace(config, a)?.name || `~orphaned:${a.space || a.scope}`);
      const sb = b.scope === 'project' ? 'project' : (resolveProposalSpace(config, b)?.name || `~orphaned:${b.space || b.scope}`);
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
    });
    const reviewProjRes = resolveProjectRoot(undefined, process.cwd());

    type Decision = 'approve' | 'reject' | 'skip';
    const decisions = new Map<string, Decision>();

    // One readline for the whole review, so the push question (feature 03 FR-02) reads the same input.
    let rl: readline.Interface | undefined;
    let askPush: Ask | undefined;
    if (flags['approve-all']) {
      for (const p of proposals) decisions.set(p.id, 'approve');
    } else {
      const reviewRl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl = reviewRl;
      let interrupted = false;
      reviewRl.on('SIGINT', () => {
        interrupted = true;
        console.log(c.yellow('\nInterrupted — saving decisions made so far...'));
        reviewRl.close();
      });

      const lineIter = reviewRl[Symbol.asyncIterator]();
      const ask = async (q: string): Promise<string | null> => {
        if (interrupted) return null;
        process.stdout.write(q);
        const next = await lineIter.next();
        if (next.done) return null;
        return String(next.value);
      };
      if (isInteractive() && !flags.yes) askPush = ask;

      const MAX_PREVIEW_LINES = 12;

      try {
        let idx = 0;
        let showFull = false;

        while (idx < proposals.length && !interrupted) {
          const p = proposals[idx];
          const approvedCount = [...decisions.values()].filter((d) => d === 'approve').length;
          const rejectedCount = [...decisions.values()].filter((d) => d === 'reject').length;
          const skippedCount = [...decisions.values()].filter((d) => d === 'skip').length;
          const prevDecision = decisions.get(p.id);

          console.log(`\n${c.dim(hr('═', 68))}`);
          console.log(
            `${c.bold(c.cyan(`[ ${idx + 1} / ${proposals.length} ]`))}  ` +
              `${c.green(`Approved: ${approvedCount}`)} | ` +
              `${c.red(`Rejected: ${rejectedCount}`)} | ` +
              `${c.yellow(`Skipped: ${skippedCount}`)}` +
              (prevDecision ? c.dim(`  (current: ${prevDecision})`) : ''),
          );
          console.log(c.dim(hr('─', 68)));
          const targetSpace = resolveProposalSpace(config, p);
          const spaceDisplay =
            p.scope === 'project'
              ? 'project'
              : targetSpace
                ? getSpaceDisplayName(targetSpace)
                : '(no target — space removed)';
          const remoteDisplay =
            p.scope === 'project'
              ? ''
              : targetSpace
                ? `  ${c.bold('Remote:')} ${targetSpace.remote ? stripRemoteCredentials(targetSpace.remote) : (getRemoteUrl(targetSpace.path) ? stripRemoteCredentials(getRemoteUrl(targetSpace.path)!) : 'local only')}`
                : '';
          console.log(
            `${c.bold('ID:')} ${c.cyan(p.entryId)}  ` +
              `${c.bold('Space:')} ${c.magenta(spaceDisplay)}${remoteDisplay}  ` +
              `${c.bold('Type:')} ${p.type}  ` +
              `${c.bold('Action:')} ${p.action}` +
              (p.targetId ? ` (target: ${p.targetId})` : ''),
          );
          console.log(`${c.bold('Summary:')} ${p.summary}`);
          if (p.forceNew && p.reason) {
            console.log(`${c.yellow('force_new reason:')} ${p.reason}`);
          }
          if (p.source === 'user') {
            console.log(`${c.green('User asked:')} "${p.userQuote || ''}"`);
          }
          console.log(c.dim(hr('─', 68)));

          const bodyLines = p.body.split('\n');
          if (!showFull && bodyLines.length > MAX_PREVIEW_LINES) {
            console.log(bodyLines.slice(0, MAX_PREVIEW_LINES).join('\n'));
            console.log(
              c.dim(
                `... (+${bodyLines.length - MAX_PREVIEW_LINES} more lines — press [v] to view full body)`,
              ),
            );
          } else {
            console.log(p.body);
          }
          console.log(c.dim(hr('─', 68)));

          const navHints = [
            c.green('[a]pprove'),
            c.cyan('[e]dit'),
            ...(p.scope !== 'project' ? [c.magenta('[t]arget')] : []),
            c.red('[r]eject'),
            c.yellow('[s]kip'),
            ...(!showFull && bodyLines.length > MAX_PREVIEW_LINES ? ['[v]iew full'] : []),
            ...(idx > 0 ? ['[b]ack'] : []),
            c.dim('[q]uit & save'),
          ].join('  ');

          const rawAns = await ask(`${navHints}\n> `);
          if (rawAns === null) break;
          const answer = rawAns.trim().toLowerCase();

          if (answer === 'v' || answer === 'view') {
            showFull = true;
            continue;
          }

          if (answer === 'b' || answer === 'back') {
            if (idx > 0) {
              idx--;
              showFull = false;
            } else {
              console.log(c.dim('Already at the first proposal.'));
            }
            continue;
          }

          if (answer === 'q' || answer === 'quit') {
            break;
          }

          showFull = false;

          if (answer === 'a' || answer === 'approve') {
            decisions.set(p.id, 'approve');
            idx++;
          } else if (answer === 'e' || answer === 'edit') {
            const newBodyRaw = await ask('New body (single line or leave empty to keep): ');
            if (newBodyRaw === null) break;
            const newBody = newBodyRaw.trim();
            if (newBody) {
              p.body = newBody;
              saveProposal(p, homeDir);
            }
            const confirmRaw = await ask('Approve edited proposal? [y/N]: ');
            if (confirmRaw === null) break;
            const confirm = confirmRaw.trim().toLowerCase();
            if (confirm === 'y' || confirm === 'yes') {
              decisions.set(p.id, 'approve');
            } else {
              decisions.set(p.id, 'skip');
            }
            idx++;
          } else if (answer === 't' || answer === 'target') {
            const newSpaceRaw = await ask('New target space name: ');
            if (newSpaceRaw === null) break;
            const newSpace = newSpaceRaw.trim();
            if (newSpace) {
              const retarget = retargetProposal(config, p, newSpace, {
                homeDir,
                projectId: reviewProjRes.projectId,
              });
              if (!retarget.ok) {
                console.log(c.red(retarget.error || 'Could not change target space.'));
              } else {
                const updatedSpace = resolveProposalSpace(config, p);
                const rem = updatedSpace?.remote
                  ? stripRemoteCredentials(updatedSpace.remote)
                  : updatedSpace && getRemoteUrl(updatedSpace.path)
                    ? stripRemoteCredentials(getRemoteUrl(updatedSpace.path)!)
                    : 'local only';
                console.log(
                  c.green(`Target changed to ${newSpace} (remote: ${rem}). Still pending.`),
                );
              }
            }
            continue;
          } else if (answer === 'r' || answer === 'reject') {
            decisions.set(p.id, 'reject');
            idx++;
          } else {
            decisions.set(p.id, 'skip');
            idx++;
          }
        }
      } catch (err) {
        reviewRl.close();
        throw err;
      }
    }

    const toApprove: Proposal[] = [];
    const toReject: Proposal[] = [];
    for (const p of proposals) {
      const d = decisions.get(p.id);
      if (d === 'approve') toApprove.push(p);
      else if (d === 'reject') toReject.push(p);
    }

    for (const p of toReject) {
      rejectProposal(p.id, homeDir);
    }

    let exitCode = 0;
    if (toApprove.length > 0) {
      const outcome = await approveProposalsBatch(config, toApprove, { homeDir });
      for (const m of outcome.messages) console.log(m);
      if (!outcome.ok) {
        for (const e of outcome.errors) printErrorWithHelp(e);
        exitCode = 1;
      } else if (outcome.personalCommitted) {
        await afterPersonalCommit(config, homeDir, askPush);
      }
    }
    rl?.close();

    const remainingCount = proposals.length - toApprove.length - toReject.length;
    console.log(
      `\n${c.bold('Review summary:')} ` +
        `${c.green(`${toApprove.length} approved`)} | ` +
        `${c.red(`${toReject.length} rejected`)} | ` +
        `${c.yellow(`${remainingCount} remaining in pre-memory`)}`,
    );
    return exitCode;
  }

  if (cmd === 'status') {
    const config = loadConfig(homeDir);
    const projectRes = resolveProjectRoot(undefined, process.cwd());
    const loaded = loadAllScopes(config, projectRes);
    const proposals = reconcileAwaitingCommitProposals(homeDir);

    console.log(c.bold('FaberSEP Memory Status'));
    const l0Path = getCompiledL0Path(homeDir);
    const l0Present = fs.existsSync(l0Path);
    console.log(
      `  Compiled L0: ${l0Path} (${l0Present ? c.green('present') : c.yellow('missing')})`,
    );
    if (config.roots.team) {
      console.log(
        `  Team root: ${config.roots.team.path} (HEAD: ${getHeadSha(config.roots.team.path)?.slice(0, 8) || 'none'}, mode: ${config.roots.team.submitMode || 'auto'})`,
      );
    }
    if (config.roots.personal) {
      const pr = config.roots.personal;
      const mode = pr.readOnly ? 'read-only host' : `push: ${getPushMode(pr)}`;
      console.log(
        `  Personal root: ${pr.path} (HEAD: ${getHeadSha(pr.path)?.slice(0, 8) || 'none'}, ${mode})`,
      );
      const reminder = getUnpushedReminder(config, homeDir);
      if (reminder) console.log(c.yellow(`  ${reminder}`));
      console.log(
        `  Direct save: ${isDirectUserSaveOn(config) ? 'on' : 'off'} (${countRecentDirectSaves(homeDir)} in the last ${DIRECT_SAVE_RECENT_DAYS} days)`,
      );
    }
    console.log(
      `  Project root: ${projectRes.projectRoot || 'none'} (source: ${projectRes.source})`,
    );

    if (loaded.uncommittedWarnings.length > 0) {
      console.log(c.yellow('Warnings:'));
      for (const w of loaded.uncommittedWarnings) console.log(`  - ${w}`);
    }

    const nowMs = Date.now();
    const staleMs = config.staleDays * 24 * 60 * 60 * 1000;
    console.log(`Pending proposals: ${proposals.length}`);
    for (const p of proposals) {
      const ageDays = Math.floor((nowMs - Date.parse(p.createdAt)) / (24 * 60 * 60 * 1000));
      const isStale = nowMs - Date.parse(p.createdAt) > staleMs;
      const flagsList: string[] = [p.status];
      if (isStale) flagsList.push(`STALE (${ageDays}d > ${config.staleDays}d)`);
      if (p.source === 'user') flagsList.push('user asked');
      console.log(`  - ${p.id} [${p.scope}/${p.action}] (${flagsList.join(', ')}): ${p.summary}`);
      if (p.status === 'awaiting_commit' && p.targetFilePath) {
        console.log(`    file: ${p.targetFilePath} — run "git add ${p.targetFilePath} && git commit" to activate`);
      }
      if (p.status === 'push_failed' && p.error) {
        console.log(c.red(`    push error: ${p.error}`));
      }
    }
    return 0;
  }

  if (cmd === 'import') {
    const config = loadConfig(homeDir);
    const from = flags.from as ImportSourceType | undefined;
    const sourcePath = positional[0];
    if (!from || !sourcePath) {
      console.error(
        'Usage: faber-memory import --from <markdown-dir|claude-memory|agents-md|cursor-rules> <path> [--scope personal|team|project] [--split-headings] [--normalize-paths] [--approve]',
      );
      return 1;
    }
    try {
      const res = await runImport(config, {
        from,
        sourcePath: path.resolve(sourcePath),
        scope: typeof flags.scope === 'string' ? (flags.scope as Scope) : 'personal',
        splitHeadings: Boolean(flags['split-headings']),
        normalizePaths: Boolean(flags['normalize-paths']),
        approve: Boolean(flags.approve),
        homeDir,
        cwd: process.cwd(),
      });
      console.log(c.green(`Staged ${res.staged.length} proposal(s) in pre-memory.`));
      if (res.approvedIds.length > 0) {
        console.log(c.green(`Approved ${res.approvedIds.length} proposal(s) in solo mode.`));
      }
      if (res.normalizedPaths.length > 0) {
        console.log(
          c.cyan(`Normalized machine paths to ~/ in ${res.normalizedPaths.length} file(s):`),
        );
        for (const n of res.normalizedPaths) {
          console.log(`  - ${n.source} (${n.replacements} replacement(s))`);
        }
      }
      if (res.skippedIndex.length > 0) {
        console.log(
          c.dim(
            `Index files skipped (${res.skippedIndex.length}) — faber-memory compiles its own L0 MEMORY.md index:`,
          ),
        );
        for (const f of res.skippedIndex) {
          console.log(c.dim(`  - ${f}`));
        }
        console.log(c.dim(`  Details: ${troubleshootingLink('index-files')}`));
      }
      if (res.duplicates.length > 0) {
        console.log(c.yellow(`Duplicates skipped (${res.duplicates.length}):`));
        for (const d of res.duplicates) {
          console.log(`  - ${d.source} matches "${d.matchedId}" (${d.summary})`);
        }
      }
      if (res.skippedHygiene.length > 0) {
        console.log(c.yellow(`Hygiene skipped (${res.skippedHygiene.length}):`));
        for (const s of res.skippedHygiene) {
          console.log(`  - ${s.source}: ${s.reason}`);
          if (s.snippet) {
            console.log(c.dim(`    snippet: ${s.snippet}`));
          }
          if (s.anchor === 'machine-specific-paths') {
            console.log(
              c.cyan(
                '    hint: Replace /Users/<name>/ or /home/<name>/ with ~/, or re-run with --normalize-paths.',
              ),
            );
          } else {
            console.log(
              c.cyan('    hint: Remove the secret/token and reference an env var name instead.'),
            );
          }
          console.log(c.dim(`    details: ${troubleshootingLink(s.anchor)}`));
        }
      }
      if (res.skippedHygiene.length > 0) {
        console.log(
          c.yellow(
            `NOT imported: ${res.skippedHygiene.length} item(s) were left out because of the hygiene check above. Fix them (or add --normalize-paths for paths) and run import again; already staged items are not duplicated.`,
          ),
        );
      }
      for (const n of res.notes) console.log(n);
      return 0;
    } catch (err: unknown) {
      printErrorWithHelp(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  if (cmd === 'init') {
    const config = loadConfig(homeDir);
    const undo = Boolean(flags.undo);
    // init applies by default; --preview (alias --dry-run) only shows the diff.
    // --apply is kept as a no-op alias for older docs and scripts.
    const preview = Boolean(flags.preview || flags['dry-run']);
    if (preview && flags.apply) {
      printErrorWithHelp('Use either --preview or --apply, not both.');
      return 1;
    }
    const apply = !undo && !preview;
    const projectHint = Boolean(flags['project-hint']);
    // Stop before the personal repo, config or any prompt is touched.
    if (!undo && !resolveGlobalCommand()) {
      printErrorWithHelp(MISSING_GLOBAL_COMMAND_MESSAGE);
      return 1;
    }

    // FR-02: default space in `init` (interactive numbered questions or defaults)
    if (!undo) {
      const requested = positional[0] ? path.resolve(positional[0]) : undefined;
      const requestedRemote = typeof flags.remote === 'string' ? flags.remote.trim() : undefined;
      const currentSpace = getDefaultSpace(config);
      const current = currentSpace?.path || config.roots.personal?.path;
      const currentRemote =
        currentSpace?.remote ||
        (current && isGitRepo(current) ? getRemoteUrl(current) || undefined : undefined);

      if (requested && current && path.resolve(current) !== requested) {
        printErrorWithHelp(
          `Personal memory is already at ${current}. To move it, run: faber-memory config set-path personal ${requested}`,
        );
        return 1;
      }

      const interactiveInit = isInteractive() && !flags.yes && !preview && !requested && !requestedRemote;
      let chosenFolder: string | undefined;
      let chosenRemote: string | undefined;
      let initPrompter: ReturnType<typeof createPrompter> | undefined;

      try {
        if (interactiveInit) {
          initPrompter = createPrompter();
          const defaultFolder = current || getDefaultPersonalPath();
          const folderAns = await initPrompter.ask(`1. Default space folder [${defaultFolder}]: `);
          chosenFolder = path.resolve(folderAns || defaultFolder);

          const remotePrompt = currentRemote
            ? `2. Git remote [${currentRemote}] (Enter to keep): `
            : '2. Git remote (Enter to skip): ';
          const remoteAns = await initPrompter.ask(remotePrompt);
          chosenRemote = remoteAns || currentRemote;
        } else {
          chosenFolder =
            requested && !current
              ? requested
              : !current && !config.roots.team
                ? getDefaultPersonalPath()
                : undefined;
          chosenRemote = requestedRemote;
        }

        // As in setup: refuse before anything is created or committed, and keep the active root until linked.
        const linking = Boolean(chosenRemote && chosenRemote !== currentRemote && !preview);
        const newFolder = chosenFolder && (!current || path.resolve(current) !== chosenFolder) ? chosenFolder : undefined;
        const blocker = linking && newFolder ? getLinkBlocker(newFolder) : null;
        if (blocker) {
          printErrorWithHelp(blocker);
          return 1;
        }
        const previousConfig = linking && current ? structuredClone(config) : undefined;

        if (chosenFolder && (!current || path.resolve(current) !== chosenFolder)) {
          if (preview) {
            console.log(c.cyan(`Would create your personal memory folder at ${chosenFolder}.`));
          } else {
            createPersonalRoot(config, chosenFolder);
            if (!previousConfig) saveConfig(config, homeDir);
            console.log(c.green(`Created your personal memory folder at ${chosenFolder}.`));
            printUncommittedNotesHint(chosenFolder);
          }
        } else if (!current && !config.roots.team && !preview && chosenFolder) {
          createPersonalRoot(config, chosenFolder);
          saveConfig(config, homeDir);
          console.log(c.green(`Created your personal memory folder at ${chosenFolder}.`));
        }

        if (chosenRemote && chosenRemote !== currentRemote && !preview) {
          let allowPublic = Boolean(flags['allow-public']);
          if (!allowPublic) {
            const vis = await checkRepoVisibility(chosenRemote);
            if (vis === 'public') {
              if (interactiveInit && initPrompter) {
                const conf = (
                  await initPrompter.ask(
                    c.yellow(
                      'This repository is public: anyone can read your personal memory. Link it anyway? [y/N]: ',
                    ),
                  )
                ).toLowerCase();
                if (conf === 'y' || conf === 'yes') {
                  allowPublic = true;
                } else {
                  console.log(c.yellow('Skipped linking public remote.'));
                  chosenRemote = undefined;
                  saveConfig(config, homeDir);
                }
              }
            }
          }
          if (chosenRemote) {
            const remRes = await addPersonalRemote(config, chosenRemote, {
              allowPublic,
              homeDir,
            });
            for (const m of remRes.messages) console.log(m);
            for (const e of remRes.errors) printErrorWithHelp(e);
            if (remRes.ok) {
              const defSpace = getDefaultSpace(config);
              if (defSpace) {
                defSpace.remote = chosenRemote;
                saveConfig(config, homeDir);
              }
            } else if (!interactiveInit) {
              return 1;
            } else if (previousConfig) {
              Object.assign(config, previousConfig);
            }
          }
        } else if (!interactiveInit && !preview && !current && !config.roots.team && !chosenRemote) {
          console.log(c.dim(`Default space: ${getDefaultPersonalPath()} (no remote).`));
        }

        // 10 FR-17 (CTI-184..CTI-191): Tree client/model and auto-update questions
        await runInitTreeQuestions(config, homeDir, {
          interactive: interactiveInit,
          preview,
          yes: Boolean(flags.yes),
          ask: initPrompter ? (q) => initPrompter!.ask(q) : undefined,
        });
      } finally {
        initPrompter?.close();
      }
    }
    const engines =
      typeof flags.engine === 'string'
        ? (flags.engine.split(',').map((e) => e.trim()) as EngineName[])
        : undefined;

    try {
      const res = planOrApplyInit(config, {
        apply,
        undo,
        engines,
        projectHint,
        homeDir,
      });
      if (undo) {
        removeAllRememberedProjectFiles(config);
      }

      // Default output is one plain line per assistant; --details adds the
      // file-by-file Before/After view for those who want it.
      const details = Boolean(flags.details);
      const mode = undo ? 'undo' : preview ? 'preview' : 'apply';
      const skipped = res.plans.filter((p) => p.skipped);
      const allSkipped =
        skipped.length > 0 && res.plans.every((p) => skipped.some((s) => s.engine === p.engine));
      const heading =
        mode === 'undo'
          ? 'Disconnecting memory from your assistants:'
          : mode === 'preview'
            ? 'Preview: nothing was written.'
            : allSkipped
              ? 'The MCP config could not be edited safely:'
              : 'Memory is connected to your assistants:';
      console.log(c.bold(heading));
      console.log(formatInitSummary(res.plans, mode));
      for (const p of skipped) console.warn(c.yellow(`Skipped: ${p.skipped}`));
      for (const a of res.approvals) console.log(`  ${a}`);
      for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
      if (details) {
        for (const n of res.notes) console.log(c.yellow(n));
        for (const p of res.plans) console.log(formatPlanBeforeAfter(p));
      }
      if (res.projectHint) {
        console.log(`\nProject hint: ${res.projectHint}`);
      }
      console.log('');
      if (undo) {
        console.log(
          'Your memories and pending proposals were kept. (Use "faber-memory reset" to wipe local state.)',
        );
        if (res.backups.length > 0) {
          console.log(c.dim(`Backups kept, not restored: ${res.backups.join(', ')}`));
        }
      } else if (preview) {
        console.log(`Run ${c.cyan('faber-memory init')} to apply.`);
      } else {
        const changed = res.plans.some((p) => p.changed);
        if (changed && !allSkipped) console.log('Start a new chat in your assistant to use memory.');
        if (skipped.length > 0) console.log('Some MCP configs were skipped; the messages above say what to do.');
        else if (!changed) console.log('Everything was already set up.');
      }
      if (!details) {
        const again = undo ? 'faber-memory init --undo --details' : preview ? 'faber-memory init --preview --details' : 'faber-memory init --details';
        console.log(c.dim(`See which files are touched and how: ${again}`));
      }
      if (!undo && !preview) {
        console.log(c.dim('Undo any time: faber-memory init --undo'));
      }
      return 0;
    } catch (err: unknown) {
      printErrorWithHelp(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  if (cmd === 'stats') {
    const daysCheck = validateDaysArg(flags.days);
    if (!daysCheck.ok) {
      printErrorWithHelp(daysCheck.error);
      return 1;
    }

    const report = computeStats({
      days: daysCheck.days,
      includeCache: Boolean(flags.cache),
      engine: typeof flags.engine === 'string' ? flags.engine : undefined,
      logDir: typeof flags['log-dir'] === 'string' ? path.resolve(flags['log-dir']) : undefined,
      homeDir,
      cwd: process.cwd(),
    });

    if (flags.share) {
      const card = buildShareableBenchmark(report);
      if (flags.json) {
        console.log(JSON.stringify(card, null, 2));
      } else {
        console.log(formatShareableMarkdown(card));
      }
      return 0;
    }

    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
      return 0;
    }

    console.log(formatStatsReport(report));
    return 0;
  }

  if (cmd === 'audit') {
    try {
      const unknown = Object.keys(flags).filter((k) => !['json', 'strict', 'stale-days'].includes(k));
      if (
        unknown.length > 0 ||
        positional.length > 0 ||
        (flags.json !== undefined && flags.json !== true) ||
        (flags.strict !== undefined && flags.strict !== true)
      ) {
        throw new Error('Invalid options. Usage: faber-memory audit [--json] [--stale-days <n>] [--strict]');
      }
      let staleDays: number | undefined;
      if (flags['stale-days'] !== undefined) {
        const raw = flags['stale-days'];
        if (typeof raw !== 'string' || !/^[1-9]\d{0,8}$/.test(raw)) {
          throw new Error('--stale-days must be a positive whole number.');
        }
        staleDays = Number(raw);
      }
      const report = runAudit({ homeDir, cwd: process.cwd(), staleDays });
      console.log(flags.json ? JSON.stringify(report, null, 2) : formatAuditReport(report));
      return flags.strict && report.findings.length > 0 ? 1 : 0;
    } catch (err: unknown) {
      printErrorWithHelp(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  if (cmd === 'doctor') {
    const report = runDoctor({
      strict: Boolean(flags.strict),
      homeDir,
      cwd: process.cwd(),
    });
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatDoctorReport(report));
    }
    return report.exitCode;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  return 1;
}

function printHelp(): void {
  console.log(`@fabersep/memory (faber-memory)

Commands:
  setup [path] [--remote <git-url>]      (with a remote that holds your memory: a second machine)
  setup --team <git-url|org/repo> [--path <dir>] [--submit-mode auto|pr]   (adds a space named team, on everywhere)
  setup --read-only <git-url> [path]     (a host that only reads, e.g. a server)
  space [list]                           (inside a project: spaces and where they are on)
  space add [<name>] [--path <dir>] [--remote <url>] [--submit-mode auto|pr] [--everywhere] [--read-only] [--yes]
  space set <name> everywhere on|off | space set <name> submit-mode auto|pr
  space enable|disable <name>            (run inside a project)
  space remove <name>
  move <space>:<id> --to <space> | move --cancel <space>:<id>
  remote add <git-url> [--allow-public] | remote remove
  push
  config export [file] | config import <file> [--yes]
  tree [status [<space>] | check [<file>] | build [<space>] | update [<space>]] [--yes] [--force] [--allow-large]
  config set-tree-auto <on|off> [<space>]
  config [set-path <personal|team> <new-path> | set-submit-mode <auto|pr> | set-push-mode <ask|auto|never> | set-direct-save <on|off> | unset <personal|team>]
  init [folder] [--remote <git-url>] [--preview | --undo] [--details] [--engine claude-code,antigravity,claude-desktop,cursor,codex] [--project-hint]
  compile [--check] [--repo <dir>]
  sync [--timeout <ms>]
  status
  stats [--days 1..90] [--json] [--cache] [--engine claude-code|antigravity|all] [--log-dir <path>] [--share]
  doctor [--json] [--strict]
  audit [--json] [--stale-days <n>] [--strict]   (read-only: contradictions, duplicates, broken references, stale and due entries)
  review [--approve-all] [--yes] [--web [--port <n>] [--no-open] [--idle-timeout <min>] [--read-only]]
  web [--port <n>] [--no-open] [--idle-timeout <min>] [--read-only]
  approve <proposal-id> [...] [--mode auto|pr] [--yes]
  reject <proposal-id> | reject --all [--yes]
  undo <entry-id> [--yes]                (undo a memory saved directly on your word)
  history [engine] [--show <n> | --diff <n> | --accept | --clear] [--json]
  restore <engine> [--version <n>] [--yes]
  reset [--include-personal-repo] [--yes]
  import --from <markdown-dir|claude-memory|agents-md|cursor-rules> <path> [--scope personal|team|project] [--split-headings] [--normalize-paths] [--approve]
  serve
  --version

Docs: https://github.com/fabersep/memory#readme
`);
}

main()
  .then((code) => {
    if (code !== 0) process.exit(code);
  })
  .catch((err: unknown) => {
    printErrorWithHelp(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });

/** 13 FR-04: "19 entries shown whole" for the compile summary. */
function formatWholeCount(count: number): string {
  return `${count} entr${count === 1 ? 'y' : 'ies'} shown whole`;
}
