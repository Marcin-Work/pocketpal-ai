import {applyPlannedChange, type UndoJournal} from './apply';
import {memoryJournal} from './apply';
import {planUndo} from './plan';
import type {PlannedChange} from './model';
import {getVaultSession} from '../vaultSession';

let journal: UndoJournal = memoryJournal();
const previews = new Map<string, PlannedChange>();
const listeners = new Set<() => void>();

export function setUndoJournal(next: UndoJournal): void {
  journal = next;
}

export function subscribePreviews(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const emit = (): void => {
  listeners.forEach(listener => listener());
};

export function stageChange(change: PlannedChange): PlannedChange {
  previews.set(change.id, change);
  emit();
  return change;
}

export function getPreview(id: string): PlannedChange | undefined {
  return previews.get(id);
}

export function previewText(change: PlannedChange): string {
  return [
    `vault-preview-id: ${change.id}`,
    'NOT SAVED. The user must tap Confirm. Do not say this change is done.',
    change.summary,
  ].join('\n');
}

export function previewIdFromSummary(summary: string): string | null {
  const match = /^vault-preview-id:\s*(\S+)/m.exec(summary);
  return match ? match[1] : null;
}

export async function confirmPreview(id: string): Promise<string> {
  const change = previews.get(id);
  if (!change || change.status !== 'pending') {
    return 'That preview is no longer waiting.';
  }
  const session = getVaultSession();
  if (!session.root) {
    change.status = 'error';
    change.message = 'The vault is not connected.';
    emit();
    return change.message;
  }
  const result = await applyPlannedChange(
    session.port,
    session.root,
    change,
    journal,
  );
  change.status = result.ok
    ? 'applied'
    : result.message.includes('changed on disk')
      ? 'conflict'
      : 'error';
  change.message = result.ok ? 'Saved.' : result.message;
  emit();
  return change.message;
}

export async function cancelPreview(id: string): Promise<void> {
  const change = previews.get(id);
  if (!change || change.status !== 'pending') {
    return;
  }
  change.status = 'cancelled';
  change.message = 'Cancelled. Nothing was written.';
  emit();
}

export async function stageUndo(): Promise<PlannedChange | string> {
  const entries = await journal.load();
  const last = entries[entries.length - 1];
  if (!last) {
    return 'There is no vault change to undo.';
  }
  return stageChange(planUndo(last));
}

export async function undoLastNow(): Promise<string> {
  const staged = await stageUndo();
  if (typeof staged === 'string') {
    return staged;
  }
  return confirmPreview(staged.id);
}
