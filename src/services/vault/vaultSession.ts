import type {IndexStore, VaultPort} from './types';

export interface VaultSession {
  /** Absolute vault root. Null until a folder is connected and accessible. */
  root: string | null;
  port: VaultPort;
  indexStore: IndexStore;
  vaultKey: string;
  onLapsed: () => void;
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
  onLapsed: () => {},
};

export function setVaultSession(next: VaultSession): void {
  session = next;
}

export function getVaultSession(): VaultSession {
  return session;
}
