import {contentHash} from './hash';
import {joinVaultPath} from '../paths';
import {currentRenameHash, pathExists} from './plan';
import type {Fingerprint, PlannedChange, UndoEntry} from './model';
import type {VaultPort} from '../types';
import {VaultIoError} from '../types';

const READ_CAP = 2_000_000;

export interface UndoJournal {
  load(): Promise<UndoEntry[]>;
  save(entries: UndoEntry[]): Promise<void>;
}

const locate = (root: string, relativePath: string): string | null =>
  relativePath.startsWith('.trash/')
    ? joinVaultPath(root, relativePath, {trash: true})
    : joinVaultPath(root, relativePath);

async function currentFingerprint(
  port: VaultPort,
  root: string,
  relativePath: string,
): Promise<Fingerprint> {
  const abs = locate(root, relativePath);
  if (!abs) {
    return {exists: false, size: 0, mtimeMs: 0, hash: ''};
  }
  try {
    const read = await port.readText(abs, READ_CAP);
    return {
      exists: true,
      size: read.size,
      mtimeMs: 0,
      hash: contentHash(read.text),
    };
  } catch (error) {
    if (error instanceof VaultIoError && error.code === 'not_found') {
      return {exists: false, size: 0, mtimeMs: 0, hash: ''};
    }
    throw error;
  }
}

const sameFile = (left: Fingerprint, right: Fingerprint): boolean =>
  left.exists === right.exists &&
  (!left.exists || (left.size === right.size && left.hash === right.hash));

export async function applyPlannedChange(
  port: VaultPort,
  root: string,
  change: PlannedChange,
  journal: UndoJournal,
): Promise<{ok: true} | {ok: false; message: string}> {
  if (!port.writeAtomic || !port.removeFile || !port.rename) {
    return {ok: false, message: 'This device cannot write the vault yet.'};
  }
  for (const write of change.writes) {
    const current = await currentFingerprint(port, root, write.path);
    if (!sameFile(current, write.fingerprint)) {
      return {
        ok: false,
        message: `${write.path} changed on disk since it was read. Nothing was written. Read it again and retry.`,
      };
    }
  }
  for (const rename of change.renames) {
    const again = await currentRenameHash(port, root, rename.from);
    if (again !== rename.manifestHash) {
      return {
        ok: false,
        message: `${rename.from} changed on disk since it was read. Nothing was moved.`,
      };
    }
    if (await pathExists(port, root, rename.to)) {
      return {
        ok: false,
        message: `${rename.to} already exists. Nothing was moved.`,
      };
    }
  }

  const done: PlannedChange['writes'] = [];
  try {
    for (const write of change.writes) {
      const abs = locate(root, write.path);
      if (!abs) {
        throw new VaultIoError('escape', 'path');
      }
      if (write.action === 'write') {
        await port.writeAtomic(abs, write.after ?? '');
      } else {
        await port.removeFile(abs);
      }
      done.push(write);
    }
    for (const rename of change.renames) {
      const from = locate(root, rename.from);
      const to = locate(root, rename.to);
      if (!from || !to) {
        throw new VaultIoError('escape', 'path');
      }
      await port.rename(from, to);
    }
  } catch (error) {
    await rollback(port, root, done);
    const message =
      error instanceof Error ? error.message : 'The write failed.';
    return {ok: false, message};
  }

  const entries = await journal.load();
  entries.push({
    id: change.id,
    description: change.title,
    writes: change.writes,
    renames: change.renames,
  });
  await journal.save(entries.slice(-20));
  return {ok: true};
}

const rollback = async (
  port: VaultPort,
  root: string,
  done: PlannedChange['writes'],
): Promise<void> => {
  for (const write of [...done].reverse()) {
    const abs = locate(root, write.path);
    if (!abs || !port.writeAtomic || !port.removeFile) {
      continue;
    }
    try {
      if (write.before === null) {
        await port.removeFile(abs);
      } else {
        await port.writeAtomic(abs, write.before);
      }
    } catch {
      // Best effort. The preview stays unconfirmed in the journal.
    }
  }
};

export function memoryJournal(
  initial: UndoEntry[] = [],
): UndoJournal & {entries: UndoEntry[]} {
  const entries = [...initial];
  return {
    entries,
    async load() {
      return entries.map(entry => ({
        ...entry,
        writes: [...entry.writes],
        renames: [...entry.renames],
      }));
    },
    async save(next) {
      entries.splice(0, entries.length, ...next);
    },
  };
}
