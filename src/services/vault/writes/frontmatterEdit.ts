const unquote = (value: string): string =>
  value
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();

const splitFence = (
  text: string,
): {frontmatter: string; body: string; fence: string} | null => {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return null;
  }
  return {
    frontmatter: match[1],
    body: text.slice(match[0].length),
    fence: match[0],
  };
};

const withFrontmatter = (frontmatter: string, body: string): string => {
  const trimmed = frontmatter.replace(/\n+$/, '');
  return `---\n${trimmed}\n---\n${body.startsWith('\n') ? body.slice(1) : body}`;
};

const readTags = (
  frontmatter: string,
): {tags: string[]; style: 'array' | 'block' | 'none'} => {
  const inline = frontmatter.match(/^tags:\s*\[([^\]]*)\]/im);
  if (inline) {
    const tags = inline[1]
      .split(',')
      .map(unquote)
      .filter(tag => tag.length > 0);
    return {tags, style: 'array'};
  }
  const block = frontmatter.match(/^tags:\s*\n((?:\s*-\s*.+(?:\n|$))*)/im);
  if (block) {
    const tags: string[] = [];
    for (const line of block[1].split('\n')) {
      const item = line.match(/^\s*-\s*(.+)$/);
      if (item) {
        const tag = unquote(item[1]);
        if (tag) {
          tags.push(tag);
        }
      }
    }
    return {tags, style: 'block'};
  }
  return {tags: [], style: 'none'};
};

const writeTags = (
  frontmatter: string,
  tags: string[],
  style: 'array' | 'block' | 'none',
): string => {
  const rendered =
    style === 'block'
      ? `tags:\n${tags.map(tag => `  - ${tag}`).join('\n')}`
      : `tags: [${tags.join(', ')}]`;
  if (/^tags:\s*\[[^\]]*\]/im.test(frontmatter)) {
    return frontmatter.replace(/^tags:\s*\[[^\]]*\]/im, rendered);
  }
  if (/^tags:\s*\n(?:\s*-\s*.+(?:\n|$))*/im.test(frontmatter)) {
    return frontmatter.replace(
      /^tags:\s*\n(?:\s*-\s*.+(?:\n|$))*/im,
      `${rendered}\n`,
    );
  }
  const extra =
    frontmatter.length > 0 && !frontmatter.endsWith('\n') ? '\n' : '';
  return `${frontmatter}${extra}${rendered}\n`;
};

export function setFrontmatterKey(
  text: string,
  key: string,
  value: string | null,
): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(key) || key === 'tags') {
    return null;
  }
  const fence = splitFence(text);
  const frontmatter = fence?.frontmatter ?? '';
  const body = fence?.body ?? text;
  const line = new RegExp(`^${key}:.*$`, 'im');
  let next = frontmatter;
  if (value === null) {
    if (!line.test(frontmatter)) {
      return null;
    }
    next = frontmatter
      .split('\n')
      .filter(row => !new RegExp(`^${key}:`, 'i').test(row))
      .join('\n');
  } else if (line.test(frontmatter)) {
    next = frontmatter.replace(line, `${key}: ${value}`);
  } else {
    const extra =
      frontmatter.length > 0 && !frontmatter.endsWith('\n') ? '\n' : '';
    next = `${frontmatter}${extra}${key}: ${value}\n`;
  }
  if (!fence && value === null) {
    return null;
  }
  if (!fence && value !== null) {
    return withFrontmatter(next, body);
  }
  return withFrontmatter(next, body);
}

export function addTag(text: string, tag: string): string | null {
  const clean = tag.trim().replace(/^#/, '');
  if (!clean || /[\s,]/.test(clean)) {
    return null;
  }
  const fence = splitFence(text);
  const frontmatter = fence?.frontmatter ?? '';
  const body = fence?.body ?? text;
  const current = readTags(frontmatter);
  if (current.tags.some(item => item.toLowerCase() === clean.toLowerCase())) {
    return text;
  }
  const next = writeTags(
    frontmatter,
    [...current.tags, clean],
    current.style === 'none' ? 'array' : current.style,
  );
  return withFrontmatter(next, body);
}

export function removeTag(text: string, tag: string): string | null {
  const clean = tag.trim().replace(/^#/, '');
  const fence = splitFence(text);
  if (!fence) {
    return null;
  }
  const current = readTags(fence.frontmatter);
  const nextTags = current.tags.filter(
    item => item.toLowerCase() !== clean.toLowerCase(),
  );
  if (nextTags.length === current.tags.length) {
    return null;
  }
  return withFrontmatter(
    writeTags(
      fence.frontmatter,
      nextTags,
      current.style === 'none' ? 'array' : current.style,
    ),
    fence.body,
  );
}
