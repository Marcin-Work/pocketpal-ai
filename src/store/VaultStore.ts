import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {makeAutoObservable, runInAction} from 'mobx';

import NativeVaultAccess from '../specs/NativeVaultAccess';
import {createNativeVaultPort} from '../services/vault/nativePort';
import {createRnfsIndexStore} from '../services/vault/rnfsIndexStore';
import {enqueueIndexOp, setVaultSession} from '../services/vault/vaultSession';
import {createRnfsUndoJournal} from '../services/vault/writes/rnfsJournal';
import {setUndoJournal} from '../services/vault/writes/previewStore';
import {vaultKeyFromBookmark} from '../services/vault/vaultKey';
import type {IndexStore} from '../services/vault/types';

export const VAULT_BOOKMARK_KEY = 'VaultStore.bookmark';
export const VAULT_DISPLAY_NAME_KEY = 'VaultStore.displayName';

export type VaultConnectionStatus =
  | 'checking'
  | 'disconnected'
  | 'connected'
  | 'lapsed'
  | 'unsupported';

const nativeCode = (error: unknown): string => {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as {code: unknown}).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
};

/**
 * The connected Obsidian folder. The bookmark is the source of truth and
 * stays out of the observable state. The search index lives in app storage.
 */
class VaultStore {
  status: VaultConnectionStatus = 'checking';
  displayName = '';
  busy = false;
  lastError: string | null = null;

  private bookmark = '';
  private rootPath = '';
  private generation = 0;
  private readonly indexStore: IndexStore = createRnfsIndexStore();
  private readonly port = createNativeVaultPort();

  constructor() {
    makeAutoObservable<
      VaultStore,
      'bookmark' | 'rootPath' | 'indexStore' | 'port' | 'generation'
    >(this, {
      bookmark: false,
      rootPath: false,
      indexStore: false,
      port: false,
      generation: false,
    });
    setUndoJournal(createRnfsUndoJournal());
    this.publishSession();
  }

  private publishSession(): void {
    setVaultSession({
      root: this.status === 'connected' ? this.rootPath || null : null,
      port: this.port,
      indexStore: this.indexStore,
      vaultKey: this.bookmark ? vaultKeyFromBookmark(this.bookmark) : '',
      generation: this.generation,
      onLapsed: () => {
        this.markLapsed();
      },
    });
  }

  private markLapsed(): void {
    this.generation += 1;
    runInAction(() => {
      this.status = 'lapsed';
      this.rootPath = '';
      this.lastError =
        'PocketPal can no longer read this folder. Pick it again.';
    });
    this.publishSession();
    enqueueIndexOp(() => this.indexStore.clear()).catch(() => {
      // The folder is already marked lapsed if the index file is missing.
    });
  }

  async hydrate(): Promise<void> {
    if (Platform.OS !== 'ios') {
      runInAction(() => {
        this.status = 'unsupported';
        this.displayName = '';
        this.rootPath = '';
      });
      this.publishSession();
      return;
    }
    const bookmark = await AsyncStorage.getItem(VAULT_BOOKMARK_KEY);
    const savedName =
      (await AsyncStorage.getItem(VAULT_DISPLAY_NAME_KEY)) ?? '';
    if (!bookmark) {
      runInAction(() => {
        this.bookmark = '';
        this.rootPath = '';
        this.displayName = '';
        this.status = 'disconnected';
        this.lastError = null;
      });
      this.publishSession();
      return;
    }
    try {
      const resolved = await NativeVaultAccess.resolveBookmark(bookmark);
      if (resolved.bookmark && resolved.bookmark !== bookmark) {
        await AsyncStorage.setItem(VAULT_BOOKMARK_KEY, resolved.bookmark);
      }
      runInAction(() => {
        this.bookmark = resolved.bookmark || bookmark;
        this.rootPath = resolved.path;
        this.displayName = resolved.displayName || savedName || 'Vault';
        this.status = 'connected';
        this.lastError = null;
      });
      this.publishSession();
    } catch {
      runInAction(() => {
        this.bookmark = bookmark;
        this.rootPath = '';
        this.displayName = savedName;
        this.status = 'lapsed';
      });
      this.publishSession();
    }
  }

  async chooseFolder(): Promise<void> {
    if (Platform.OS !== 'ios') {
      runInAction(() => {
        this.status = 'unsupported';
      });
      return;
    }
    if (this.busy) {
      return;
    }
    runInAction(() => {
      this.busy = true;
      this.lastError = null;
    });
    try {
      const picked = await NativeVaultAccess.pickFolder();
      const previousKey = this.bookmark
        ? vaultKeyFromBookmark(this.bookmark)
        : '';
      const nextKey = vaultKeyFromBookmark(picked.bookmark);
      if (previousKey && previousKey !== nextKey) {
        this.generation += 1;
        this.publishSession();
        await enqueueIndexOp(() => this.indexStore.clear());
      }
      await AsyncStorage.setItem(VAULT_BOOKMARK_KEY, picked.bookmark);
      await AsyncStorage.setItem(VAULT_DISPLAY_NAME_KEY, picked.displayName);
      runInAction(() => {
        this.bookmark = picked.bookmark;
        this.rootPath = picked.path;
        this.displayName = picked.displayName;
        this.status = 'connected';
        this.lastError = null;
      });
      this.publishSession();
    } catch (error) {
      if (nativeCode(error) !== 'cancelled') {
        runInAction(() => {
          this.lastError = 'Could not open that folder. Pick it again.';
        });
      }
    } finally {
      runInAction(() => {
        this.busy = false;
      });
    }
  }

  async disconnect(): Promise<void> {
    try {
      NativeVaultAccess.stopAccess();
    } catch {
      // The folder may already be released.
    }
    await AsyncStorage.multiRemove([
      VAULT_BOOKMARK_KEY,
      VAULT_DISPLAY_NAME_KEY,
    ]);
    this.generation += 1;
    runInAction(() => {
      this.bookmark = '';
      this.rootPath = '';
      this.displayName = '';
      this.lastError = null;
      this.status = Platform.OS === 'ios' ? 'disconnected' : 'unsupported';
    });
    this.publishSession();
    try {
      await enqueueIndexOp(() => this.indexStore.clear());
    } catch {
      // Disconnect still succeeds if the index file is already gone.
    }
  }
}

export const vaultStore = new VaultStore();
