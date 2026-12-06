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
export function confineRelativePath(input: string): ConfineResult {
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
      return {ok: false, reason: 'ignored'};
    }
    kept.push(segment);
  }
  return {ok: true, relativePath: kept.join('/')};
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
): string | null {
  const confined = confineRelativePath(relativeInput);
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
