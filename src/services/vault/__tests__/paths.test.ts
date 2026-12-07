import {confineRelativePath, joinVaultPath} from '../paths';

const ROOT = '/vault';

describe('vault path confinement', () => {
  it.each([
    ['', ''],
    ['.', ''],
    ['./Welcome.md', 'Welcome.md'],
    ['Projects/Launch.md', 'Projects/Launch.md'],
    ['Projects//Nested/Deep Note.md', 'Projects/Nested/Deep Note.md'],
    ['Projects/./Launch.md', 'Projects/Launch.md'],
  ])('allows %j as %j', (input, relativePath) => {
    expect(confineRelativePath(input)).toEqual({ok: true, relativePath});
    const joined = joinVaultPath(ROOT, input);
    expect(joined === ROOT || joined?.startsWith(`${ROOT}/`)).toBe(true);
  });

  it.each([
    ['../secret.md', 'escape'],
    ['Projects/../../secret.md', 'escape'],
    ['Projects/../Welcome.md', 'escape'],
    ['/etc/passwd', 'escape'],
    ['C:/Windows/note.md', 'escape'],
    ['..\\secret.md', 'escape'],
    ['Projects\\Launch.md', 'escape'],
    ['%2e%2e/secret.md', 'escape'],
    ['Projects/%2e%2e/secret.md', 'escape'],
    ['%2fetc/passwd', 'escape'],
    ['.obsidian/app.json', 'ignored'],
    ['.trash/Old.md', 'ignored'],
    ['.hidden.md', 'ignored'],
    ['Projects/.draft.md', 'ignored'],
    ['foo/\0bar.md', 'invalid'],
    ['%ZZ', 'invalid'],
  ])('rejects %j as %s', (input, reason) => {
    expect(confineRelativePath(input)).toEqual({ok: false, reason});
    expect(joinVaultPath(ROOT, input)).toBeNull();
  });

  it('does not treat a sibling of the root as inside it', () => {
    expect(joinVaultPath('/vault', 'note.md')).toBe('/vault/note.md');
    expect(joinVaultPath('/vault', 'note.md')?.startsWith('/vault-evil')).toBe(
      false,
    );
  });
});
