import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import NativeVaultAccess from '../../specs/NativeVaultAccess';

jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    multiRemove: jest.fn(async (keys: string[]) => {
      keys.forEach(key => values.delete(key));
    }),
    clear: jest.fn(async () => {
      values.clear();
    }),
  };
});
import {getVaultSession} from '../../services/vault/vaultSession';
import {
  VAULT_BOOKMARK_KEY,
  VAULT_DISPLAY_NAME_KEY,
  vaultStore,
} from '../VaultStore';

const native = NativeVaultAccess as unknown as {
  pickFolder: jest.Mock;
  resolveBookmark: jest.Mock;
  stopAccess: jest.Mock;
};

const folder = {
  bookmark: 'bookmark-1',
  displayName: 'Notes',
  path: '/tmp/vault',
  stale: false,
};

describe('VaultStore', () => {
  const originalOS = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'ios';
    native.pickFolder.mockReset();
    native.resolveBookmark.mockReset();
    native.stopAccess.mockReset();
    await AsyncStorage.clear();
    await vaultStore.hydrate();
  });

  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('starts disconnected when nothing has been saved', () => {
    expect(vaultStore.status).toBe('disconnected');
    expect(vaultStore.displayName).toBe('');
    expect(getVaultSession().root).toBeNull();
  });

  it('stores the bookmark and opens the folder the user picked', async () => {
    native.pickFolder.mockResolvedValue(folder);
    await vaultStore.chooseFolder();
    expect(vaultStore.status).toBe('connected');
    expect(vaultStore.displayName).toBe('Notes');
    expect(await AsyncStorage.getItem(VAULT_BOOKMARK_KEY)).toBe('bookmark-1');
    expect(getVaultSession().root).toBe('/tmp/vault');
    expect(vaultStore.busy).toBe(false);
  });

  it('keeps the previous state when the picker is cancelled', async () => {
    native.pickFolder.mockRejectedValue(
      Object.assign(new Error('cancel'), {code: 'cancelled'}),
    );
    await vaultStore.chooseFolder();
    expect(vaultStore.status).toBe('disconnected');
    expect(vaultStore.lastError).toBeNull();
  });

  it('reports a lapsed bookmark and keeps the folder name', async () => {
    await AsyncStorage.setItem(VAULT_BOOKMARK_KEY, 'old');
    await AsyncStorage.setItem(VAULT_DISPLAY_NAME_KEY, 'Notes');
    native.resolveBookmark.mockRejectedValue(
      Object.assign(new Error('gone'), {code: 'lapsed'}),
    );
    await vaultStore.hydrate();
    expect(vaultStore.status).toBe('lapsed');
    expect(vaultStore.displayName).toBe('Notes');
    expect(getVaultSession().root).toBeNull();
  });

  it('saves a refreshed bookmark when the system marks it stale', async () => {
    await AsyncStorage.setItem(VAULT_BOOKMARK_KEY, 'old');
    native.resolveBookmark.mockResolvedValue({
      ...folder,
      bookmark: 'fresh',
      stale: true,
    });
    await vaultStore.hydrate();
    expect(vaultStore.status).toBe('connected');
    expect(await AsyncStorage.getItem(VAULT_BOOKMARK_KEY)).toBe('fresh');
  });

  it('disconnects, releases access, and deletes the saved bookmark', async () => {
    native.pickFolder.mockResolvedValue(folder);
    await vaultStore.chooseFolder();
    await vaultStore.disconnect();
    expect(native.stopAccess).toHaveBeenCalled();
    expect(vaultStore.status).toBe('disconnected');
    expect(await AsyncStorage.getItem(VAULT_BOOKMARK_KEY)).toBeNull();
    expect(getVaultSession().root).toBeNull();
  });

  it('marks a lost folder when a tool reports the access lapsed', async () => {
    native.pickFolder.mockResolvedValue(folder);
    await vaultStore.chooseFolder();
    getVaultSession().onLapsed();
    expect(vaultStore.status).toBe('lapsed');
    expect(getVaultSession().root).toBeNull();
  });

  it('does not offer a folder grant on Android', async () => {
    Platform.OS = 'android';
    await vaultStore.hydrate();
    expect(vaultStore.status).toBe('unsupported');
    expect(native.resolveBookmark).not.toHaveBeenCalled();
    await vaultStore.chooseFolder();
    expect(native.pickFolder).not.toHaveBeenCalled();
  });
});
