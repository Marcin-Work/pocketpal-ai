export const mockVaultStore = {
  status: 'disconnected' as
    | 'checking'
    | 'disconnected'
    | 'connected'
    | 'lapsed'
    | 'unsupported',
  displayName: '',
  busy: false,
  lastError: null as string | null,
  hydrate: jest.fn(async () => {}),
  chooseFolder: jest.fn(async () => {}),
  disconnect: jest.fn(async () => {}),
};
