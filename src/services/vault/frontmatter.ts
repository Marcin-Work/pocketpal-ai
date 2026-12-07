export interface ParsedNote {
  title: string;
  tags: string[];
  frontmatterText: string;
  body: string;
}

const unquote = (value: string): string =>
  value
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();

const scalar = (frontmatter: string, key: string): string => {
  const match = frontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, 'im'));
  return match ? unquote(match[1]) : '';
};

const tagsFromFrontmatter = (frontmatter: string): string[] => {
  const tags: string[] = [];
  const inline = frontmatter.match(/^tags:\s*\[([^\]]*)\]/im);
  if (inline) {
    for (const part of inline[1].split(',')) {
      const tag = unquote(part);
      if (tag) {
        tags.push(tag);
      }
    }
  }
  const block = frontmatter.match(/^tags:\s*\n((?:\s*-\s*.+(?:\n|$))*)/im);
  if (block) {
    for (const line of block[1].split('\n')) {
      const item = line.match(/^\s*-\s*(.+)$/);
      if (item) {
        const tag = unquote(item[1]);
        if (tag) {
          tags.push(tag);
        }
      }
    }
  }
  const single = frontmatter.match(/^tag:\s*(.+)$/im);
  if (single) {
    const tag = unquote(single[1]);
    if (tag) {
      tags.push(tag);
    }
  }
  return tags;
};

/** Obsidian inline tags: `#tag` not preceded by a non-space (so headings and URLs are skipped). */
const inlineTags = (body: string): string[] => {
  const tags: string[] = [];
  const pattern = /(^|\s)#([^\s#][^\s]*)/g;
  let match = pattern.exec(body);
  while (match) {
    const tag = match[2].replace(/[.,;:!?)]+$/, '');
    if (tag) {
      tags.push(tag);
    }
    match = pattern.exec(body);
  }
  return tags;
};

const filenameTitle = (relativePath: string): string => {
  const base = relativePath.split('/').pop() ?? relativePath;
  return base.replace(/\.md$/i, '');
};

export function parseNote(relativePath: string, text: string): ParsedNote {
  let frontmatterText = '';
  let body = text;
  const fence = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fence) {
    frontmatterText = fence[1];
    body = text.slice(fence[0].length);
  }
  const heading = body.match(/^\s*#\s+(.+)$/m);
  const title = (
    scalar(frontmatterText, 'title') ||
    scalar(frontmatterText, 'name') ||
    heading?.[1] ||
    filenameTitle(relativePath)
  ).trim();
  const tags = [...tagsFromFrontmatter(frontmatterText), ...inlineTags(body)];
  return {title, tags, frontmatterText, body};
}
