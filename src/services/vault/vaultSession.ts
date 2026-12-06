import type {IndexStore, VaultPort} from './types';

export interface VaultSession {
  /** Absolute vault root. Null until a folder is connected and accessible. */
  root: string | null;
  port: VaultPort;
  indexStore: IndexStore;
  vaultKey: string;
  /**
   * Bumped when the folder is dropped or replaced. An in-flight search
   * captured the old value and must not write the index afterward.
   */
  generation: number;
  onLapsed: () => void;
}

let indexQueue: Promise<void> = Promise.resolve();

/** Run index saves and clears one at a time, in the order they were asked. */
export function enqueueIndexOp(op: () => Promise<void>): Promise<void> {
  const run = indexQueue.then(op, op);
  indexQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const unavailablePort: VaultPort = {
  async list() {
    throw new Error('No vault folder is connected.');
  },
  async readText() {
    throw new Error('No vault folder is connected.');
  },
};

const emptyStore: IndexStore = {
  async load() {
    return null;
  },
  async save() {},
  async clear() {},
};

let session: VaultSession = {
  root: null,
  port: unavailablePort,
  indexStore: emptyStore,
  vaultKey: '',
  generation: 0,
  onLapsed: () => {},
};

export function setVaultSession(next: VaultSession): void {
  session = next;
}

export function getVaultSession(): VaultSession {
  return session;
}
