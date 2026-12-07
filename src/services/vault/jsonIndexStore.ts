import type {IndexStore, SearchIndex} from './types';

export interface IndexIo {
  read: () => Promise<string | null>;
  write: (json: string) => Promise<void>;
  remove: () => Promise<void>;
}

const isSearchIndex = (value: unknown): value is SearchIndex => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as {
    version?: unknown;
    vaultKey?: unknown;
    notes?: unknown;
  };
  return (
    record.version === 1 &&
    typeof record.vaultKey === 'string' &&
    Array.isArray(record.notes)
  );
};

/**
 * Persist the term index as JSON. The file lives in app storage, never in
 * the vault, so connecting a vault does not write into the user's notes.
 */
export function createJsonIndexStore(io: IndexIo): IndexStore {
  return {
    async load(vaultKey) {
      const raw = await io.read();
      if (!raw) {
        return null;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!isSearchIndex(parsed) || parsed.vaultKey !== vaultKey) {
          return null;
        }
        return parsed;
      } catch {
        return null;
      }
    },
    async save(index) {
      await io.write(JSON.stringify(index));
    },
    async clear() {
      await io.remove();
    },
  };
}

export function memoryIndexStore(): IndexStore {
  let raw: string | null = null;
  return createJsonIndexStore({
    read: async () => raw,
    write: async json => {
      raw = json;
    },
    remove: async () => {
      raw = null;
    },
  });
}
