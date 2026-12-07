const noteStem = (relativePath: string): string =>
  relativePath.replace(/\.md$/i, '');

const basenameStem = (relativePath: string): string => {
  const stem = noteStem(relativePath);
  const slash = stem.lastIndexOf('/');
  return slash === -1 ? stem : stem.slice(slash + 1);
};

export interface LinkRename {
  from: string;
  to: string;
  /** When true, `from`/`to` are note paths. When false, they are folder prefixes. */
  file: boolean;
}

const targets = (from: string, file: boolean): {full: string; base: string} => {
  if (!file) {
    const folder = from.replace(/\/$/, '');
    return {full: folder, base: basenameStem(folder)};
  }
  return {full: noteStem(from), base: basenameStem(from)};
};

const destinations = (
  to: string,
  file: boolean,
): {full: string; base: string} => targets(to, file);

/**
 * Rewrite wikilinks and markdown links that point at `from`.
 * Bare `[[Basename]]` links are rewritten only when `basenameUnique` is true.
 */
export function rewriteLinks(
  text: string,
  rename: LinkRename,
  basenameUnique: boolean,
): string {
  const from = targets(rename.from, rename.file);
  const to = destinations(rename.to, rename.file);
  const wikilink = /\[\[([^\]|#]+)(#[^\]|]+)?(\|[^\]]+)?\]\]/g;
  const next = text.replace(
    wikilink,
    (whole, raw: string, heading = '', alias = '') => {
      const target = raw.trim().replace(/\.md$/i, '');
      const replaced = mapTarget(target, from, to, rename.file, basenameUnique);
      if (replaced === null) {
        return whole;
      }
      return `[[${replaced}${heading}${alias}]]`;
    },
  );
  return next.replace(
    /\[([^\]]*)\]\(([^)\s]+)\)/g,
    (whole, label: string, url: string) => {
      const [pathPart, hash] = splitHash(url);
      const decoded = safeDecode(pathPart).replace(/^\.\//, '');
      const stem = decoded.replace(/\.md$/i, '');
      const replaced = mapTarget(stem, from, to, rename.file, basenameUnique);
      if (replaced === null) {
        return whole;
      }
      const suffix = decoded.toLowerCase().endsWith('.md') ? '.md' : '';
      return `[${label}](${replaced}${suffix}${hash})`;
    },
  );
}

const splitHash = (url: string): [string, string] => {
  const index = url.indexOf('#');
  if (index === -1) {
    return [url, ''];
  }
  return [url.slice(0, index), url.slice(index)];
};

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const mapTarget = (
  target: string,
  from: {full: string; base: string},
  to: {full: string; base: string},
  file: boolean,
  basenameUnique: boolean,
): string | null => {
  if (file) {
    if (target === from.full) {
      return to.full;
    }
    if (basenameUnique && target === from.base && from.base !== to.base) {
      return to.full;
    }
    return null;
  }
  if (target === from.full || target.startsWith(`${from.full}/`)) {
    return `${to.full}${target.slice(from.full.length)}`;
  }
  return null;
};

export function mentionsNote(text: string, target: string): boolean {
  const stem = noteStem(target);
  const base = basenameStem(target);
  return (
    text.includes(`[[${stem}`) ||
    text.includes(`[[${base}`) ||
    text.includes(`(${stem}.md`) ||
    text.includes(`(${base}.md`)
  );
}
