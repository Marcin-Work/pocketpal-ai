import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export interface VaultFolder {
  bookmark: string;
  displayName: string;
  path: string;
  stale: boolean;
}

export interface VaultDirEntry {
  name: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mtimeMs: number;
}

export interface VaultFileText {
  text: string;
  size: number;
  truncated: boolean;
}

export interface Spec extends TurboModule {
  pickFolder(): Promise<VaultFolder>;
  resolveBookmark(bookmark: string): Promise<VaultFolder>;
  stopAccess(): void;
  listDir(path: string): Promise<VaultDirEntry[]>;
  readFile(path: string, maxBytes: number): Promise<VaultFileText>;
  writeFile(path: string, contents: string): Promise<boolean>;
  removeFile(path: string): Promise<boolean>;
  makeDir(path: string): Promise<boolean>;
  renamePath(from: string, to: string): Promise<boolean>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('VaultAccess');
