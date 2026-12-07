import type {
  SystemPromptContext,
  TalentEngine,
  TalentExecuteContext,
  TalentResult,
  ToolDefinition,
} from './types';
import {vaultToolFragment} from '../vault/vaultPrompt';
import {getVaultSession} from '../vault/vaultSession';
import {
  planCreate,
  planDaily,
  planDelete,
  planEdit,
  planFrontmatter,
  planMove,
  planTask,
  resolveDate,
} from '../vault/writes/plan';
import type {EditRequest} from '../vault/writes/textEdits';
import {
  previewText,
  stageChange,
  stageUndo,
} from '../vault/writes/previewStore';
import type {PlannedChange} from '../vault/writes/model';

const NOT_CONNECTED =
  'The Obsidian vault is not connected. Ask the user to open Settings and choose the vault folder.';

const asString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const outcome = (value: PlannedChange | string): TalentResult => {
  if (typeof value === 'string') {
    return {type: 'error', summary: value, errorMessage: value};
  }
  stageChange(value);
  return {type: 'text', summary: previewText(value)};
};

const ready = (): {root: string} | TalentResult => {
  const root = getVaultSession().root;
  if (!root) {
    return {type: 'error', summary: NOT_CONNECTED, errorMessage: NOT_CONNECTED};
  }
  return {root};
};

const today = (): string => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

const editOps = [
  'append',
  'prepend',
  'insert_under_heading',
  'replace_heading',
  'find_replace',
] as const;

export class CreateNoteEngine implements TalentEngine {
  readonly name = 'create_note';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const path = asString(args.path);
    const content = typeof args.content === 'string' ? args.content : '';
    if (!path) {
      return outcome('create_note: path is required.');
    }
    return outcome(
      await planCreate(
        getVaultSession().port,
        session.root,
        path,
        content,
        asString(args.template),
      ),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'create_note',
      'Propose a new markdown note. Nothing is written until the user taps Confirm.',
      {
        path: {
          type: 'string',
          description: 'Vault-relative path ending in .md.',
        },
        content: {
          type: 'string',
          description: 'Note body. Optional when template is set.',
        },
        template: {
          type: 'string',
          description:
            'Optional template note name or path from the vault template folder.',
        },
      },
      ['path'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class EditNoteEngine implements TalentEngine {
  readonly name = 'edit_note';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const path = asString(args.path);
    const op = asString(args.op);
    if (!path || !editOps.includes(op as EditRequest['op'])) {
      return outcome('edit_note: path and a supported op are required.');
    }
    const request: EditRequest = {
      op: op as EditRequest['op'],
      content: typeof args.content === 'string' ? args.content : undefined,
      heading: asString(args.heading) || undefined,
      find: typeof args.find === 'string' ? args.find : undefined,
      replace: typeof args.replace === 'string' ? args.replace : undefined,
    };
    return outcome(
      await planEdit(getVaultSession().port, session.root, path, request),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'edit_note',
      'Propose a targeted edit: append, prepend, insert_under_heading, replace_heading, or find_replace. Not a whole-file rewrite. Nothing is written until the user taps Confirm.',
      {
        path: {type: 'string'},
        op: {type: 'string', enum: [...editOps]},
        content: {type: 'string'},
        heading: {type: 'string'},
        find: {type: 'string'},
        replace: {type: 'string'},
      },
      ['path', 'op'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class MoveNoteEngine implements TalentEngine {
  readonly name = 'move_note';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const from = asString(args.from);
    const to = asString(args.to);
    if (!from || !to) {
      return outcome('move_note: from and to are required.');
    }
    return outcome(
      await planMove(getVaultSession().port, session.root, from, to),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'move_note',
      'Propose moving or renaming a note or folder. Wikilinks and markdown links are updated in code. Nothing is moved until the user taps Confirm.',
      {from: {type: 'string'}, to: {type: 'string'}},
      ['from', 'to'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class UpdateFrontmatterEngine implements TalentEngine {
  readonly name = 'update_frontmatter';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const path = asString(args.path);
    const action = asString(args.action);
    const key = asString(args.key);
    if (!path || !action || !key) {
      return outcome('update_frontmatter: path, action, and key are required.');
    }
    if (!['set', 'remove', 'add_tag', 'remove_tag'].includes(action)) {
      return outcome(
        'update_frontmatter: action must be set, remove, add_tag, or remove_tag.',
      );
    }
    return outcome(
      await planFrontmatter(
        getVaultSession().port,
        session.root,
        path,
        action as 'set' | 'remove' | 'add_tag' | 'remove_tag',
        key,
        typeof args.value === 'string' ? args.value : undefined,
      ),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'update_frontmatter',
      'Propose a frontmatter or tag change. add_tag and remove_tag use key as the tag. Nothing is written until the user taps Confirm.',
      {
        path: {type: 'string'},
        action: {
          type: 'string',
          enum: ['set', 'remove', 'add_tag', 'remove_tag'],
        },
        key: {type: 'string'},
        value: {type: 'string'},
      },
      ['path', 'action', 'key'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class UpdateTaskEngine implements TalentEngine {
  readonly name = 'update_task';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const path = asString(args.path);
    const action = asString(args.action);
    const text = asString(args.text);
    if (!path || !action || !text) {
      return outcome('update_task: path, action, and text are required.');
    }
    if (!['add', 'complete', 'uncomplete', 'set_due'].includes(action)) {
      return outcome(
        'update_task: action must be add, complete, uncomplete, or set_due.',
      );
    }
    return outcome(
      await planTask(
        getVaultSession().port,
        session.root,
        path,
        action as 'add' | 'complete' | 'uncomplete' | 'set_due',
        text,
        asString(args.due) || undefined,
        today(),
      ),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'update_task',
      'Propose adding or changing a Markdown checkbox, including an Obsidian Tasks due date (📅 YYYY-MM-DD). Nothing is written until the user taps Confirm.',
      {
        path: {type: 'string'},
        action: {
          type: 'string',
          enum: ['add', 'complete', 'uncomplete', 'set_due'],
        },
        text: {
          type: 'string',
          description:
            'Task text to add, or text contained in the one task to change.',
        },
        due: {type: 'string', description: 'YYYY-MM-DD for add or set_due.'},
      },
      ['path', 'action', 'text'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class OpenDailyNoteEngine implements TalentEngine {
  readonly name = 'open_daily_note';

  async execute(
    args: Record<string, unknown>,
    _ctx?: TalentExecuteContext,
  ): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const date = resolveDate(asString(args.date) || undefined, new Date());
    if (!date) {
      return outcome('open_daily_note: date must be YYYY-MM-DD.');
    }
    const planned = await planDaily(
      getVaultSession().port,
      session.root,
      date,
      null,
    );
    if (typeof planned === 'string' && planned.includes('already exists')) {
      return {type: 'text', summary: planned};
    }
    return outcome(planned);
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'open_daily_note',
      "Open today's daily note, or a given date. Uses .obsidian/daily-notes.json for the folder, name format, and template. Creating a missing note waits for Confirm.",
      {
        date: {
          type: 'string',
          description: 'Optional YYYY-MM-DD. Omit for today.',
        },
      },
      [],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class CaptureToDailyEngine implements TalentEngine {
  readonly name = 'capture_to_daily';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const text = typeof args.text === 'string' ? args.text : '';
    if (!text.trim()) {
      return outcome('capture_to_daily: text is required.');
    }
    const date = resolveDate(asString(args.date) || undefined, new Date());
    if (!date) {
      return outcome('capture_to_daily: date must be YYYY-MM-DD.');
    }
    return outcome(
      await planDaily(getVaultSession().port, session.root, date, text),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'capture_to_daily',
      'Propose appending text to the daily note for today or a given date, creating the note from the vault template when needed. Nothing is written until the user taps Confirm.',
      {text: {type: 'string'}, date: {type: 'string'}},
      ['text'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class DeleteNoteEngine implements TalentEngine {
  readonly name = 'delete_note';

  async execute(args: Record<string, unknown>): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    const path = asString(args.path);
    if (!path) {
      return outcome('delete_note: path is required.');
    }
    return outcome(
      await planDelete(getVaultSession().port, session.root, path),
    );
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'delete_note',
      'Propose moving a note or folder to the vault .trash folder. It is not removed from the phone, and nothing moves until the user taps Confirm.',
      {path: {type: 'string'}},
      ['path'],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

export class UndoLastChangeEngine implements TalentEngine {
  readonly name = 'undo_last_change';

  async execute(): Promise<TalentResult> {
    const session = ready();
    if ('type' in session) {
      return session;
    }
    return outcome(await stageUndo());
  }

  toToolDefinition(): ToolDefinition {
    return tool(
      'undo_last_change',
      'Propose undoing the last confirmed vault change, using the copy kept outside the vault. Nothing is restored until the user taps Confirm.',
      {},
      [],
    );
  }

  systemPromptFragment(ctx: SystemPromptContext): string | null {
    return vaultToolFragment(ctx.activeTalents, this.name);
  }
}

const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
): ToolDefinition => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
    },
  },
});
