import {parseNote} from '../frontmatter';

export type EditOp =
  | 'append'
  | 'prepend'
  | 'insert_under_heading'
  | 'replace_heading'
  | 'find_replace';

export interface EditRequest {
  op: EditOp;
  content?: string;
  heading?: string;
  find?: string;
  replace?: string;
}

const ensureTrailingNewline = (text: string): string =>
  text.endsWith('\n') || text.length === 0 ? text : `${text}\n`;

const headingLevel = (line: string): number | null => {
  const match = /^(#{1,6})\s+\S/.exec(line);
  return match ? match[1].length : null;
};

const headingText = (line: string): string =>
  line
    .replace(/^#{1,6}\s+/, '')
    .trim()
    .toLowerCase();

const findHeading = (
  lines: string[],
  heading: string,
): {index: number; level: number} | null => {
  const wanted = heading.trim().toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    const level = headingLevel(lines[i]);
    if (level !== null && headingText(lines[i]) === wanted) {
      return {index: i, level};
    }
  }
  return null;
};

const sectionEnd = (lines: string[], start: number, level: number): number => {
  for (let i = start + 1; i < lines.length; i++) {
    const next = headingLevel(lines[i]);
    if (next !== null && next <= level) {
      return i;
    }
  }
  return lines.length;
};

export function applyEdit(text: string, request: EditRequest): string | null {
  const content = request.content ?? '';
  if (request.op === 'append') {
    if (!content) {
      return null;
    }
    const base = text.length === 0 ? '' : ensureTrailingNewline(text);
    return `${base}${content.endsWith('\n') ? content : `${content}\n`}`;
  }
  if (request.op === 'prepend') {
    if (!content) {
      return null;
    }
    const block = content.endsWith('\n') ? content : `${content}\n`;
    const parsed = parseNote('note.md', text);
    if (parsed.frontmatterText) {
      const fence = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
      if (!fence) {
        return `${block}${text}`;
      }
      return `${text.slice(0, fence[0].length)}${block}${text.slice(fence[0].length)}`;
    }
    return `${block}${text}`;
  }
  if (request.op === 'find_replace') {
    const find = request.find ?? '';
    if (!find || !text.includes(find)) {
      return null;
    }
    return text.split(find).join(request.replace ?? '');
  }
  if (
    request.op !== 'insert_under_heading' &&
    request.op !== 'replace_heading'
  ) {
    return null;
  }
  const heading = request.heading ?? '';
  if (!heading || !content) {
    return null;
  }
  const lines = text.split('\n');
  const found = findHeading(lines, heading);
  if (!found) {
    return null;
  }
  const end = sectionEnd(lines, found.index, found.level);
  const insertion = content.replace(/\n$/, '');
  if (request.op === 'insert_under_heading') {
    lines.splice(found.index + 1, 0, insertion);
  } else {
    const tail = lines.slice(end);
    const head = lines.slice(0, found.index + 1);
    return [...head, insertion, ...tail].join('\n');
  }
  return lines.join('\n');
}
