import fs from 'fs';
import os from 'os';
import path from 'path';

import {READ_NOTE_MAX_CHARS} from '../limits';
import {memoryIndexStore} from '../jsonIndexStore';
import {
  enqueueIndexOp,
  getVaultSession,
  setVaultSession,
} from '../vaultSession';
import type {VaultDirEntry, VaultRead} from '../types';
import {runListNotes, runReadNote, runSearchVault} from '../vaultTools';
import {createNodeVaultPort} from './nodeVaultPort';

const FIXTURE = path.resolve(__dirname, '..', '__fixtures__', 'sample-vault');

const useVault = (root: string) => {
  setVaultSession({
    root,
    port: createNodeVaultPort(root),
    indexStore: memoryIndexStore(),
    vaultKey: 'fixture',
    generation: 0,
    onLapsed: () => {},
  });
};

describe('vault tools on the fixture vault', () => {
  beforeEach(() => {
    useVault(FIXTURE);
  });

  it('lists markdown notes and skips hidden, trash, and non-notes', async () => {
    const listed = await runListNotes({});
    expect(listed.ok).toBe(true);
    if (!listed.ok) {
      return;
    }
    expect(listed.summary).toContain('Welcome.md');
    expect(listed.summary).toContain('Projects/Launch.md');
    expect(listed.summary).toContain('Projects/Nested/Deep Note.md');
    expect(listed.summary).toContain('Daily/2026-01-02.md');
    expect(listed.summary).not.toContain('.obsidian');
    expect(listed.summary).not.toContain('.trash');
    expect(listed.summary).not.toContain('.hidden');
    expect(listed.summary).not.toContain('.draft');
    expect(listed.summary).not.toContain('photo.png');
    expect(listed.summary).not.toContain('Readme.txt');
    expect(listed.summary).not.toContain('Old.md');
  });

  it('lists one folder and applies the path filter', async () => {
    const folder = await runListNotes({folder: 'Projects'});
    expect(folder.ok).toBe(true);
    if (!folder.ok) {
      return;
    }
    expect(folder.summary).toContain('Projects/Garden.md');
    expect(folder.summary).not.toContain('Daily/2026-01-02.md');
    expect(folder.summary).toContain('folder: Projects');

    const filtered = await runListNotes({folder: 'Projects', filter: 'garden'});
    expect(filtered.ok).toBe(true);
    if (!filtered.ok) {
      return;
    }
    expect(filtered.summary).toContain('Projects/Garden.md');
    expect(filtered.summary).not.toContain('Projects/Launch.md');
  });

  it('refuses paths that leave the vault or name ignored folders', async () => {
    for (const notePath of [
      '../secret.md',
      '/etc/passwd',
      'Projects/../../secret.md',
      '.obsidian/app.json',
      '.trash/Old.md',
      'Projects/.draft.md',
    ]) {
      const result = await runReadNote({path: notePath});
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.summary).not.toContain('path:');
        expect(result.summary.toLowerCase()).not.toContain('passwd');
      }
    }
    const missing = await runListNotes({folder: 'Does/Not/Exist'});
    expect(missing.ok).toBe(false);
  });

  it('cites the note path outside the fenced body and truncates long notes', async () => {
    const tricky = await runReadNote({path: 'Projects/Tricky.md'});
    expect(tricky.ok).toBe(true);
    if (!tricky.ok) {
      return;
    }
    const begin = tricky.summary.indexOf('BEGIN VAULT NOTE');
    expect(tricky.summary.indexOf('path: Projects/Tricky.md')).toBeLessThan(
      begin,
    );
    expect(tricky.summary).toContain('tomato count is 12');

    const longNote = await runReadNote({path: 'Reference/Long Note.md'});
    expect(longNote.ok).toBe(true);
    if (!longNote.ok) {
      return;
    }
    expect(longNote.summary).toContain('path: Reference/Long Note.md');
    expect(longNote.summary).toContain('truncated: yes');
    expect(longNote.summary).toContain('START_OF_LONG_NOTE_SENTINEL');
    expect(longNote.summary).not.toContain('END_OF_LONG_NOTE_SENTINEL');
    expect(longNote.summary.length).toBeLessThan(READ_NOTE_MAX_CHARS + 800);
  });

  it('ranks the rocket note above a passing mention and cites both paths', async () => {
    const result = await runSearchVault({query: 'rocket'});
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const launch = result.summary.indexOf('Projects/Launch.md');
    const garden = result.summary.indexOf('Projects/Garden.md');
    expect(launch).toBeGreaterThanOrEqual(0);
    expect(garden).toBeGreaterThan(launch);
    expect(result.summary).not.toContain('Welcome.md');
    expect(result.summary).not.toContain(FIXTURE);
    expect(result.summary.startsWith('query: rocket')).toBe(true);

    const lantern = await runSearchVault({query: 'paper lantern'});
    expect(lantern.ok).toBe(true);
    if (lantern.ok) {
      expect(lantern.summary).toContain('Welcome.md');
    }
    const draft = await runSearchVault({query: 'draft'});
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      expect(draft.summary).toContain('Projects/Launch.md');
    }
  });

  it('does not follow a symlink out of the vault', async () => {
    const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vault-'));
    const outside = path.join(os.tmpdir(), `vault-outside-${Date.now()}.md`);
    await fs.promises.cp(FIXTURE, tmp, {recursive: true});
    await fs.promises.writeFile(outside, 'OUTSIDE SECRET should never be read');
    await fs.promises.symlink(outside, path.join(tmp, 'leak.md'));
    await fs.promises.symlink(os.tmpdir(), path.join(tmp, 'linked-out'));
    const hidden = path.join(tmp, 'hidden-real');
    await fs.promises.mkdir(hidden);
    await fs.promises.writeFile(
      path.join(hidden, 'Secret.md'),
      'TRASH SECRET should never be read',
    );
    await fs.promises.symlink(hidden, path.join(tmp, 'alias'));
    useVault(tmp);
    try {
      const listed = await runListNotes({});
      expect(listed.ok).toBe(true);
      if (listed.ok) {
        expect(listed.summary).not.toContain('leak.md');
        expect(listed.summary).not.toContain('linked-out');
        expect(listed.summary).not.toContain('OUTSIDE SECRET');
      }
      const read = await runReadNote({path: 'leak.md'});
      expect(read.ok).toBe(false);
      expect(read.summary).not.toContain('OUTSIDE SECRET');
      const throughLink = await runReadNote({path: 'alias/Secret.md'});
      expect(throughLink.ok).toBe(false);
      expect(throughLink.summary).not.toContain('TRASH SECRET');
      const listedAlias = await runListNotes({folder: 'alias'});
      expect(listedAlias.ok).toBe(false);
      expect(listedAlias.summary).not.toContain('TRASH SECRET');
      expect(getVaultSession().root).toBe(tmp);
    } finally {
      await fs.promises.rm(tmp, {recursive: true, force: true});
      await fs.promises.rm(outside, {force: true});
    }
  });

  it('says the vault is not connected when no folder is open', async () => {
    setVaultSession({
      ...getVaultSession(),
      root: null,
      generation: 1,
    });
    const result = await runListNotes({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.summary).toContain('Settings');
    }
  });

  it('stops a search when the caller aborts', async () => {
    const controller = new AbortController();
    let reads = 0;
    const entries: VaultDirEntry[] = ['One.md', 'Two.md', 'Three.md'].map(
      name => ({
        name,
        isDirectory: false,
        isSymlink: false,
        size: 12,
        mtimeMs: 1,
      }),
    );
    setVaultSession({
      root: FIXTURE,
      generation: 0,
      vaultKey: 'fixture',
      indexStore: memoryIndexStore(),
      onLapsed: () => {},
      port: {
        async list(): Promise<VaultDirEntry[]> {
          return entries;
        },
        async readText(): Promise<VaultRead> {
          reads += 1;
          controller.abort();
          return {text: 'rocket launch', size: 13, truncated: false};
        },
      },
    });
    const result = await runSearchVault({query: 'rocket'}, controller.signal);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.summary).toContain('cancelled');
    }
    expect(reads).toBe(1);
  });

  it('does not write the index after the vault is disconnected mid-search', async () => {
    let release: () => void = () => {};
    let entered: () => void = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const loading = new Promise<void>(resolve => {
      entered = resolve;
    });
    const saved: string[] = [];
    setVaultSession({
      root: FIXTURE,
      generation: 1,
      vaultKey: 'fixture',
      onLapsed: () => {},
      port: createNodeVaultPort(FIXTURE),
      indexStore: {
        async load() {
          entered();
          await gate;
          return {version: 1, vaultKey: 'fixture', notes: []};
        },
        async save(index) {
          saved.push(index.vaultKey);
        },
        async clear() {},
      },
    });
    const pending = runSearchVault({query: 'rocket'});
    await loading;
    setVaultSession({
      ...getVaultSession(),
      root: null,
      generation: 2,
      vaultKey: '',
    });
    await enqueueIndexOp(async () => {});
    release();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(saved).toEqual([]);
  });
});
