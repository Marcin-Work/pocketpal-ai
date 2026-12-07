import {memoryIndexStore} from '../jsonIndexStore';
import {indexNoteText, scoreQuery, syncSearchIndex} from '../searchIndex';
import {tokenize} from '../tokenize';
import type {NoteStat, SearchIndex} from '../types';

const file = (relativePath: string): NoteStat => ({
  relativePath,
  size: 10,
  mtimeMs: 1,
});

describe('vault search ranking', () => {
  it('ranks a title match above a single body mention', () => {
    const index: SearchIndex = {
      version: 1,
      vaultKey: 'k',
      notes: [
        indexNoteText(
          file('Projects/Garden.md'),
          '# Garden\n\nA rocket is mentioned once.',
        ),
        indexNoteText(file('Projects/Launch.md'), '# rocket\n\nA short note.'),
      ],
    };
    const hits = scoreQuery(index, 'rocket');
    expect(hits.map(hit => hit.relativePath)).toEqual([
      'Projects/Launch.md',
      'Projects/Garden.md',
    ]);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it('ranks a tag match above a single body mention', () => {
    const index: SearchIndex = {
      version: 1,
      vaultKey: 'k',
      notes: [
        indexNoteText(
          file('Projects/Garden.md'),
          '# Garden\n\nThe checklist word appears once.',
        ),
        indexNoteText(
          file('Projects/Launch.md'),
          '---\ntags: [checklist]\n---\n# Launch\n',
        ),
      ],
    };
    const hits = scoreQuery(index, 'checklist');
    expect(hits[0].relativePath).toBe('Projects/Launch.md');
  });

  it('keeps Cyrillic, Arabic, and Chinese words as search terms', () => {
    expect(tokenize('проект')).toEqual(['проект']);
    expect(tokenize('مشروع')).toEqual(['مشروع']);
    expect(tokenize('项目')).toEqual(['项目']);
    const index: SearchIndex = {
      version: 1,
      vaultKey: 'k',
      notes: [
        indexNoteText(file('Cyrillic.md'), '# проект\n\nЗаметки о запуске.'),
        indexNoteText(file('Arabic.md'), '# عنوان\n\nهذا مشروع صغير.'),
        indexNoteText(file('Han.md'), '# 项目\n\n这是笔记。'),
        indexNoteText(file('English.md'), '# Other\n\nNothing here.'),
      ],
    };
    expect(scoreQuery(index, 'проект')[0].relativePath).toBe('Cyrillic.md');
    expect(scoreQuery(index, 'مشروع')[0].relativePath).toBe('Arabic.md');
    expect(scoreQuery(index, '项目')[0].relativePath).toBe('Han.md');
  });

  it('finds a frontmatter value and ignores stopwords', () => {
    const index: SearchIndex = {
      version: 1,
      vaultKey: 'k',
      notes: [
        indexNoteText(
          file('Projects/Launch.md'),
          '---\nstatus: draft\n---\n# Launch\n',
        ),
      ],
    };
    expect(scoreQuery(index, 'draft')[0].relativePath).toBe(
      'Projects/Launch.md',
    );
    expect(scoreQuery(index, 'the')).toEqual([]);
  });

  it('re-reads only notes whose size or mtime changed, and drops deleted notes', async () => {
    const files = [file('A.md'), file('B.md')];
    const readText = jest.fn(async (relativePath: string) =>
      relativePath === 'A.md' ? 'rocket launch' : 'garden tomatoes',
    );
    const first = await syncSearchIndex(null, 'k', files, readText);
    expect(first.readPaths.sort()).toEqual(['A.md', 'B.md']);

    readText.mockClear();
    const second = await syncSearchIndex(first.index, 'k', files, readText);
    expect(second.readPaths).toEqual([]);
    expect(readText).not.toHaveBeenCalled();

    const changed = [{...files[0], size: 11, mtimeMs: 2}, files[1]];
    const third = await syncSearchIndex(second.index, 'k', changed, readText);
    expect(third.readPaths).toEqual(['A.md']);

    const dropped = await syncSearchIndex(
      third.index,
      'k',
      [files[1]],
      readText,
    );
    expect(dropped.index.notes.map(note => note.relativePath)).toEqual([
      'B.md',
    ]);

    readText.mockClear();
    const otherVault = await syncSearchIndex(
      dropped.index,
      'other',
      files,
      readText,
    );
    expect(otherVault.readPaths.sort()).toEqual(['A.md', 'B.md']);
  });

  it('keeps the index only for the vault key that wrote it', async () => {
    const store = memoryIndexStore();
    const index: SearchIndex = {version: 1, vaultKey: 'one', notes: []};
    await store.save(index);
    expect(await store.load('one')).toEqual(index);
    expect(await store.load('two')).toBeNull();
    await store.save({version: 1, vaultKey: 'one', notes: []});
    expect(await store.load('nope')).toBeNull();

    const broken = memoryIndexStore();
    await broken.save(index);
    const io = broken as unknown as {load: (key: string) => Promise<unknown>};
    expect(await io.load('one')).not.toBeNull();
  });
});
