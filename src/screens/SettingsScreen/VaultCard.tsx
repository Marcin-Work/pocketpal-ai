import React, {useContext} from 'react';

import {observer} from 'mobx-react-lite';
import {Alert} from 'react-native';
import {Button, Card, Text} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {t} from '../../locales';
import {vaultStore} from '../../store';
import type {VaultConnectionStatus} from '../../store/VaultStore';
import {L10nContext} from '../../utils';
import {undoLastNow} from '../../services/vault/writes/previewStore';

import {createStyles} from './styles';

const statusLine = (
  status: VaultConnectionStatus,
  displayName: string,
  copy: {
    checking: string;
    disconnectedDescription: string;
    connected: string;
    lapsed: string;
    unsupported: string;
  },
): string => {
  switch (status) {
    case 'checking':
      return copy.checking;
    case 'disconnected':
      return copy.disconnectedDescription;
    case 'connected':
      return t(copy.connected, {name: displayName || 'Vault'});
    case 'lapsed':
      return copy.lapsed;
    case 'unsupported':
      return copy.unsupported;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
};

export const VaultCard: React.FC = observer(() => {
  const theme = useTheme();
  const styles = createStyles(theme);
  const l10n = useContext(L10nContext);
  const copy = l10n.settings.vault;
  const {status, displayName, busy, lastError} = vaultStore;
  const canChoose =
    status === 'disconnected' || status === 'connected' || status === 'lapsed';

  return (
    <Card elevation={0} style={styles.card} testID="vault-card">
      <Card.Title title={copy.title} />
      <Card.Content>
        <Text variant="bodyMedium" testID="vault-status">
          {statusLine(status, displayName, copy)}
        </Text>
        {lastError ? (
          <Text variant="bodySmall" testID="vault-error">
            {lastError}
          </Text>
        ) : null}
        {canChoose ? (
          <Button
            mode="contained"
            style={styles.settingItemContainer}
            disabled={busy}
            onPress={() => {
              vaultStore.chooseFolder().catch(() => {});
            }}
            testID="vault-choose-folder">
            {status === 'disconnected' ? copy.connect : copy.pickAgain}
          </Button>
        ) : null}
        {status === 'connected' ? (
          <Button
            mode="text"
            testID="vault-undo-last"
            onPress={() => {
              Alert.alert(
                'Undo the last vault change?',
                'This restores the previous text from the copy kept outside the vault.',
                [
                  {text: 'Cancel', style: 'cancel'},
                  {
                    text: 'Undo',
                    onPress: () => {
                      undoLastNow().catch(() => {});
                    },
                  },
                ],
              );
            }}>
            Undo last change
          </Button>
        ) : null}
        {status === 'connected' || status === 'lapsed' ? (
          <Button
            mode="outlined"
            disabled={busy}
            onPress={() => {
              vaultStore.disconnect().catch(() => {});
            }}
            testID="vault-disconnect">
            {copy.disconnect}
          </Button>
        ) : null}
      </Card.Content>
    </Card>
  );
});
