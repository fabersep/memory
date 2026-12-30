import { execFile } from 'node:child_process';
import {
  ClientDefinition,
  createCliModelClient,
  getBalancedModel,
  getCheapestModel,
  KnownModel,
  ModelClient,
} from './summary-tree/index.js';
import {
  formatNoClientGuidance,
  getConfiguredTreeClient,
  makeMemoryHygieneChecker,
  ResolvedTreeClient,
  resolveTreeClient,
} from './tree.js';
import { UserConfig } from './types.js';

/** Feature 18 FR-05: which client, model and effort each job uses. */

export const EFFORT_LEVELS: readonly string[] = ['low', 'medium', 'high'];
export const DEFAULT_ANALYSIS_EFFORT = 'medium';
export const DEFAULT_ANALYSIS_LANGUAGE = 'English';
export const MODEL_TEST_TIMEOUT_MS = 60_000;
export const MODEL_LIST_TIMEOUT_MS = 15_000;
const MODEL_LIST_LIMIT = 200;

/** A model name is passed as a command argument, so it must not look like an option. */
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,99}$/;
const LANGUAGE_NAME = /^[\p{L}][\p{L} ()-]{0,39}$/u;

export interface JobModelInput {
  client?: string;
  model?: string;
  effort?: string;
}

export interface ResolvedJobModel {
  resolved: ResolvedTreeClient;
  def?: ClientDefinition;
  model?: string;
  effort?: string;
  /** Why no call can be made; undefined when the client is ready. */
  problem?: string;
}

function resolveJob(
  config: UserConfig,
  input: JobModelInput,
  fallbackModel: (def: ClientDefinition) => string | undefined,
  envPath?: string,
): ResolvedJobModel {
  const resolved = resolveTreeClient(
    { ...config, tree: undefined, treeClient: input.client, treeModel: input.model },
    envPath,
  );
  if (resolved.disabled) {
    return { resolved, problem: 'No model is chosen for this job. Choose one in Settings.' };
  }
  const def = resolved.activeDef;
  const model = def ? input.model || fallbackModel(def) : undefined;
  if (!def || !resolved.installed) {
    return {
      resolved,
      // Kept so the Settings page shows, and saves again, what was chosen.
      ...(def ? { def, model } : {}),
      problem: def
        ? `${def.label || def.name} is not installed on this machine. Choose another client in Settings.`
        : formatNoClientGuidance(resolved.allDefs),
    };
  }
  return {
    resolved,
    def,
    model,
    ...(def.effortArgs && input.effort ? { effort: input.effort } : {}),
    ...(resolved.needsConfirmation
      ? {
          problem: `The custom client "${def.name}" can use tools. Confirm it once with "faber-memory tree build" before using it here.`,
        }
      : {}),
  };
}

/** The analysis follows the tree's client unless it has its own. */
export function resolveAnalysisModel(config: UserConfig, envPath?: string): ResolvedJobModel {
  const own = config.analysis || {};
  const tree = getConfiguredTreeClient(config);
  const client = own.client || (tree.disabled ? 'none' : tree.client);
  return resolveJob(
    config,
    { client, model: own.model, effort: own.effort || DEFAULT_ANALYSIS_EFFORT },
    getBalancedModel,
    envPath,
  );
}

export function getAnalysisLanguage(config: UserConfig): string {
  return config.analysis?.language || DEFAULT_ANALYSIS_LANGUAGE;
}

export function parseModelList(raw: string, format: 'tab-lines' | 'codex-json'): KnownModel[] {
  let found: { id: unknown; label: unknown }[];
  if (format === 'codex-json') {
    const parsed = JSON.parse(raw) as { models?: Record<string, unknown>[] };
    found = (parsed.models || [])
      .filter((m) => m.visibility !== 'hide')
      .map((m) => ({ id: m.slug, label: m.display_name }));
  } else {
    found = raw.split('\n').map((line) => {
      const [id, label] = line.split('\t');
      return { id: id.trim(), label: label?.trim() };
    });
  }
  return found
    .filter((m): m is { id: string; label: unknown } => typeof m.id === 'string' && MODEL_NAME.test(m.id))
    .slice(0, MODEL_LIST_LIMIT)
    .map((m) => ({ id: m.id, label: typeof m.label === 'string' && m.label ? m.label.slice(0, 100) : m.id }));
}

/** FR-05: the models the client itself lists, or the known ones when it cannot say. No model is called. */
export async function listClientModels(
  config: UserConfig,
  clientName: string,
  options: { envPath?: string; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ models: KnownModel[]; live: boolean }> {
  const found = resolveTreeClient(config, options.envPath).detected.find((d) => d.definition.name === clientName);
  const known = found?.definition.models || [];
  const list = found?.definition.listModels;
  if (!found?.installed || !found.resolvedPath || !list) return { models: known, live: false };
  try {
    const command = found.resolvedPath;
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        command,
        list.args,
        { timeout: options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS, killSignal: 'SIGKILL', signal: options.signal, maxBuffer: 16 * 1024 * 1024 },
        (err, out) => (err ? reject(err) : resolve(out)),
      );
      child.stdin?.end();
    });
    const models = parseModelList(stdout, list.format);
    return models.length > 0 ? { models, live: true } : { models: known, live: false };
  } catch {
    return { models: known, live: false }; // the page says the list is not the client's own
  }
}

export interface ModelSettingsView {
  clients: {
    name: string;
    label: string;
    installed: boolean;
    supportsEffort: boolean;
    /** Whether the client can list its models itself. */
    listsModels: boolean;
    models: { id: string; label: string }[];
    /** Model filled in when the user switches to this client. */
    defaults: { tree: string; analysis: string };
  }[];
  efforts: readonly string[];
  /** The client used while none is chosen: the first installed one, or '' when there is none. */
  autoClient: string;
  /** An empty client means no choice: automatic for the tree, the tree's client for the analysis. */
  tree: { client: string; model: string; effort: string };
  analysis: { client: string; model: string; effort: string; language: string };
}

export function getModelSettings(config: UserConfig, envPath?: string): ModelSettingsView {
  const tree = resolveTreeClient(config, envPath);
  const configured = getConfiguredTreeClient(config);
  const treeChosen = configured.disabled || Boolean(configured.client);
  const own = config.analysis || {};
  const analysis = own.client ? resolveAnalysisModel(config, envPath) : undefined;
  const nameOf = (r: ResolvedTreeClient) => (r.disabled ? 'none' : r.activeDef?.name || 'none');
  return {
    clients: tree.detected.map((d) => ({
      name: d.definition.name,
      label: d.definition.label || d.definition.name,
      installed: d.installed,
      supportsEffort: Boolean(d.definition.effortArgs),
      listsModels: d.installed && Boolean(d.definition.listModels),
      models: (d.definition.models || []).map((m) => ({ id: m.id, label: m.label || m.id })),
      defaults: {
        tree: getCheapestModel(d.definition) || '',
        analysis: getBalancedModel(d.definition) || '',
      },
    })),
    efforts: EFFORT_LEVELS,
    autoClient: tree.detected.find((d) => d.installed)?.definition.name || '',
    tree: {
      client: treeChosen ? nameOf(tree) : '',
      model: (treeChosen ? tree.activeModel : configured.model) || '',
      effort: config.treeEffort || '',
    },
    analysis: {
      client: analysis ? nameOf(analysis.resolved) : '',
      model: (analysis ? analysis.model : own.model) || '',
      effort: own.effort || DEFAULT_ANALYSIS_EFFORT,
      language: getAnalysisLanguage(config),
    },
  };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function checkJob(config: UserConfig, label: string, input: JobModelInput): string[] {
  const errors: string[] = [];
  const { allDefs } = resolveTreeClient(config);
  if (input.client === undefined) errors.push(`${label}: the client is missing.`);
  else if (input.client && input.client !== 'none' && !allDefs.some((d) => d.name === input.client)) {
    errors.push(`${label}: unknown client "${input.client}".`);
  }
  if (input.model && !MODEL_NAME.test(input.model)) errors.push(`${label}: the model name is not valid.`);
  if (input.effort && !EFFORT_LEVELS.includes(input.effort)) {
    errors.push(`${label}: effort must be one of ${EFFORT_LEVELS.join(', ')}.`);
  }
  return errors;
}

export function parseJobModelInput(raw: unknown): JobModelInput {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { client: typeof obj.client === 'string' ? obj.client.trim() : undefined, model: text(obj.model), effort: text(obj.effort) };
}

/** Applies the values of the Settings page to `config`. Returns errors and changes nothing when there are any. */
export function applyModelSettings(config: UserConfig, raw: unknown): string[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const tree = parseJobModelInput(obj.tree);
  const analysis = parseJobModelInput(obj.analysis);
  const language = text((obj.analysis as Record<string, unknown> | undefined)?.language);
  const errors = [
    ...checkJob(config, 'Category tree', tree),
    ...checkJob(config, 'Pending analysis', analysis),
    ...(language && !LANGUAGE_NAME.test(language) ? ['The language name is not valid.'] : []),
  ];
  if (errors.length > 0) return errors;

  const client = tree.client;
  const treeModel = client === 'none' ? '' : tree.model;
  if (client) config.treeClient = client;
  else delete config.treeClient;
  if (treeModel) config.treeModel = treeModel;
  else delete config.treeModel;
  if (client || treeModel) config.tree = { ...(client ? { client } : {}), ...(treeModel ? { model: treeModel } : {}) };
  else delete config.tree;
  if (tree.effort) config.treeEffort = tree.effort;
  else delete config.treeEffort;

  config.analysis = {
    ...(analysis.client ? { client: analysis.client } : {}),
    ...(analysis.model && analysis.client !== 'none' ? { model: analysis.model } : {}),
    ...(analysis.effort ? { effort: analysis.effort } : {}),
    ...(language ? { language } : {}),
  };
  return [];
}

/** One short call with values that are not saved yet. */
export async function testModel(
  config: UserConfig,
  input: JobModelInput,
  options: { envPath?: string; signal?: AbortSignal } = {},
): Promise<{ ok: boolean; message: string }> {
  const errors = checkJob(config, 'Test', input);
  if (errors.length > 0) return { ok: false, message: errors.join(' ') };
  const job = resolveJob(config, input, getBalancedModel, options.envPath);
  if (job.problem || !job.def) return { ok: false, message: job.problem || 'No client is available.' };
  const client: ModelClient = createCliModelClient(job.def, {
    model: job.model,
    effort: job.effort,
    timeoutMs: MODEL_TEST_TIMEOUT_MS,
    checkHygiene: makeMemoryHygieneChecker(),
  });
  const started = Date.now();
  try {
    const answer = await client.call('Reply with the single word OK.', { signal: options.signal });
    if (!answer.trim()) return { ok: false, message: 'The client gave an empty answer.' };
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    return { ok: true, message: `${job.def.label || job.def.name} answered in ${seconds} s.` };
  } catch (err: unknown) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
