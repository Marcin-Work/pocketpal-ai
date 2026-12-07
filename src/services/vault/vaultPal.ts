import type {Pal} from '../../types/pal';
import {
  VAULT_PAL_NAME,
  VAULT_SYSTEM_PROMPT,
  VAULT_WRITE_TALENTS,
} from './vaultPrompt';

export const VAULT_SEEDED_KEY = 'PalStore.builtin.Vault.seeded';

export function createVaultPalData(): Omit<
  Pal,
  'id' | 'created_at' | 'updated_at'
> {
  return {
    type: 'local',
    name: VAULT_PAL_NAME,
    description:
      'Reads and edits your Obsidian vault on this phone. Changes wait for you to tap Confirm. Works best with Qwen 3.5 4B Q4_K_M.',
    systemPrompt: VAULT_SYSTEM_PROMPT,
    isSystemPromptChanged: false,
    useAIPrompt: false,
    parameters: {},
    parameterSchema: [],
    capabilities: {tools: true},
    color: ['#1B4332', '#D8F3DC'],
    source: 'local',
    pact: {
      talents: [
        {name: 'list_notes', necessity: 'required'},
        {name: 'read_note', necessity: 'required'},
        {name: 'search_vault', necessity: 'required'},
        ...VAULT_WRITE_TALENTS.map(name => ({
          name,
          necessity: 'required' as const,
        })),
      ],
    },
    greeting: {
      text: 'Ask about your notes. Connect the vault in Settings first, and load a tool-calling model such as Qwen 3.5 4B Q4_K_M.',
      suggestedPrompts: [
        'List the notes in this vault',
        'Search my notes for a checklist',
        "Add a task to today's daily note",
      ],
    },
  };
}

export const vaultPalMatches = (pal: {
  name?: string;
  source?: string;
}): boolean => pal.name === VAULT_PAL_NAME && pal.source === 'local';
