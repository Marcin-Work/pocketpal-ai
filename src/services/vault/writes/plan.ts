import {contentHash} from './hash';
import {joinVaultPath} from '../paths';
import {isListedName, isMarkdownFile} from '../paths';
import type {
  Fingerprint,
  PlannedChange,
  PlannedRename,
  PlannedWrite,
} from './model';
import {missingFingerprint} from './model';
import {applyEdit, type EditRequest} from './textEdits';
import {addTag, removeTag, setFrontmatterKey} from './frontmatterEdit';
import {addTask, completeTask, setTaskDue, uncompleteTask} from './tasks';
import {
  dailyNotePath,
  fillTemplate,
  parseDailyNotesConfig,
  parseIsoDate,
  parseTemplatesFolder,
  todayUtc,
} from './dailyNotes';
import {mentionsNote, rewriteLinks, type LinkRename} from './links';
import type {VaultDirEntry, VaultPort} from '../types';
import {VaultIoError as IoError} from '../types';

const READ_CAP = 2_000_000;

let previewCounter = 0;

const nextId = (): string => {
  previewCounter += 1;
  return `pv_${previewCounter.toString(36)}`;
};

const emptyChange = (title: string, summary: string): PlannedChange => ({
  id: nextId(),
  title,
  summary,
  writes: [],
  renames: [],
  status: 'pending',
});

const fingerprintOf = (text: string | null, size: number): Fingerprint =>
  text === null
    ? missingFingerprint()
    : {exists: true, size, mtimeMs: 0, hash: contentHash(text)};

async function readOptional(
  port: VaultPort,
  root: string,
  relativePath: string,
  options?: {trash?: boolean; config?: boolean},
): Promise<{text: string; size: number} | null> {
  const abs = joinVaultPath(root, relativePath, options);
  if (!abs) {
    return null;
  }
  try {
    const read = await port.readText(abs, READ_CAP);
    return {text: read.text, size: read.size};
  } catch (error) {
    if (error instanceof IoError && error.code === 'not_found') {
      return null;
    }
    throw error;
  }
}

const writeChange = (
  path: string,
  before: string | null,
  after: string | null,
  size: number,
): PlannedWrite => ({
  path,
  action: 'write',
  before,
  after,
  fingerprint: fingerprintOf(before, before === null ? 0 : size),
});

const removeChange = (
  path: string,
  before: string,
  size: number,
): PlannedWrite => ({
  path,
  action: 'remove',
  before,
  after: null,
  fingerprint: fingerprintOf(before, size),
});

async function walkFiles(
  port: VaultPort,
  root: string,
  start: string,
): Promise<
  {path: string; size: number; mtimeMs: number; isDirectory: boolean}[]
> {
  const absStart = joinVaultPath(root, start);
  if (!absStart) {
    return [];
  }
  const found: {
    path: string;
    size: number;
    mtimeMs: number;
    isDirectory: boolean;
  }[] = [];
  const stack = [absStart];
  const prefix = root.replace(/\/+$/, '') + '/';
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: VaultDirEntry[] = [];
    try {
      entries = await port.list(dir);
    } catch (error) {
      if (
        error instanceof IoError &&
        (error.code === 'not_found' || error.code === 'escape')
      ) {
        return found;
      }
      throw error;
    }
    for (const entry of entries) {
      if (!isListedName(entry.name) || entry.isSymlink) {
        continue;
      }
      const abs = `${dir.replace(/\/+$/, '')}/${entry.name}`;
      if (!abs.startsWith(prefix)) {
        continue;
      }
      const relativePath = abs.slice(prefix.length);
      if (entry.isDirectory) {
        stack.push(abs);
        found.push({
          path: relativePath,
          size: 0,
          mtimeMs: entry.mtimeMs,
          isDirectory: true,
        });
      } else {
        found.push({
          path: relativePath,
          size: entry.size,
          mtimeMs: entry.mtimeMs,
          isDirectory: false,
        });
      }
    }
  }
  return found;
}

async function readMarkdown(
  port: VaultPort,
  root: string,
): Promise<{path: string; text: string; size: number}[]> {
  const files = await walkFiles(port, root, '');
  const notes: {path: string; text: string; size: number}[] = [];
  for (const file of files) {
    if (!isMarkdownFile(file.path.split('/').pop() ?? '')) {
      continue;
    }
    const read = await readOptional(port, root, file.path);
    if (read) {
      notes.push({path: file.path, text: read.text, size: read.size});
    }
  }
  return notes;
}

const manifestHash = (
  files: {path: string; size: number; mtimeMs: number}[],
  prefix: string,
): string => {
  const lines = files
    .filter(file => file.path === prefix || file.path.startsWith(`${prefix}/`))
    .map(file => `${file.path}\t${file.size}\t${file.mtimeMs}`)
    .sort();
  return contentHash(lines.join('\n'));
};

const trashName = async (
  port: VaultPort,
  root: string,
  name: string,
): Promise<string> => {
  const base = name.replace(/\.md$/i, '');
  const ext = name.toLowerCase().endsWith('.md') ? '.md' : '';
  for (let i = 0; i < 50; i++) {
    const candidate =
      i === 0 ? `.trash/${base}${ext}` : `.trash/${base} ${i + 1}${ext}`;
    const existing = await readOptional(port, root, candidate, {trash: true});
    if (!existing) {
      return candidate;
    }
  }
  return `.trash/${base} ${Date.now()}${ext}`;
};

export async function currentRenameHash(
  port: VaultPort,
  root: string,
  from: string,
): Promise<string | null> {
  const file = await readOptional(port, root, from);
  if (file) {
    return contentHash(`${from}\t${file.size}\t${contentHash(file.text)}`);
  }
  const listing = await walkFiles(port, root, '');
  if (
    !listing.some(
      item => item.path === from || item.path.startsWith(`${from}/`),
    )
  ) {
    return null;
  }
  return manifestHash(listing, from);
}

export async function pathExists(
  port: VaultPort,
  root: string,
  relativePath: string,
): Promise<boolean> {
  const file = await readOptional(port, root, relativePath, {
    trash: relativePath.startsWith('.trash/'),
  });
  if (file) {
    return true;
  }
  const listing = await walkFiles(port, root, '');
  return listing.some(
    item =>
      item.path === relativePath || item.path.startsWith(`${relativePath}/`),
  );
}

export async function planCreate(
  port: VaultPort,
  root: string,
  path: string,
  content: string,
  templateName?: string,
): Promise<PlannedChange | string> {
  const existing = await readOptional(port, root, path);
  if (existing) {
    return `create_note: ${path} already exists. Use edit_note to change it.`;
  }
  if (!path.toLowerCase().endsWith('.md') || !joinVaultPath(root, path)) {
    return 'create_note: path must be a markdown note inside the vault.';
  }
  let body = content;
  if (templateName && templateName.trim()) {
    const folderRaw = await readOptional(
      port,
      root,
      '.obsidian/templates.json',
      {config: true},
    );
    const folder = parseTemplatesFolder(folderRaw?.text ?? null);
    const stem = templateName.replace(/\.md$/i, '').replace(/^\//, '');
    const candidates = folder
      ? [`${folder}/${stem}.md`, `${stem}.md`]
      : [`${stem}.md`];
    let template: string | null = null;
    for (const candidate of candidates) {
      const read = await readOptional(port, root, candidate);
      if (read) {
        template = read.text;
        break;
      }
    }
    if (template === null) {
      return `create_note: template "${templateName}" was not found.`;
    }
    const title = path.split('/').pop()?.replace(/\.md$/i, '') ?? 'Note';
    body = fillTemplate(template, {date: '', title, time: ''});
    if (content.trim()) {
      body = `${body.replace(/\s*$/, '')}\n\n${content.trim()}\n`;
    }
  }
  if (!body.endsWith('\n')) {
    body = `${body}\n`;
  }
  const change = emptyChange('Create note', `Create ${path}`);
  change.writes.push(writeChange(path, null, body, 0));
  change.summary = `Create ${path}\n\n${clip(body)}`;
  return change;
}

export async function planEdit(
  port: VaultPort,
  root: string,
  path: string,
  request: EditRequest,
): Promise<PlannedChange | string> {
  const current = await readOptional(port, root, path);
  if (!current) {
    return `edit_note: ${path} was not found.`;
  }
  const next = applyEdit(current.text, request);
  if (next === null) {
    return 'edit_note: that edit did not match anything in the note.';
  }
  if (next === current.text) {
    return 'edit_note: the note would not change.';
  }
  const change = emptyChange('Edit note', `Edit ${path}`);
  change.writes.push(writeChange(path, current.text, next, current.size));
  change.summary = `Edit ${path}\n${diffSummary(current.text, next)}`;
  return change;
}

export async function planFrontmatter(
  port: VaultPort,
  root: string,
  path: string,
  action: 'set' | 'remove' | 'add_tag' | 'remove_tag',
  key: string,
  value?: string,
): Promise<PlannedChange | string> {
  const current = await readOptional(port, root, path);
  if (!current) {
    return `update_frontmatter: ${path} was not found.`;
  }
  let next: string | null = null;
  if (action === 'set') {
    next = setFrontmatterKey(current.text, key, value ?? '');
  } else if (action === 'remove') {
    next = setFrontmatterKey(current.text, key, null);
  } else if (action === 'add_tag') {
    next = addTag(current.text, key);
  } else {
    next = removeTag(current.text, key);
  }
  if (next === null || next === current.text) {
    return 'update_frontmatter: nothing changed.';
  }
  const change = emptyChange(
    'Update frontmatter',
    `Update frontmatter in ${path}`,
  );
  change.writes.push(writeChange(path, current.text, next, current.size));
  change.summary = `Update frontmatter in ${path}\n${diffSummary(current.text, next)}`;
  return change;
}

export async function planTask(
  port: VaultPort,
  root: string,
  path: string,
  action: 'add' | 'complete' | 'uncomplete' | 'set_due',
  text: string,
  due: string | undefined,
  today: string,
): Promise<PlannedChange | string> {
  const current = await readOptional(port, root, path);
  if (!current) {
    return `update_task: ${path} was not found.`;
  }
  let next: string | null = null;
  if (action === 'add') {
    next = addTask(current.text, text, due);
  } else if (action === 'complete') {
    next = completeTask(current.text, text, today);
  } else if (action === 'uncomplete') {
    next = uncompleteTask(current.text, text);
  } else {
    next = due ? setTaskDue(current.text, text, due) : null;
  }
  if (next === null) {
    return 'update_task: no single matching task, or the task text was empty.';
  }
  const change = emptyChange('Update task', `Update a task in ${path}`);
  change.writes.push(writeChange(path, current.text, next, current.size));
  change.summary = `Update a task in ${path}\n${diffSummary(current.text, next)}`;
  return change;
}

export async function planMove(
  port: VaultPort,
  root: string,
  from: string,
  to: string,
): Promise<PlannedChange | string> {
  if (!joinVaultPath(root, from) || !joinVaultPath(root, to)) {
    return 'move_note: both paths must stay inside the vault.';
  }
  if (from === to) {
    return 'move_note: the path did not change.';
  }
  const source = await readOptional(port, root, from);
  const dest = await readOptional(port, root, to);
  if (dest) {
    return `move_note: ${to} already exists.`;
  }
  const all = await readMarkdown(port, root);
  const listing = await walkFiles(port, root, '');
  const sourceIsFile = source !== null;
  const sourceIsDir =
    listing.some(file => file.path === from && file.isDirectory) ||
    listing.some(file => file.path.startsWith(`${from}/`));
  if (!sourceIsFile && !sourceIsDir) {
    return `move_note: ${from} was not found.`;
  }
  const rename: LinkRename = sourceIsFile
    ? {from, to, file: true}
    : {from, to, file: false};
  const base = from.split('/').pop()?.replace(/\.md$/i, '') ?? from;
  const basenameUnique =
    all.filter(
      file => file.path.split('/').pop()?.replace(/\.md$/i, '') === base,
    ).length === 1;
  const change = emptyChange('Move', `Move ${from} to ${to}`);
  for (const file of all) {
    const updated = rewriteLinks(file.text, rename, basenameUnique);
    if (updated !== file.text) {
      change.writes.push(writeChange(file.path, file.text, updated, file.size));
    }
  }
  if (sourceIsFile && source) {
    const self = rewriteLinks(source.text, rename, basenameUnique);
    const already = change.writes.find(write => write.path === from);
    if (self !== source.text) {
      if (already && already.after !== null) {
        already.after = rewriteLinks(already.after, rename, basenameUnique);
      } else {
        change.writes.push(writeChange(from, source.text, self, source.size));
      }
    }
    change.renames.push({
      from,
      to,
      manifestHash:
        (await currentRenameHash(port, root, from)) ??
        contentHash(`${from}\t${source.size}\t${contentHash(source.text)}`),
    });
  } else {
    change.renames.push({
      from,
      to,
      manifestHash: (await currentRenameHash(port, root, from)) ?? '',
    });
  }
  change.summary = [
    `Move ${from} to ${to}`,
    `${change.writes.length} notes have link updates.`,
    ...change.writes.slice(0, 8).map(write => `- ${write.path}`),
  ].join('\n');
  return change;
}

export async function planDelete(
  port: VaultPort,
  root: string,
  path: string,
): Promise<PlannedChange | string> {
  const current = await readOptional(port, root, path);
  const listing = await walkFiles(port, root, '');
  const isDir = listing.some(
    file =>
      file.path.startsWith(`${path}/`) ||
      (file.path === path && file.isDirectory),
  );
  if (!current && !isDir) {
    return `delete_note: ${path} was not found.`;
  }
  const name = path.split('/').pop() ?? path;
  const trash = await trashName(port, root, name);
  if (!joinVaultPath(root, trash, {trash: true})) {
    return 'delete_note: the trash path is not inside the vault.';
  }
  const change = emptyChange('Move to trash', `Move ${path} to ${trash}`);
  if (current && !isDir) {
    change.writes.push(writeChange(trash, null, current.text, 0));
    change.writes.push(removeChange(path, current.text, current.size));
  } else {
    change.renames.push({
      from: path,
      to: trash,
      manifestHash: manifestHash(listing, path),
    });
  }
  const notes = await readMarkdown(port, root);
  const linked = notes
    .filter(file => file.path !== path && mentionsNote(file.text, path))
    .map(file => file.path);
  change.summary = [
    `Move ${path} to ${trash}. This does not delete it from the phone; it goes to the vault trash.`,
    linked.length > 0
      ? `Notes that still link here: ${linked.slice(0, 8).join(', ')}`
      : 'No other notes link here.',
    'Nothing is moved until you tap Confirm.',
  ].join('\n');
  return change;
}

export async function planDaily(
  port: VaultPort,
  root: string,
  date: Date,
  capture: string | null,
): Promise<PlannedChange | string> {
  const configRaw = await readOptional(
    port,
    root,
    '.obsidian/daily-notes.json',
    {config: true},
  );
  const config = parseDailyNotesConfig(configRaw?.text ?? null);
  const path = dailyNotePath(config, date);
  if (!joinVaultPath(root, path)) {
    return 'open_daily_note: the daily note path is outside the vault.';
  }
  const existing = await readOptional(port, root, path);
  const dateLabel = formatLabel(date);
  if (existing && capture === null) {
    return `open_daily_note: ${path} already exists. Use read_note to open it.`;
  }
  let body = existing?.text ?? '';
  if (!existing) {
    let template = `# ${dateLabel}\n`;
    if (config.template) {
      const read = await readOptional(port, root, `${config.template}.md`);
      if (read) {
        template = fillTemplate(read.text, {
          date: dateLabel,
          title: dateLabel,
          time: '',
        });
      }
    }
    body = template.endsWith('\n') ? template : `${template}\n`;
  }
  if (capture !== null) {
    const line = capture.endsWith('\n') ? capture : `${capture}\n`;
    body = `${body.endsWith('\n') || body.length === 0 ? body : `${body}\n`}${line}`;
  }
  if (existing && body === existing.text) {
    return 'capture_to_daily: nothing to add.';
  }
  const change = emptyChange(
    existing ? 'Capture to daily note' : 'Create daily note',
    `${existing ? 'Update' : 'Create'} ${path}`,
  );
  change.writes.push(
    writeChange(path, existing?.text ?? null, body, existing?.size ?? 0),
  );
  change.summary = `${existing ? 'Update' : 'Create'} ${path}\n${diffSummary(existing?.text ?? '', body)}`;
  return change;
}

export function planUndo(entry: {
  description: string;
  writes: PlannedWrite[];
  renames: PlannedRename[];
}): PlannedChange {
  const change = emptyChange('Undo', `Undo: ${entry.description}`);
  change.renames = entry.renames.map(rename => ({
    from: rename.to,
    to: rename.from,
    manifestHash: rename.manifestHash,
  }));
  change.writes = entry.writes.map(write => ({
    path: write.path,
    action: write.before === null ? 'remove' : 'write',
    before: write.after,
    after: write.before,
    fingerprint:
      write.after === null
        ? missingFingerprint()
        : {
            exists: true,
            size: utf8Size(write.after),
            mtimeMs: 0,
            hash: contentHash(write.after),
          },
  }));
  change.summary = `Undo: ${entry.description}`;
  return change;
}

export function resolveDate(input: string | undefined, now: Date): Date | null {
  if (!input || !input.trim()) {
    return todayUtc(now);
  }
  return parseIsoDate(input.trim());
}

const formatLabel = (date: Date): string => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export function diffSummary(before: string, after: string): string {
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  const lines: string[] = [];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max && lines.length < 40; i++) {
    if (oldLines[i] !== newLines[i]) {
      if (oldLines[i] !== undefined) {
        lines.push(`- ${oldLines[i]}`);
      }
      if (newLines[i] !== undefined) {
        lines.push(`+ ${newLines[i]}`);
      }
    }
  }
  if (lines.length === 0) {
    return '(no line change shown)';
  }
  return lines.join('\n');
}

export function clip(text: string): string {
  return text.length > 1200 ? `${text.slice(0, 1200)}\n…` : text;
}

const utf8Size = (text: string): number =>
  typeof TextEncoder === 'undefined'
    ? text.length
    : new TextEncoder().encode(text).length;
