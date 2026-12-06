import * as fs from 'node:fs';
import * as path from 'node:path';
import { getHomeDir, loadConfig, saveConfig } from './config.js';
import {
  findSpaceByName,
  getGlobalSpacesInSectionOrder,
  getSpaces,
  isDefaultSpace,
} from './spaces.js';
import { loadSpaceFromHead } from './store.js';
import {
  findStaleCategories,
  getCheapestModel,
  normalizeMemberships,
  planBuildCost,
  planUpdateCost,
} from './summary-tree/index.js';
import {
  computeIndexFlatOverflowForSpace,
  confirmUnrestrictedClient,
  entriesToTreeItems,
  estimateTreeTokens,
  findTreeProposalForSpace,
  formatNoClientGuidance,
  formatTreeStatusReport,
  getConfiguredTreeClient,
  getTreeLimitsFromConfig,
  isTreeAutoEnabled,
  loadSpaceTreeFromHead,
  makeMemoryItemLineRenderer,
  parseAndValidateTreeRaw,
  resolveTreeClient,
  runTreeBuild,
  runTreeUpdate,
} from './tree.js';
import { c } from './ui.js';
import { DEFAULT_SPACE_NAME, SpaceConfig, UserConfig } from './types.js';

export type AskFn = (question: string) => Promise<string>;

export async function runTreeCommand(
  positional: string[],
  flags: Record<string, string | boolean>,
  homeDir: string,
  ask: AskFn,
  interactive: boolean,
): Promise<number> {
  const sub = positional[0];
  const config = loadConfig(homeDir);

  if (!sub || sub === 'status') {
    const spaceArg = sub === 'status' ? positional[1] : undefined;
    const allSpaces = getSpaces(config);
    let targetSpaces: SpaceConfig[];
    if (spaceArg) {
      const sp = findSpaceByName(config, spaceArg);
      if (!sp) {
        console.error(c.red(`Error: Space "${spaceArg}" is not configured.`));
        return 1;
      }
      targetSpaces = [sp];
    } else {
      targetSpaces = allSpaces;
    }
    console.log(formatTreeStatusReport(config, targetSpaces, { homeDir }));
    return 0;
  }

  if (sub === 'check') {
    const target = positional[1];
    if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
      const raw = fs.readFileSync(target, 'utf8');
      const sp = findSpaceByName(config, DEFAULT_SPACE_NAME);
      const entries = sp ? loadSpaceFromHead(sp).entries : [];
      const res = parseAndValidateTreeRaw(raw, sp?.name || DEFAULT_SPACE_NAME, entries, config);
      for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
      if (!res.valid) {
        for (const e of res.errors) console.error(c.red(`Error: ${e}`));
        return 1;
      }
      console.log(c.green(`OK: ${path.resolve(target)} is a valid category tree.`));
      return 0;
    }

    const spaceName = target || DEFAULT_SPACE_NAME;
    const space = findSpaceByName(config, spaceName);
    if (!space) {
      console.error(c.red(`Error: Space "${spaceName}" is not configured (and file not found).`));
      return 1;
    }
    const loaded = loadSpaceFromHead(space);
    const res = loadSpaceTreeFromHead(space, loaded.entries, config);
    if (!res.exists) {
      console.log(`Space "${space.name}" has no committed memory-tree.json.`);
      return 0;
    }
    for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
    if (!res.valid) {
      for (const e of res.errors) console.error(c.red(`Error: ${e}`));
      return 1;
    }
    console.log(c.green(`OK: committed tree for space "${space.name}" is valid.`));
    return 0;
  }

  if (sub === 'build' || sub === 'update') {
    const spaceName = positional[1] || DEFAULT_SPACE_NAME;
    const space = findSpaceByName(config, spaceName);
    if (!space) {
      console.error(c.red(`Error: Space "${spaceName}" is not configured.`));
      return 1;
    }
    const yes = Boolean(flags.yes || flags.y);
    const force = Boolean(flags.force);
    const allowLarge = Boolean(flags['allow-large']);
    const timeoutMs = typeof flags.timeout === 'string' ? Number(flags.timeout) * 1000 : undefined;

    // Early check: does space need a tree on build?
    if (sub === 'build' && !force && !computeIndexFlatOverflowForSpace(config, space)) {
      console.log(
        `Space "${space.name}" fits the flat budget in every index it appears in; a tree is not needed (pass --force to build anyway).`,
      );
      return 0;
    }

    // Check client availability & unrestricted user-client confirmation (FR-07 / CTI-199 / CTI-209 / CTI-210)
    const resolved = resolveTreeClient(config);
    if (resolved.disabled) {
      console.error(
        c.red(
          'Error: Tree model client is set to "none" (manual editing only). Run "faber-memory config set-tree-model <client> [model]" to enable a model.',
        ),
      );
      return 1;
    }
    if (!resolved.activeDef || !resolved.installed) {
      console.error(c.red(formatNoClientGuidance(resolved.allDefs)));
      return 1;
    }
    if (resolved.needsConfirmation) {
      // CTI-209: --yes does NOT confirm an unrestricted user client
      if (!interactive) {
        console.error(
          c.red(
            `Error: User client "${resolved.activeDef.name}" does not specify disableToolsArgs and may read local files. Run this command on an interactive terminal to confirm.`,
          ),
        );
        return 1;
      }
      console.warn(
        c.yellow(
          `Warning: User client "${resolved.activeDef.name}" (${resolved.activeDef.command}) does not specify how file/tool access is turned off and may read local files.`,
        ),
      );
      const ans = (await ask('Allow this client definition? [y/N]: ')).trim().toLowerCase();
      if (ans !== 'y' && ans !== 'yes') {
        console.log('Cancelled. No model was called.');
        return 1;
      }
      confirmUnrestrictedClient(config, resolved.activeDef, homeDir);
    }

    // Compute cost plan upfront (CTI-087, CTI-122)
    const loaded = loadSpaceFromHead(space);
    const items = entriesToTreeItems(loaded.entries);
    const renderItemLine = makeMemoryItemLineRenderer(loaded.entries);
    const limits = getTreeLimitsFromConfig(config);

    let costPlan;
    if (sub === 'build') {
      costPlan = planBuildCost(items, {
        limits,
        renderItemLine,
        estimateTokens: estimateTreeTokens,
      });
    } else {
      const loadedTree = loadSpaceTreeFromHead(space, loaded.entries, config);
      if (!loadedTree.valid || !loadedTree.tree) {
        console.error(
          c.red(
            `Error: Space "${space.name}" does not have a valid committed tree. Run "faber-memory tree build ${space.name}" first.`,
          ),
        );
        return 1;
      }
      const { itemLeaves } = normalizeMemberships(loadedTree.tree, limits.maxMembership);
      const unplacedIds = items
        .filter((it) => (itemLeaves.get(it.id)?.length || 0) === 0)
        .map((it) => it.id);
      const staleSlugs = findStaleCategories(loadedTree.tree, items, renderItemLine);
      costPlan = planUpdateCost(loadedTree.tree, items, unplacedIds, staleSlugs, {
        limits,
        renderItemLine,
        estimateTokens: estimateTreeTokens,
      });
    }

    if (costPlan.exceedsCap && !allowLarge) {
      console.error(
        c.yellow(
          `Warning: Input size (~${costPlan.inputTokens} estimated tokens) exceeds treeInputCap (${costPlan.cap}). Results may be weak; consider choosing a larger model and re-run with --allow-large.`,
        ),
      );
      return 1;
    }

    // Pending proposal replacement confirmation (CTI-145)
    const existingProp = findTreeProposalForSpace(space.uuid, homeDir);
    if (existingProp && !yes) {
      const rep = (
        await ask(
          `A pending tree proposal (${existingProp.id}) already exists for "${space.name}". Replace it? [y/N]: `,
        )
      )
        .trim()
        .toLowerCase();
      if (rep !== 'y' && rep !== 'yes') {
        console.log('Cancelled. Existing tree proposal was kept.');
        return 0;
      }
    }

    const clientLabel = `${resolved.activeDef.label || resolved.activeDef.name}${resolved.activeModel ? ` (${resolved.activeModel})` : ''}`;
    console.log(
      `Tree ${sub} for space "${space.name}": ~${costPlan.inputTokens} estimated tokens, ~${costPlan.plannedCalls} planned model call(s)${costPlan.baselineNote ? ` (${costPlan.baselineNote})` : ''}, client: ${clientLabel}.`,
    );

    if (!yes) {
      const ans = (await ask('Proceed? [y/N]: ')).trim().toLowerCase();
      if (ans !== 'y' && ans !== 'yes') {
        console.log('Cancelled. No model was called.');
        return 0;
      }
    }

    const ac = new AbortController();
    const onSigInt = () => ac.abort();
    process.once('SIGINT', onSigInt);

    try {
      const res =
        sub === 'build'
          ? await runTreeBuild(config, space.name, {
              homeDir,
              force,
              allowLarge,
              timeoutMs,
              signal: ac.signal,
            })
          : await runTreeUpdate(config, space.name, {
              homeDir,
              allowLarge,
              timeoutMs,
              signal: ac.signal,
            });
      for (const w of res.warnings) console.warn(c.yellow(`Warning: ${w}`));
      if (!res.ok) {
        for (const e of res.errors) console.error(c.red(`Error: ${e}`));
        return 1;
      }
      if (res.summary) console.log(c.green(res.summary));
      return 0;
    } finally {
      process.removeListener('SIGINT', onSigInt);
    }
  }

  console.error(
    'Usage: faber-memory tree <status|check|build|update> [<space>|<file>] [--yes] [--force] [--allow-large]',
  );
  return 1;
}

export function runTreeConfigCommand(
  sub: string,
  positional: string[],
  config: UserConfig,
  homeDir: string,
): number | null {
  if (sub === 'set-tree-model') {
    const clientName = positional[1];
    const modelName = positional[2];
    if (!clientName) {
      console.error('Usage: faber-memory config set-tree-model <client|none> [model]');
      return 1;
    }
    if (clientName === 'none') {
      config.treeClient = 'none';
      delete config.treeModel;
      config.tree = { client: 'none' };
      saveConfig(config, homeDir);
      console.log(c.green('Tree model client set to none (manual editing only).'));
      return 0;
    }
    const resolved = resolveTreeClient(config);
    const match = resolved.detected.find((d) => d.definition.name === clientName);
    if (!match) {
      console.error(
        c.red(
          `Error: Unknown client "${clientName}". Defined clients: ${resolved.allDefs.map((d) => d.name).join(', ')}.`,
        ),
      );
      return 1;
    }
    if (!match.installed) {
      console.error(
        c.red(
          `Error: Client "${clientName}" (${match.definition.command}) was not found on PATH. Setting unchanged.`,
        ),
      );
      return 1;
    }
    const chosenModel = modelName || getCheapestModel(match.definition);
    config.treeClient = clientName;
    if (chosenModel) config.treeModel = chosenModel;
    else delete config.treeModel;
    config.tree = {
      client: clientName,
      ...(chosenModel ? { model: chosenModel } : {}),
    };
    saveConfig(config, homeDir);
    console.log(
      c.green(
        `Updated tree model client to ${match.definition.label || clientName}${chosenModel ? ` (model: ${chosenModel})` : ''}.`,
      ),
    );
    return 0;
  }

  if (sub === 'set-tree-auto') {
    const value = positional[1];
    const spaceName = positional[2] || DEFAULT_SPACE_NAME;
    if (value !== 'on' && value !== 'off') {
      console.error('Usage: faber-memory config set-tree-auto <on|off> [<space>]');
      return 1;
    }
    const space = findSpaceByName(config, spaceName);
    if (!space) {
      console.error(c.red(`Error: Space "${spaceName}" is not configured.`));
      return 1;
    }
    if (!isDefaultSpace(space) && space.submitMode === 'pr' && value === 'on') {
      console.error(
        c.red(`Error: Space "${space.name}" uses pull request mode (pr); auto-update is always off.`),
      );
      return 1;
    }
    const enabled = value === 'on';
    space.treeAutoUpdate = enabled;
    config.treeAuto = { ...(config.treeAuto || {}), [space.name]: enabled };
    saveConfig(config, homeDir);
    console.log(c.green(`Updated tree auto-update for space "${space.name}" to ${value}.`));
    return 0;
  }

  return null;
}

/**
 * 10 FR-17 (CTI-184..CTI-191): Tree client/model and auto-update questions in `init`.
 */
export async function runInitTreeQuestions(
  config: UserConfig,
  homeDir: string,
  options: {
    interactive: boolean;
    preview: boolean;
    yes: boolean;
    ask?: AskFn;
    envPath?: string;
  },
): Promise<void> {
  const resolved = resolveTreeClient(config, options.envPath);
  const configured = getConfiguredTreeClient(config);
  const installedClients = resolved.detected.filter((d) => d.installed);
  const globalSpaces = getGlobalSpacesInSectionOrder(config);
  const eligibleSpaces = globalSpaces.filter(
    (s) => isDefaultSpace(s) || (s.everywhere && s.submitMode !== 'pr'),
  );

  // Build numbered options for Question 1
  type ClientOption = {
    kind: 'model' | 'custom' | 'none';
    client?: string;
    model?: string;
    label: string;
  };
  const clientOptions: ClientOption[] = [];
  for (const det of installedClients) {
    const def = det.definition;
    const models = def.models && def.models.length > 0 ? def.models : [{ id: '', cheapest: true }];
    const sortedModels = [...models].sort((a, b) => (a.cheapest ? -1 : b.cheapest ? 1 : 0));
    for (const m of sortedModels) {
      const isDefaultTag = clientOptions.length === 0 ? ' (default)' : '';
      clientOptions.push({
        kind: 'model',
        client: def.name,
        model: m.id || undefined,
        label: `${def.label || def.name}${m.id ? ` — ${m.id}` : ''}${isDefaultTag}`,
      });
    }
  }
  if (installedClients.length > 0) {
    clientOptions.push({ kind: 'custom', label: 'Another model name' });
    clientOptions.push({ kind: 'none', label: 'None for now (manual editing only)' });
  }

  // Determine default option index (rerun keeps current value — CTI-187)
  let defaultOptionIdx = 0;
  if (configured.disabled) {
    const noneIdx = clientOptions.findIndex((o) => o.kind === 'none');
    if (noneIdx >= 0) defaultOptionIdx = noneIdx;
  } else if (configured.client) {
    const matchIdx = clientOptions.findIndex(
      (o) => o.client === configured.client && (!configured.model || o.model === configured.model),
    );
    if (matchIdx >= 0) defaultOptionIdx = matchIdx;
  }

  // --preview: list both questions and defaults without writing anything (CTI-190)
  if (options.preview) {
    console.log('\nTree setup preview (nothing written):');
    if (installedClients.length === 0) {
      console.log(`  1. Tree client: none detected (${formatNoClientGuidance(resolved.allDefs).split('\n')[1]})`);
    } else {
      console.log('  1. Tree client and model:');
      clientOptions.forEach((o, i) => {
        const mark = i === defaultOptionIdx ? ' [current/default]' : '';
        console.log(`     ${i + 1}) ${o.label}${mark}`);
      });
    }
    console.log('  2. Automatic tree update on approve:');
    for (const sp of eligibleSpaces) {
      const cur = isTreeAutoEnabled(config, sp) ? 'yes' : 'no';
      console.log(`     - ${sp.name}: ${cur}`);
    }
    return;
  }

  // Non-interactive or --yes: keep existing values, fill missing with defaults, print choices (CTI-188)
  if (!options.interactive || options.yes || !options.ask) {
    let changed = false;
    if (!configured.disabled && !configured.client && installedClients.length > 0) {
      const first = installedClients[0].definition;
      const cheapest = getCheapestModel(first);
      config.treeClient = first.name;
      if (cheapest) config.treeModel = cheapest;
      config.tree = { client: first.name, ...(cheapest ? { model: cheapest } : {}) };
      changed = true;
    }
    for (const sp of eligibleSpaces) {
      if (sp.treeAutoUpdate === undefined) {
        sp.treeAutoUpdate = true;
        config.treeAuto = { ...(config.treeAuto || {}), [sp.name]: true };
        changed = true;
      }
    }
    if (changed) saveConfig(config, homeDir);

    const activeClient = getConfiguredTreeClient(config);
    if (activeClient.disabled) {
      console.log(
        c.dim('Tree model: none (manual editing only). Change with: faber-memory config set-tree-model <client> [model]'),
      );
    } else if (activeClient.client) {
      console.log(
        c.dim(
          `Tree model: ${activeClient.client}${activeClient.model ? ` (${activeClient.model})` : ''}. Change with: faber-memory config set-tree-model <client> [model]`,
        ),
      );
    } else {
      console.log(c.dim('Tree model: none detected. Change with: faber-memory config set-tree-model <client> [model]'));
    }
    if (eligibleSpaces.length > 0) {
      const autoSummary = eligibleSpaces
        .map((s) => `${s.name}=${isTreeAutoEnabled(config, s) ? 'on' : 'off'}`)
        .join(', ');
      console.log(
        c.dim(
          `Tree auto-update: ${autoSummary}. Change with: faber-memory config set-tree-auto <on|off> [<space>]`,
        ),
      );
    }
    return;
  }

  // Interactive terminal (CTI-184..CTI-187, CTI-189, CTI-191)
  if (installedClients.length === 0) {
    console.log('\n' + formatNoClientGuidance(resolved.allDefs));
  } else {
    console.log('\nTree client and model:');
    clientOptions.forEach((o, i) => {
      const mark = i === defaultOptionIdx ? ' *' : '';
      console.log(`  ${i + 1}) ${o.label}${mark}`);
    });
    const currentHint = configured.disabled
      ? 'none for now'
      : configured.client
        ? `${configured.client}${configured.model ? ` / ${configured.model}` : ''}`
        : clientOptions[defaultOptionIdx]?.label || '1';
    const ans = (
      await options.ask(`Choose tree client [Enter to keep ${currentHint}]: `)
    ).trim();

    if (ans) {
      const num = Number(ans);
      const picked = Number.isInteger(num) && num >= 1 && num <= clientOptions.length
        ? clientOptions[num - 1]
        : undefined;
      if (picked?.kind === 'none') {
        config.treeClient = 'none';
        delete config.treeModel;
        config.tree = { client: 'none' };
      } else if (picked?.kind === 'custom') {
        const defClient = installedClients[0].definition.name;
        const cAns = (await options.ask(`Client name [${defClient}]: `)).trim() || defClient;
        const mAns = (await options.ask('Model name: ')).trim();
        config.treeClient = cAns;
        if (mAns) config.treeModel = mAns;
        else delete config.treeModel;
        config.tree = { client: cAns, ...(mAns ? { model: mAns } : {}) };
      } else if (picked?.kind === 'model' && picked.client) {
        config.treeClient = picked.client;
        if (picked.model) config.treeModel = picked.model;
        else delete config.treeModel;
        config.tree = { client: picked.client, ...(picked.model ? { model: picked.model } : {}) };
      }
    } else if (!configured.disabled && !configured.client && clientOptions[0]?.client) {
      const first = clientOptions[0];
      config.treeClient = first.client;
      if (first.model) config.treeModel = first.model;
      config.tree = { client: first.client, ...(first.model ? { model: first.model } : {}) };
    }
  }

  // Question 2: auto-update per eligible space (CTI-185, CTI-186, CTI-187)
  if (eligibleSpaces.length > 0) {
    console.log('\nAutomatic tree update on approve:');
    for (const sp of eligibleSpaces) {
      const currentAuto = isTreeAutoEnabled(config, sp);
      const defaultChoice = currentAuto ? '1' : '2';
      console.log(`  Space "${sp.name}": 1) Yes (default: ${currentAuto ? 'yes' : 'no'})  2) No`);
      const ans = (
        await options.ask(`Auto-update for "${sp.name}" [${currentAuto ? 'Y/n' : 'y/N'}]: `)
      )
        .trim()
        .toLowerCase();
      let enabled = currentAuto;
      if (ans === '1' || ans === 'y' || ans === 'yes') enabled = true;
      else if (ans === '2' || ans === 'n' || ans === 'no') enabled = false;
      else if (!ans) enabled = defaultChoice === '1';
      sp.treeAutoUpdate = enabled;
      config.treeAuto = { ...(config.treeAuto || {}), [sp.name]: enabled };
    }
  }

  saveConfig(config, homeDir);
}
