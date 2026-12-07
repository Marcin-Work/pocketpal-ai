import fs from 'fs';
import os from 'os';
import path from 'path';

import {applyEdit} from '../writes/textEdits';
import {addTag, removeTag, setFrontmatterKey} from '../writes/frontmatterEdit';
import {
  addTask,
  completeTask,
  setTaskDue,
  uncompleteTask,
} from '../writes/tasks';
import {rewriteLinks} from '../writes/links';
import {
  dailyNotePath,
  formatDailyName,
  parseDailyNotesConfig,
} from '../writes/dailyNotes';
import {
  planCreate,
  planDaily,
  planDelete,
  planEdit,
  planMove,
  planTask,
} from '../writes/plan';
import {applyPlannedChange, memoryJournal} from '../writes/apply';
import {
  confirmPreview,
  setUndoJournal,
  stageChange,
  undoLastNow,
} from '../writes/previewStore';
import {setVaultSession} from '../vaultSession';
import {createNodeVaultPort} from './nodeVaultPort';

const writeFile = async (root: string, relative: string, text: string) => {
  const abs = path.join(root, relative);
  await fs.promises.mkdir(path.dirname(abs), {recursive: true});
  await fs.promises.writeFile(abs, text, 'utf8');
};

const readFile = (root: string, relative: string) =>
  fs.promises.readFile(path.join(root, relative), 'utf8');

describe('vault text edits', () => {
  const note = `---
status: draft
---
# Launch
Pack the rocket.

## Checklist
- buy tape
`;

  it('appends, prepends after frontmatter, and edits one heading', () => {
    expect(applyEdit(note, {op: 'append', content: 'Done.'})).toContain(
      'buy tape\nDone.',
    );
    const prepended = applyEdit(note, {op: 'prepend', content: 'Intro'});
    expect(prepended?.indexOf('Intro')).toBeGreaterThan(
      prepended?.indexOf('---') ?? 0,
    );
    expect(prepended?.indexOf('Intro')).toBeLessThan(
      prepended?.indexOf('# Launch') ?? 0,
    );
    const replaced = applyEdit(note, {
      op: 'replace_heading',
      heading: 'Checklist',
      content: '- buy string',
    });
    expect(replaced).toContain('- buy string');
    expect(replaced).not.toContain('- buy tape');
    expect(replaced).toContain('Pack the rocket.');
    expect(
      applyEdit(note, {op: 'find_replace', find: 'rocket', replace: 'boat'}),
    ).toContain('Pack the boat.');
    expect(
      applyEdit(note, {op: 'find_replace', find: 'missing', replace: 'x'}),
    ).toBeNull();
  });

  it('adds and removes tags and scalar frontmatter', () => {
    const tagged = addTag(note, 'rocket');
    expect(tagged).toContain('tags: [rocket]');
    expect(removeTag(tagged ?? '', 'rocket')).toContain('tags: []');
    expect(setFrontmatterKey(note, 'status', 'ready')).toContain(
      'status: ready',
    );
    expect(setFrontmatterKey(note, 'owner', 'Ada')).toContain('owner: Ada');
  });

  it('edits Obsidian task checkboxes and due dates', () => {
    const added = addTask('Notes\n', 'Pack tape', '2026-12-20');
    expect(added).toContain('- [ ] Pack tape 📅 2026-12-20');
    const done = completeTask(added ?? '', 'Pack tape', '2026-12-07');
    expect(done).toContain('[x] Pack tape 📅 2026-12-20 ✅ 2026-12-07');
    const rescheduled = setTaskDue(done ?? '', 'Pack tape', '2026-12-21');
    expect(rescheduled).toContain('📅 2026-12-21');
    expect(uncompleteTask(rescheduled ?? '', 'Pack tape')).toContain(
      '[ ] Pack tape',
    );
    expect(
      completeTask(
        `${added}\n- [ ] Pack tape again\n`,
        'Pack tape',
        '2026-12-07',
      ),
    ).toBeNull();
  });

  it('rewrites wikilinks and markdown links, including a unique basename', () => {
    const text =
      'See [[Projects/Launch]], [[Launch|go]], and [doc](Projects/Launch.md#pack).';
    const next = rewriteLinks(
      text,
      {from: 'Projects/Launch.md', to: 'Archive/Liftoff.md', file: true},
      true,
    );
    expect(next).toContain('[[Archive/Liftoff]]');
    expect(next).toContain('[[Archive/Liftoff|go]]');
    expect(next).toContain('(Archive/Liftoff.md#pack)');
    expect(next).not.toContain('Projects/Launch');
  });

  it('keeps a bare basename link when that name is not unique', () => {
    const next = rewriteLinks(
      '[[Launch]]',
      {from: 'Projects/Launch.md', to: 'Archive/Liftoff.md', file: true},
      false,
    );
    expect(next).toBe('[[Launch]]');
  });

  it('rewrites every link under a renamed folder', () => {
    const next = rewriteLinks(
      '[[Projects/Launch]] and [a](Projects/Garden.md)',
      {from: 'Projects', to: 'Work', file: false},
      false,
    );
    expect(next).toContain('[[Work/Launch]]');
    expect(next).toContain('(Work/Garden.md)');
  });

  it('formats a daily note from the vault config', () => {
    const config = parseDailyNotesConfig(
      '{"format":"YYYY-MM-DD","folder":"Daily","template":"Templates/Daily"}',
    );
    const date = new Date(Date.UTC(2026, 11, 7));
    expect(formatDailyName(config.format, date)).toBe('2026-12-07');
    expect(dailyNotePath(config, date)).toBe('Daily/2026-12-07.md');
  });
});

describe('vault writes on disk', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vault-write-'));
    await writeFile(root, 'Projects/Launch.md', '# Launch\nPack the rocket.\n');
    await writeFile(
      root,
      'Projects/Garden.md',
      '# Garden\nSee [[Launch]] and [[Projects/Launch]].\n',
    );
    await writeFile(root, 'Other.md', 'Read [doc](Projects/Launch.md).\n');
    await writeFile(
      root,
      '.obsidian/daily-notes.json',
      '{"format":"YYYY-MM-DD","folder":"Daily","template":"Templates/Daily"}\n',
    );
    await writeFile(root, 'Templates/Daily.md', '# {{title}}\n');
    setUndoJournal(memoryJournal());
    setVaultSession({
      root,
      port: createNodeVaultPort(root),
      indexStore: {
        async load() {
          return null;
        },
        async save() {},
        async clear() {},
      },
      vaultKey: 'test',
      generation: 1,
      onLapsed: () => {},
    });
  });

  afterEach(async () => {
    await fs.promises.rm(root, {recursive: true, force: true});
  });

  const port = () => createNodeVaultPort(root);

  it('confirms a create, then undoes it', async () => {
    const planned = await planCreate(
      port(),
      root,
      'Notes/New.md',
      'Hello vault',
    );
    expect(typeof planned).not.toBe('string');
    if (typeof planned === 'string') {
      return;
    }
    stageChange(planned);
    await expect(readFile(root, 'Notes/New.md')).rejects.toThrow();
    expect(await confirmPreview(planned.id)).toBe('Saved.');
    expect(await readFile(root, 'Notes/New.md')).toContain('Hello vault');
    expect(await undoLastNow()).toBe('Saved.');
    await expect(readFile(root, 'Notes/New.md')).rejects.toThrow();
  });

  it('refuses an edit when the note changed after it was read', async () => {
    const planned = await planEdit(port(), root, 'Projects/Launch.md', {
      op: 'append',
      content: 'More.',
    });
    if (typeof planned === 'string') {
      throw new Error(planned);
    }
    await writeFile(
      root,
      'Projects/Launch.md',
      '# Launch\nSomeone else edited this.\n',
    );
    const journal = memoryJournal();
    const result = await applyPlannedChange(port(), root, planned, journal);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('changed on disk');
    }
    expect(await readFile(root, 'Projects/Launch.md')).toContain(
      'Someone else',
    );
    expect(await readFile(root, 'Projects/Launch.md')).not.toContain('More.');
  });

  it('moves a note and rewrites wikilinks and markdown links', async () => {
    const planned = await planMove(
      port(),
      root,
      'Projects/Launch.md',
      'Archive/Liftoff.md',
    );
    if (typeof planned === 'string') {
      throw new Error(planned);
    }
    const journal = memoryJournal();
    const result = await applyPlannedChange(port(), root, planned, journal);
    expect(result.ok).toBe(true);
    expect(await readFile(root, 'Archive/Liftoff.md')).toContain(
      'Pack the rocket',
    );
    await expect(readFile(root, 'Projects/Launch.md')).rejects.toThrow();
    expect(await readFile(root, 'Projects/Garden.md')).toContain(
      '[[Archive/Liftoff]]',
    );
    expect(await readFile(root, 'Projects/Garden.md')).not.toContain(
      '[[Projects/Launch]]',
    );
    expect(await readFile(root, 'Other.md')).toContain('(Archive/Liftoff.md)');
  });

  it('moves a deleted note into .trash only', async () => {
    const planned = await planDelete(port(), root, 'Other.md');
    if (typeof planned === 'string') {
      throw new Error(planned);
    }
    expect(planned.summary).toContain('.trash/');
    const journal = memoryJournal();
    expect((await applyPlannedChange(port(), root, planned, journal)).ok).toBe(
      true,
    );
    await expect(readFile(root, 'Other.md')).rejects.toThrow();
    expect(await readFile(root, '.trash/Other.md')).toContain(
      'Projects/Launch.md',
    );
  });

  it('creates a daily note from the vault template and can capture into it', async () => {
    const date = new Date(Date.UTC(2026, 11, 7));
    const created = await planDaily(port(), root, date, null);
    if (typeof created === 'string') {
      throw new Error(created);
    }
    const journal = memoryJournal();
    expect((await applyPlannedChange(port(), root, created, journal)).ok).toBe(
      true,
    );
    expect(await readFile(root, 'Daily/2026-12-07.md')).toContain(
      '# 2026-12-07',
    );
    const captured = await planDaily(port(), root, date, 'Buy tape');
    if (typeof captured === 'string') {
      throw new Error(captured);
    }
    expect((await applyPlannedChange(port(), root, captured, journal)).ok).toBe(
      true,
    );
    expect(await readFile(root, 'Daily/2026-12-07.md')).toContain('Buy tape');
  });

  it('adds and completes a task without rewriting the rest of the note', async () => {
    const added = await planTask(
      port(),
      root,
      'Projects/Launch.md',
      'add',
      'Buy tape',
      '2026-12-20',
      '2026-12-07',
    );
    if (typeof added === 'string') {
      throw new Error(added);
    }
    const journal = memoryJournal();
    expect((await applyPlannedChange(port(), root, added, journal)).ok).toBe(
      true,
    );
    const done = await planTask(
      port(),
      root,
      'Projects/Launch.md',
      'complete',
      'Buy tape',
      undefined,
      '2026-12-07',
    );
    if (typeof done === 'string') {
      throw new Error(done);
    }
    expect((await applyPlannedChange(port(), root, done, journal)).ok).toBe(
      true,
    );
    const text = await readFile(root, 'Projects/Launch.md');
    expect(text).toContain('Pack the rocket');
    expect(text).toContain('[x] Buy tape 📅 2026-12-20 ✅ 2026-12-07');
  });
});
