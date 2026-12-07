import NativeVaultAccess from '../../specs/NativeVaultAccess';
import {VaultIoError} from './types';
import type {VaultDirEntry, VaultPort, VaultRead} from './types';

const codeOf = (error: unknown): string => {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as {code: unknown}).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return 'io';
};

export const mapVaultNativeError = (error: unknown): VaultIoError => {
  const code = codeOf(error);
  switch (code) {
    case 'lapsed':
      return new VaultIoError(
        'lapsed',
        'PocketPal can no longer read the vault folder.',
      );
    case 'escape':
      return new VaultIoError('escape', 'That path is outside the vault.');
    case 'not_found':
      return new VaultIoError('not_found', 'That path was not found.');
    case 'not_text':
      return new VaultIoError('not_text', 'That file is not a text note.');
    case 'io':
      return new VaultIoError('io', 'The vault folder could not be read.');
    default:
      return new VaultIoError('io', 'The vault folder could not be read.');
  }
};

export function createNativeVaultPort(): VaultPort {
  return {
    async list(absoluteDir: string): Promise<VaultDirEntry[]> {
      try {
        const entries = await NativeVaultAccess.listDir(absoluteDir);
        return entries.map(entry => ({
          name: entry.name,
          isDirectory: entry.isDirectory,
          isSymlink: entry.isSymlink,
          size: entry.size,
          mtimeMs: entry.mtimeMs,
        }));
      } catch (error) {
        throw mapVaultNativeError(error);
      }
    },
    async readText(absoluteFile: string, maxBytes: number): Promise<VaultRead> {
      try {
        const read = await NativeVaultAccess.readFile(absoluteFile, maxBytes);
        return {
          text: read.text,
          size: read.size,
          truncated: read.truncated,
        };
      } catch (error) {
        throw mapVaultNativeError(error);
      }
    },
    async writeAtomic(absoluteFile: string, text: string): Promise<void> {
      try {
        await NativeVaultAccess.writeFile(absoluteFile, text);
      } catch (error) {
        throw mapVaultNativeError(error);
      }
    },
    async removeFile(absoluteFile: string): Promise<void> {
      try {
        await NativeVaultAccess.removeFile(absoluteFile);
      } catch (error) {
        throw mapVaultNativeError(error);
      }
    },
    async rename(fromAbsolute: string, toAbsolute: string): Promise<void> {
      try {
        await NativeVaultAccess.renamePath(fromAbsolute, toAbsolute);
      } catch (error) {
        throw mapVaultNativeError(error);
      }
    },
  };
}
