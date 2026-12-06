/** Stable id for the search index. Not a secret, and not the bookmark itself. */
export function vaultKeyFromBookmark(bookmark: string): string {
  let hash = 5381;
  for (let i = 0; i < bookmark.length; i++) {
    hash = (hash * 33 + bookmark.charCodeAt(i)) % 4294967296;
  }
  return `v1-${hash.toString(16)}`;
}
