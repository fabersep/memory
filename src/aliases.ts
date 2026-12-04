/** 09 FR-01: alternative phrasings (aliases) on entries and proposals. */
export const MAX_ALIASES = 5;
export const MAX_ALIAS_CHARS = 60;

/**
 * Validates an aliases value. Returns the cleaned list, or an error naming the limit.
 * `undefined` stays `undefined` (no aliases given).
 */
export function validateAliases(value: unknown): { aliases?: string[]; error?: string } {
  if (value === undefined || value === null) return {};
  if (!Array.isArray(value)) return { error: 'aliases must be a list of short phrases.' };
  const aliases = value.map((a) => (typeof a === 'string' ? a.trim() : a));
  if (aliases.length > MAX_ALIASES) {
    return { error: `too many aliases (${aliases.length}); at most ${MAX_ALIASES} are allowed.` };
  }
  for (const a of aliases) {
    if (typeof a !== 'string' || !a) return { error: 'every alias must be a non-empty phrase.' };
    if (a.length > MAX_ALIAS_CHARS) {
      return { error: `alias "${a.slice(0, 20)}..." is ${a.length} characters; at most ${MAX_ALIAS_CHARS} are allowed.` };
    }
    if (/[\r\n"\\]/.test(a)) {
      return { error: `alias "${a.slice(0, 20)}" must be plain words (no quotes, backslashes or line breaks).` };
    }
  }
  return { aliases: aliases as string[] };
}
