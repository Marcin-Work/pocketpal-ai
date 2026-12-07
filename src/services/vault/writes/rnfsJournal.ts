import * as RNFS from '@dr.pogodin/react-native-fs';

import type {UndoJournal} from './apply';
import type {UndoEntry} from './model';

/** Prior note text lives in app storage, never inside the Obsidian vault. */
export function createRnfsUndoJournal(): UndoJournal {
  const filePath = `${RNFS.DocumentDirectoryPath}/pocketpal-vault-undo.json`;
  return {
    async load() {
      const exists = await RNFS.exists(filePath);
      if (!exists) {
        return [];
      }
      try {
        const parsed: unknown = JSON.parse(
          await RNFS.readFile(filePath, 'utf8'),
        );
        return Array.isArray(parsed) ? (parsed as UndoEntry[]) : [];
      } catch {
        return [];
      }
    },
    async save(entries) {
      await RNFS.writeFile(filePath, JSON.stringify(entries), 'utf8');
    },
  };
}
