import {mapVaultNativeError} from '../nativePort';

describe('mapVaultNativeError', () => {
  it.each([
    ['lapsed', 'lapsed'],
    ['escape', 'escape'],
    ['not_found', 'not_found'],
    ['not_text', 'not_text'],
    ['anything-else', 'io'],
  ] as const)('maps %s to %s', (code, expected) => {
    const error = Object.assign(new Error('native'), {code});
    expect(mapVaultNativeError(error).code).toBe(expected);
  });

  it('does not copy a native message that might contain a path', () => {
    const error = Object.assign(new Error('/private/var/secret'), {
      code: 'io',
    });
    expect(mapVaultNativeError(error).message).not.toContain('/private');
  });
});
