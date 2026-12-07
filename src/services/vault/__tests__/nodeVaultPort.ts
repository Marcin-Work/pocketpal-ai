import fs from 'fs';
import path from 'path';

import {VaultIoError} from '../types';
import type {VaultDirEntry, VaultPort, VaultRead} from '../types';

const assertNoSymlinkComponent = async (
  root: string,
  absolutePath: string,
  allowMissing = false,
): Promise<void> => {
  const rootNorm = path.resolve(root);
  const abs = path.resolve(absolutePath);
  const prefix = rootNorm.endsWith(path.sep)
    ? rootNorm
    : `${rootNorm}${path.sep}`;
  if (abs !== rootNorm && !abs.startsWith(prefix)) {
    throw new VaultIoError('escape', 'outside');
  }
  const relative = abs === rootNorm ? '' : abs.slice(prefix.length);
  let current = rootNorm;
  for (const part of relative.split(path.sep)) {
    if (!part || part === '.') {
      continue;
    }
    current = path.join(current, part);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(current);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' && allowMissing) {
        return;
      }
      if (code === 'ENOENT') {
        throw new VaultIoError('not_found', 'missing');
      }
      throw new VaultIoError('io', 'stat failed');
    }
    if (stat.isSymbolicLink()) {
      throw new VaultIoError('escape', 'symlink');
    }
  }
};

/** Test double over Node's filesystem. Symlinks are visible and never followed. */
export function createNodeVaultPort(root: string): VaultPort {
  return {
    async list(absoluteDir: string): Promise<VaultDirEntry[]> {
      await assertNoSymlinkComponent(root, absoluteDir);
      let names: string[];
      try {
        names = await fs.promises.readdir(absoluteDir);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          throw new VaultIoError('not_found', 'missing');
        }
        throw new VaultIoError('io', 'list failed');
      }
      const entries: VaultDirEntry[] = [];
      for (const name of names) {
        const full = path.join(absoluteDir, name);
        const stat = await fs.promises.lstat(full);
        const isSymlink = stat.isSymbolicLink();
        entries.push({
          name,
          isDirectory: isSymlink ? false : stat.isDirectory(),
          isSymlink,
          size: isSymlink ? 0 : stat.size,
          mtimeMs: stat.mtimeMs,
        });
      }
      return entries;
    },
    async readText(absoluteFile: string, maxBytes: number): Promise<VaultRead> {
      await assertNoSymlinkComponent(root, absoluteFile);
      let stat: fs.Stats;
      try {
        stat = await fs.promises.lstat(absoluteFile);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          throw new VaultIoError('not_found', 'missing');
        }
        throw new VaultIoError('io', 'read failed');
      }
      if (stat.isSymbolicLink()) {
        throw new VaultIoError('escape', 'symlink');
      }
      if (!stat.isFile()) {
        throw new VaultIoError('not_found', 'not a file');
      }
      const handle = await fs.promises.open(absoluteFile, 'r');
      try {
        const toRead = Math.min(stat.size, maxBytes);
        const buffer = Buffer.alloc(toRead);
        await handle.read(buffer, 0, toRead, 0);
        return {
          text: buffer.toString('utf8'),
          size: stat.size,
          truncated: stat.size > maxBytes,
        };
      } finally {
        await handle.close();
      }
    },
    async writeAtomic(absoluteFile: string, text: string): Promise<void> {
      await assertNoSymlinkComponent(root, absoluteFile, true);
      await fs.promises.mkdir(path.dirname(absoluteFile), {recursive: true});
      const temporary = `${absoluteFile}.pocketpal-tmp`;
      await fs.promises.writeFile(temporary, text, 'utf8');
      await fs.promises.rename(temporary, absoluteFile);
    },
    async removeFile(absoluteFile: string): Promise<void> {
      await assertNoSymlinkComponent(root, absoluteFile);
      await fs.promises.unlink(absoluteFile);
    },
    async rename(fromAbsolute: string, toAbsolute: string): Promise<void> {
      await assertNoSymlinkComponent(root, fromAbsolute);
      await assertNoSymlinkComponent(root, toAbsolute, true);
      await fs.promises.mkdir(path.dirname(toAbsolute), {recursive: true});
      await fs.promises.rename(fromAbsolute, toAbsolute);
    },
  };
}
