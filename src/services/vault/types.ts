/** A directory entry. Symlinks are reported and never followed. */
export interface VaultDirEntry {
  name: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mtimeMs: number;
}

export interface VaultRead {
  text: string;
  /** Byte size of the file on disk, which may be larger than `text`. */
  size: number;
  truncated: boolean;
}

export interface VaultPort {
  list(absoluteDir: string): Promise<VaultDirEntry[]>;
  readText(absoluteFile: string, maxBytes: number): Promise<VaultRead>;
  writeAtomic?(absoluteFile: string, text: string): Promise<void>;
  removeFile?(absoluteFile: string): Promise<void>;
  rename?(fromAbsolute: string, toAbsolute: string): Promise<void>;
}

export type VaultIoCode = 'lapsed' | 'escape' | 'not_found' | 'not_text' | 'io';

export class VaultIoError extends Error {
  readonly code: VaultIoCode;

  constructor(code: VaultIoCode, message: string) {
    super(message);
    this.name = 'VaultIoError';
    this.code = code;
  }
}

export interface NoteStat {
  relativePath: string;
  size: number;
  mtimeMs: number;
}

export interface IndexedNote {
  relativePath: string;
  size: number;
  mtimeMs: number;
  weightedLength: number;
  /** Weighted term frequency. */
  terms: Record<string, number>;
}

export interface SearchIndex {
  version: 1;
  vaultKey: string;
  notes: IndexedNote[];
}

export interface SearchHit {
  relativePath: string;
  score: number;
}

export interface IndexStore {
  load(vaultKey: string): Promise<SearchIndex | null>;
  save(index: SearchIndex): Promise<void>;
  clear(): Promise<void>;
}
