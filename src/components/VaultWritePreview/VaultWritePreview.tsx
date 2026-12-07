import React, {useSyncExternalStore} from 'react';
import {View} from 'react-native';
import {Button, Text} from 'react-native-paper';

import {
  cancelPreview,
  confirmPreview,
  getPreview,
  previewIdFromSummary,
  subscribePreviews,
} from '../../services/vault/writes/previewStore';

let previewVersion = 0;
const notify = () => {
  previewVersion += 1;
};

let hooked = false;
const ensureHook = () => {
  if (hooked) {
    return;
  }
  hooked = true;
  subscribePreviews(() => {
    notify();
  });
};

export const VaultWritePreview: React.FC<{summary: string}> = ({summary}) => {
  ensureHook();
  useSyncExternalStore(
    onStoreChange => subscribePreviews(onStoreChange),
    () => previewVersion,
    () => previewVersion,
  );
  const id = previewIdFromSummary(summary);
  const change = id ? getPreview(id) : undefined;
  if (!change) {
    return <Text>This vault preview is no longer available.</Text>;
  }
  return (
    <View testID={`vault-preview-${change.id}`}>
      <Text variant="titleSmall">{change.title}</Text>
      <Text>{change.summary}</Text>
      {change.message ? (
        <Text testID="vault-preview-message">{change.message}</Text>
      ) : null}
      {change.status === 'pending' ? (
        <View>
          <Button
            mode="contained"
            testID={`vault-confirm-${change.id}`}
            onPress={() => {
              confirmPreview(change.id).catch(() => {});
            }}>
            Confirm
          </Button>
          <Button
            mode="outlined"
            testID={`vault-cancel-${change.id}`}
            onPress={() => {
              cancelPreview(change.id).catch(() => {});
            }}>
            Cancel
          </Button>
        </View>
      ) : null}
    </View>
  );
};
