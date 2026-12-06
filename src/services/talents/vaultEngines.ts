import type {
  SystemPromptContext,
  TalentEngine,
  TalentExecuteContext,
  TalentResult,
  ToolDefinition,
} from './types';
import {
  runListNotes,
  runReadNote,
  runSearchVault,
  type ToolOutcome,
} from '../vault/vaultTools';
import {vaultToolFragment} from '../vault/vaultPrompt';

const toTalent = (outcome: ToolOutcome): TalentResult => {
  if (outcome.ok) {
    return {type: 'text', summary: outcome.summary};
  }
  return {
    type: 'error',
    summary: outcome.summary,
    errorMessage: outcome.errorMessage,
  };
};

export class ListNotesEngine implements TalentEngine {
  readonly name = 'list_notes';
  readonly recommendedContextTokens = 400;

  async execute(
    args: Record<string, unknown>,
    ctx?: TalentExecuteContext,
  ): Promise<TalentResult> {
    return toTalent(await runListNotes(args, ctx?.signal));
  }

  toToolDefinition(): ToolDefinition {
    return {
      type: 'function',
      function: {
        name: 'list_notes',
        description:
          'List markdown notes in the connected Obsidian vault. Paths are relative to the vault root. Hidden folders, .obsidian, and .trash are omitted.',
        parameters: {
          type: 'object',
          properties: {
            folder: {
              type: 'string',
              description:
                'Folder relative to the vault root. Omit or pass an empty string for the whole vault.',
            },
            filter: {
              type: 'string',
              description:
                'Optional case-insensitive substring matched against each note path.',
            },
          },
        },
      },
    };
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class ReadNoteEngine implements TalentEngine {
  readonly name = 'read_note';
  readonly recommendedContextTokens = 1500;

  async execute(
    args: Record<string, unknown>,
    ctx?: TalentExecuteContext,
  ): Promise<TalentResult> {
    return toTalent(await runReadNote(args, ctx?.signal));
  }

  toToolDefinition(): ToolDefinition {
    return {
      type: 'function',
      function: {
        name: 'read_note',
        description:
          'Read one markdown note from the connected Obsidian vault. The result cites the note path and may be truncated.',
        parameters: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description:
                'Note path relative to the vault root, as returned by list_notes or search_vault.',
            },
          },
          required: ['path'],
        },
      },
    };
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class SearchVaultEngine implements TalentEngine {
  readonly name = 'search_vault';
  readonly recommendedContextTokens = 800;

  async execute(
    args: Record<string, unknown>,
    ctx?: TalentExecuteContext,
  ): Promise<TalentResult> {
    return toTalent(await runSearchVault(args, ctx?.signal));
  }

  toToolDefinition(): ToolDefinition {
    return {
      type: 'function',
      function: {
        name: 'search_vault',
        description:
          'Search the connected Obsidian vault by keyword across note titles, bodies, tags, and frontmatter. Results cite note paths, best match first.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Words to search for.',
            },
            limit: {
              type: 'number',
              description: 'Maximum notes to return. Defaults to 8.',
            },
          },
          required: ['query'],
        },
      },
    };
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}
