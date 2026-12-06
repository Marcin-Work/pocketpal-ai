import * as RNFS from '@dr.pogodin/react-native-fs';

import {createJsonIndexStore} from './jsonIndexStore';
import type {IndexStore} from './types';

/**
 * App sandbox, not the Obsidian folder. Disconnect deletes this file.
 * The index stores term counts, not full note text.
 */
export function createRnfsIndexStore(): IndexStore {
  const filePath = `${RNFS.DocumentDirectoryPath}/pocketpal-vault-index.json`;
  return createJsonIndexStore({
    read: async () => {
      const exists = await RNFS.exists(filePath);
      if (!exists) {
        return null;
      }
      return RNFS.readFile(filePath, 'utf8');
    },
    write: async json => {
      await RNFS.writeFile(filePath, json, 'utf8');
    },
    remove: async () => {
      const exists = await RNFS.exists(filePath);
      if (exists) {
        await RNFS.unlink(filePath);
      }
    },
  });
}
