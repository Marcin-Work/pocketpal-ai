export type ConfineFailure = 'escape' | 'ignored' | 'invalid';

export type ConfineResult =
  | {ok: true; relativePath: string}
  | {ok: false; reason: ConfineFailure};

const ENCODED_DOT_OR_SLASH = /%(?:2e|2f|5c|00)/i;

/**
 * Turn a model-supplied path into a relative vault path.
 * Any `..`, absolute path, encoded slash, backslash, or dot segment is rejected.
 * `..` is rejected even when normalizing it would stay inside the vault.
 */
export interface ConfineOptions {
  /** Allow a destination under `.trash/` (delete only). */
  trash?: boolean;
  /** Allow `.obsidian/daily-notes.json` and `.obsidian/templates.json` only. */
  config?: boolean;
}

const CONFIG_FILES = new Set([
  '.obsidian/daily-notes.json',
  '.obsidian/templates.json',
]);

export function confineRelativePath(
  input: string,
  options?: ConfineOptions,
): ConfineResult {
  if (typeof input !== 'string') {
    return {ok: false, reason: 'invalid'};
  }
  if (input.includes('\0')) {
    return {ok: false, reason: 'invalid'};
  }
  if (ENCODED_DOT_OR_SLASH.test(input)) {
    return {ok: false, reason: 'escape'};
  }
  try {
    const decoded = decodeURIComponent(input);
    if (
      decoded !== input &&
      (decoded.includes('..') ||
        decoded.includes('/') ||
        decoded.includes('\\') ||
        decoded.includes('\0'))
    ) {
      return {ok: false, reason: 'escape'};
    }
  } catch {
    return {ok: false, reason: 'invalid'};
  }
  if (input.includes('\\')) {
    return {ok: false, reason: 'escape'};
  }
  if (input.startsWith('/') || /^[A-Za-z]:/.test(input)) {
    return {ok: false, reason: 'escape'};
  }

  const kept: string[] = [];
  for (const segment of input.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      return {ok: false, reason: 'escape'};
    }
    if (segment.startsWith('.')) {
      const trashOk = options?.trash === true && segment === '.trash';
      const configOk = options?.config === true && segment === '.obsidian';
      if (!trashOk && !configOk) {
        return {ok: false, reason: 'ignored'};
      }
    }
    kept.push(segment);
  }
  const relativePath = kept.join('/');
  if (relativePath === '.obsidian' || relativePath.startsWith('.obsidian/')) {
    if (!CONFIG_FILES.has(relativePath)) {
      return {ok: false, reason: 'ignored'};
    }
  }
  if (relativePath === '.trash' || relativePath.startsWith('.trash/')) {
    if (options?.trash !== true) {
      return {ok: false, reason: 'ignored'};
    }
    if (relativePath === '.trash' || relativePath.includes('/.')) {
      return {ok: false, reason: 'ignored'};
    }
  }
  return {ok: true, relativePath};
}

export function isListedName(name: string): boolean {
  return (
    name.length > 0 && name !== '.' && name !== '..' && !name.startsWith('.')
  );
}

export function isMarkdownFile(name: string): boolean {
  return isListedName(name) && name.toLowerCase().endsWith('.md');
}

/**
 * Join a confined relative path onto an absolute vault root.
 * Returns null when the relative path is not allowed or the result could
 * leave the root (including the `/vault` vs `/vault-evil` prefix trick).
 */
export function joinVaultPath(
  root: string,
  relativeInput: string,
  options?: ConfineOptions,
): string | null {
  const confined = confineRelativePath(relativeInput, options);
  if (!confined.ok) {
    return null;
  }
  const rootNorm = root.replace(/\/+$/, '');
  if (!rootNorm.startsWith('/')) {
    return null;
  }
  const abs = confined.relativePath
    ? `${rootNorm}/${confined.relativePath}`
    : rootNorm;
  const prefix = `${rootNorm}/`;
  if (abs !== rootNorm && !abs.startsWith(prefix)) {
    return null;
  }
  return abs;
}
