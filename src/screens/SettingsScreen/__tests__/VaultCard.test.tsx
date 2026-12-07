import React from 'react';

import {fireEvent, render} from '../../../../jest/test-utils';
import {mockVaultStore} from '../../../../__mocks__/stores/vaultStore';
import {VaultCard} from '../VaultCard';

describe('VaultCard', () => {
  beforeEach(() => {
    mockVaultStore.status = 'disconnected';
    mockVaultStore.displayName = '';
    mockVaultStore.busy = false;
    mockVaultStore.lastError = null;
    mockVaultStore.chooseFolder.mockClear();
    mockVaultStore.disconnect.mockClear();
  });

  it('asks for a folder when nothing is connected', () => {
    const {getByTestId, getByText} = render(<VaultCard />);
    expect(getByText(/Choose the Obsidian vault folder/)).toBeTruthy();
    fireEvent.press(getByTestId('vault-choose-folder'));
    expect(mockVaultStore.chooseFolder).toHaveBeenCalledTimes(1);
  });

  it('shows the connected vault and can disconnect or pick again', () => {
    mockVaultStore.status = 'connected';
    mockVaultStore.displayName = 'Notes';
    const {getByTestId, getByText} = render(<VaultCard />);
    expect(getByText('Connected to Notes')).toBeTruthy();
    fireEvent.press(getByTestId('vault-disconnect'));
    expect(mockVaultStore.disconnect).toHaveBeenCalledTimes(1);
    fireEvent.press(getByTestId('vault-choose-folder'));
    expect(getByText('Pick folder again')).toBeTruthy();
  });

  it('offers pick-again when access has lapsed', () => {
    mockVaultStore.status = 'lapsed';
    mockVaultStore.displayName = 'Notes';
    const {getByTestId, getByText} = render(<VaultCard />);
    expect(getByText(/no longer read this folder/)).toBeTruthy();
    expect(getByTestId('vault-choose-folder')).toBeTruthy();
    expect(getByTestId('vault-disconnect')).toBeTruthy();
  });

  it('explains that Android cannot grant the folder', () => {
    mockVaultStore.status = 'unsupported';
    const {getByText, queryByTestId} = render(<VaultCard />);
    expect(getByText(/available on iPhone/)).toBeTruthy();
    expect(queryByTestId('vault-choose-folder')).toBeNull();
  });
});
