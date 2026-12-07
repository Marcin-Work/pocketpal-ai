import {
  INDEX_MAX_CHARS,
  LIST_NOTES_MAX,
  READ_NOTE_MAX_CHARS,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_LIMIT,
  WALK_MAX,
  readByteCap,
} from './limits';
import {fenceNote} from './noteFence';
import {isListedName, isMarkdownFile, joinVaultPath} from './paths';
import {scoreQuery, syncSearchIndex} from './searchIndex';
import {snippetAround} from './snippet';
import {enqueueIndexOp, getVaultSession} from './vaultSession';
import {VaultIoError} from './types';
import type {NoteStat, VaultDirEntry} from './types';

export interface ToolText {
  ok: true;
  summary: string;
}

export interface ToolFailure {
  ok: false;
  summary: string;
  errorMessage: string;
}

export type ToolOutcome = ToolText | ToolFailure;

const NOT_CONNECTED =
  'The Obsidian vault is not connected. Ask the user to open Settings and choose the vault folder. Do not guess note contents.';

const fail = (tool: string, message: string): ToolFailure => ({
  ok: false,
  summary: `${tool}: ${message}`,
  errorMessage: message,
});

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const clampLimit = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return SEARCH_DEFAULT_LIMIT;
  }
  return Math.max(1, Math.min(SEARCH_MAX_LIMIT, Math.floor(value)));
};

class VaultCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'VaultCancelledError';
  }
}

const ensureCurrent = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw new VaultCancelledError();
  }
};

const mapIo = (tool: string, error: unknown): ToolFailure => {
  if (error instanceof VaultCancelledError) {
    return fail(tool, 'cancelled');
  }
  if (error instanceof VaultIoError) {
    if (error.code === 'lapsed') {
      getVaultSession().onLapsed();
      return fail(
        tool,
        'PocketPal can no longer read the vault folder. Ask the user to pick the folder again in Settings.',
      );
    }
    if (error.code === 'escape') {
      return fail(tool, 'That path is outside the connected vault.');
    }
    if (error.code === 'not_found') {
      return fail(tool, 'That folder or note was not found in the vault.');
    }
    if (error.code === 'not_text') {
      return fail(tool, 'That file is not a text note.');
    }
  }
  return fail(tool, 'The vault folder could not be read.');
};

interface Walked {
  files: NoteStat[];
  walkLimited: boolean;
}

const walkNotes = async (
  root: string,
  startAbs: string,
  signal?: AbortSignal,
): Promise<Walked> => {
  const {port} = getVaultSession();
  const prefix = `${root}/`;
  const files: NoteStat[] = [];
  const stack = [startAbs];
  let walkLimited = false;
  while (stack.length > 0) {
    ensureCurrent(signal);
    const dir = stack.pop() as string;
    const entries = await port.list(dir);
    for (const entry of entries) {
      if (!acceptEntry(entry)) {
        continue;
      }
      const abs = `${dir.replace(/\/+$/, '')}/${entry.name}`;
      if (abs !== root && !abs.startsWith(prefix)) {
        continue;
      }
      if (entry.isDirectory) {
        stack.push(abs);
        continue;
      }
      if (!isMarkdownFile(entry.name)) {
        continue;
      }
      if (files.length >= WALK_MAX) {
        files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
        return {files, walkLimited: true};
      }
      files.push({
        relativePath: abs.slice(prefix.length),
        size: entry.size,
        mtimeMs: entry.mtimeMs,
      });
    }
  }
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return {files, walkLimited};
};

const acceptEntry = (entry: VaultDirEntry): boolean =>
  isListedName(entry.name) && !entry.isSymlink;

const requireRoot = (tool: string): string | ToolFailure => {
  const root = getVaultSession().root;
  if (!root) {
    return fail(tool, NOT_CONNECTED);
  }
  return root;
};

export async function runListNotes(
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolOutcome> {
  const tool = 'list_notes';
  const root = requireRoot(tool);
  if (typeof root !== 'string') {
    return root;
  }
  if (args.folder !== undefined && typeof args.folder !== 'string') {
    return fail(tool, 'folder must be a relative path string.');
  }
  if (args.filter !== undefined && typeof args.filter !== 'string') {
    return fail(tool, 'filter must be a string.');
  }
  const folderInput = asString(args.folder) ?? '';
  const start = joinVaultPath(root, folderInput);
  if (!start) {
    return fail(
      tool,
      'That folder is outside the vault, or it names a hidden or ignored path.',
    );
  }
  try {
    ensureCurrent(signal);
    const walked = await walkNotes(root, start, signal);
    const filter = (asString(args.filter) ?? '').trim().toLowerCase();
    const matched = filter
      ? walked.files.filter(file =>
          file.relativePath.toLowerCase().includes(filter),
        )
      : walked.files;
    const shown = matched.slice(0, LIST_NOTES_MAX);
    const folderLabel = folderInput.replace(/\/+$/, '') || '(vault root)';
    const lines = [
      `folder: ${folderLabel}`,
      `${matched.length} notes` +
        (shown.length < matched.length
          ? ` (showing the first ${shown.length})`
          : '') +
        (walked.walkLimited ? ' (vault walk stopped at the note limit)' : '') +
        '.',
      ...shown.map(file => `- ${file.relativePath}`),
    ];
    if (shown.length === 0) {
      lines.push('No markdown notes matched.');
    }
    return {ok: true, summary: lines.join('\n')};
  } catch (error) {
    return mapIo(tool, error);
  }
}

const truncateChars = (
  text: string,
  maxChars: number,
): {text: string; truncated: boolean} => {
  if (text.length <= maxChars) {
    return {text, truncated: false};
  }
  return {text: text.slice(0, maxChars), truncated: true};
};

export async function runReadNote(
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolOutcome> {
  const tool = 'read_note';
  const root = requireRoot(tool);
  if (typeof root !== 'string') {
    return root;
  }
  const relative = asString(args.path);
  if (!relative || !relative.trim()) {
    return fail(tool, 'path is required and must be a relative note path.');
  }
  const abs = joinVaultPath(root, relative);
  if (!abs) {
    return fail(
      tool,
      'That path is outside the vault, or it names a hidden or ignored path.',
    );
  }
  const confined = abs.startsWith(`${root}/`) ? abs.slice(root.length + 1) : '';
  if (!confined.toLowerCase().endsWith('.md')) {
    return fail(tool, 'Only markdown notes can be read.');
  }
  try {
    ensureCurrent(signal);
    const read = await getVaultSession().port.readText(
      abs,
      readByteCap(READ_NOTE_MAX_CHARS),
    );
    const clipped = truncateChars(read.text, READ_NOTE_MAX_CHARS);
    const truncated = read.truncated || clipped.truncated;
    const header = truncated
      ? `truncated: yes\nshowing: ${clipped.text.length} characters (the note is longer)`
      : `truncated: no\nshowing: ${clipped.text.length} characters`;
    return {
      ok: true,
      summary: `${header}\n${fenceNote(confined, clipped.text)}`,
    };
  } catch (error) {
    return mapIo(tool, error);
  }
}

export async function runSearchVault(
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolOutcome> {
  const tool = 'search_vault';
  const root = requireRoot(tool);
  if (typeof root !== 'string') {
    return root;
  }
  const query = asString(args.query)?.trim() ?? '';
  if (!query) {
    return fail(tool, 'query is required and must be a non-empty string.');
  }
  if (args.limit !== undefined && typeof args.limit !== 'number') {
    return fail(tool, 'limit must be a number.');
  }
  const limit = clampLimit(args.limit);
  try {
    ensureCurrent(signal);
    const started = getVaultSession();
    const generation = started.generation;
    const vaultKey = started.vaultKey;
    const walked = await walkNotes(root, root, signal);
    ensureCurrent(signal);
    if (
      getVaultSession().generation !== generation ||
      getVaultSession().root !== root
    ) {
      return fail(
        tool,
        'The vault was disconnected before the search finished.',
      );
    }
    const previous = await started.indexStore.load(vaultKey);
    ensureCurrent(signal);
    if (getVaultSession().generation !== generation) {
      return fail(
        tool,
        'The vault was disconnected before the search finished.',
      );
    }
    const synced = await syncSearchIndex(
      previous,
      vaultKey,
      walked.files,
      async relativePath => {
        ensureCurrent(signal);
        const abs = joinVaultPath(root, relativePath);
        if (!abs) {
          return '';
        }
        const read = await getVaultSession().port.readText(
          abs,
          readByteCap(INDEX_MAX_CHARS),
        );
        return truncateChars(read.text, INDEX_MAX_CHARS).text;
      },
    );
    await enqueueIndexOp(async () => {
      const current = getVaultSession();
      if (current.generation !== generation || current.vaultKey !== vaultKey) {
        return;
      }
      await current.indexStore.save(synced.index);
    });
    if (getVaultSession().generation !== generation) {
      return fail(
        tool,
        'The vault was disconnected before the search finished.',
      );
    }
    const hits = scoreQuery(synced.index, query).slice(0, limit);
    const lines = [
      `query: ${query}`,
      `${hits.length} notes, best first. Cite these paths.`,
    ];
    if (walked.walkLimited) {
      lines.push(
        'The vault walk stopped at the note limit, so this search is partial.',
      );
    }
    for (let i = 0; i < hits.length; i++) {
      ensureCurrent(signal);
      const hit = hits[i];
      let snippet = '';
      const abs = joinVaultPath(root, hit.relativePath);
      if (abs) {
        try {
          const read = await getVaultSession().port.readText(
            abs,
            readByteCap(READ_NOTE_MAX_CHARS),
          );
          snippet = snippetAround(
            truncateChars(read.text, READ_NOTE_MAX_CHARS).text,
            query,
          );
        } catch {
          snippet = '';
        }
      }
      lines.push(
        `${i + 1}. ${hit.relativePath} (score ${hit.score.toFixed(2)})`,
      );
      if (snippet) {
        lines.push(`   ${snippet}`);
      }
    }
    if (hits.length === 0) {
      lines.push('No notes matched.');
    }
    return {ok: true, summary: lines.join('\n')};
  } catch (error) {
    return mapIo(tool, error);
  }
}
