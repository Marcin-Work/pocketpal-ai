export interface Fingerprint {
  exists: boolean;
  size: number;
  mtimeMs: number;
  hash: string;
}

export interface PlannedWrite {
  path: string;
  action: 'write' | 'remove';
  before: string | null;
  after: string | null;
  fingerprint: Fingerprint;
}

export interface PlannedRename {
  from: string;
  to: string;
  /** Hash of path, size, and mtime for every file under `from`. */
  manifestHash: string;
}

export type PreviewStatus =
  | 'pending'
  | 'applied'
  | 'cancelled'
  | 'conflict'
  | 'error';

export interface PlannedChange {
  id: string;
  title: string;
  summary: string;
  writes: PlannedWrite[];
  renames: PlannedRename[];
  status: PreviewStatus;
  message?: string;
}

export interface UndoEntry {
  id: string;
  description: string;
  writes: PlannedWrite[];
  renames: PlannedRename[];
}

export const missingFingerprint = (): Fingerprint => ({
  exists: false,
  size: 0,
  mtimeMs: 0,
  hash: '',
});
