/** Characters of a note returned to the model. */
export const READ_NOTE_MAX_CHARS = 12_000;

/** Characters of a note stored in the search index. */
export const INDEX_MAX_CHARS = 20_000;

/** Notes named in one list_notes result. */
export const LIST_NOTES_MAX = 200;

/** Markdown files visited while walking one vault. */
export const WALK_MAX = 8_000;

export const SEARCH_DEFAULT_LIMIT = 8;
export const SEARCH_MAX_LIMIT = 20;

export const SNIPPET_RADIUS = 90;

/** Bytes read from disk before the character cap is applied. */
export const readByteCap = (maxChars: number): number => maxChars * 4;
