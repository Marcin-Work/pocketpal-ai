import {collectSystemPromptFragments} from '..';
import type {SystemPromptContext} from '../types';
import {memoryIndexStore} from '../../vault/jsonIndexStore';
import {setVaultSession} from '../../vault/vaultSession';
import {ListNotesEngine, SearchVaultEngine} from '../vaultEngines';

const ctx: Omit<SystemPromptContext, 'activeTalents'> = {
  now: new Date('2026-12-06T00:00:00Z'),
  maxToolTurns: 5,
};

describe('vault talent engines', () => {
  const list = new ListNotesEngine();
  const search = new SearchVaultEngine();

  beforeEach(() => {
    setVaultSession({
      root: null,
      port: {
        async list() {
          return [];
        },
        async readText() {
          return {text: '', size: 0, truncated: false};
        },
      },
      indexStore: memoryIndexStore(),
      vaultKey: '',
      generation: 0,
      onLapsed: () => {},
    });
  });

  it('exposes the tool name the agent loop dispatches on', () => {
    expect(list.toToolDefinition().function.name).toBe(list.name);
    expect(search.toToolDefinition().function.name).toBe('search_vault');
    expect(
      list.toToolDefinition().function.parameters.required,
    ).toBeUndefined();
    expect(search.toToolDefinition().function.parameters.required).toContain(
      'query',
    );
  });

  it('returns a not-connected error the model can relay', async () => {
    const result = await list.execute({});
    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.summary).toContain('list_notes');
      expect(result.summary).toContain('Settings');
    }
  });

  it('adds the vault instructions once, from the first enabled tool', () => {
    const all = collectSystemPromptFragments(
      ['list_notes', 'read_note', 'search_vault'],
      ctx,
    );
    expect(all).toHaveLength(1);
    expect(all[0]).toContain('list_notes');
    expect(all[0]).toContain('read_note');
    expect(all[0]).toContain('search_vault');
    expect(all[0]).toContain('read-only');

    const searchOnly = collectSystemPromptFragments(['search_vault'], ctx);
    expect(searchOnly).toHaveLength(1);
    expect(searchOnly[0]).toContain('search_vault');
    expect(searchOnly[0]).not.toContain('list_notes');
  });
});
