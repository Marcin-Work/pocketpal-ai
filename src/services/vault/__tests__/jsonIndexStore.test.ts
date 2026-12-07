import {createJsonIndexStore} from '../jsonIndexStore';
import type {SearchIndex} from '../types';

describe('json index store', () => {
  const index: SearchIndex = {
    version: 1,
    vaultKey: 'vault-key',
    notes: [],
  };

  it('round-trips, ignores a bad payload, and clears', async () => {
    let raw: string | null = null;
    const store = createJsonIndexStore({
      read: async () => raw,
      write: async json => {
        raw = json;
      },
      remove: async () => {
        raw = null;
      },
    });
    expect(await store.load('vault-key')).toBeNull();
    await store.save(index);
    expect(await store.load('vault-key')).toEqual(index);
    expect(await store.load('other')).toBeNull();

    raw = 'not json';
    expect(await store.load('vault-key')).toBeNull();
    raw = JSON.stringify({version: 2, vaultKey: 'vault-key', notes: []});
    expect(await store.load('vault-key')).toBeNull();

    raw = JSON.stringify(index);
    await store.clear();
    expect(raw).toBeNull();
  });
});
