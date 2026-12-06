import fs from 'fs';
import path from 'path';

import {VaultIoError} from '../types';
import type {VaultDirEntry, VaultPort, VaultRead} from '../types';

/** Test double over Node's filesystem. Symlinks are visible and never followed. */
export function createNodeVaultPort(): VaultPort {
  return {
    async list(absoluteDir: string): Promise<VaultDirEntry[]> {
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
  };
}
