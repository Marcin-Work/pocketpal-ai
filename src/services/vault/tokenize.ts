const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'for',
  'is',
  'it',
  'this',
  'that',
  'with',
  'as',
  'at',
  'by',
  'from',
  'be',
]);

/** Lowercase tokens. Drops one-character tokens and a small English stop list. */
export function tokenize(text: string): string[] {
  const parts = text.toLowerCase().split(/[^0-9a-z\u00c0-\u024f]+/i);
  const tokens: string[] = [];
  for (const part of parts) {
    if (part.length < 2 || part.length > 48) {
      continue;
    }
    if (STOPWORDS.has(part)) {
      continue;
    }
    tokens.push(part);
  }
  return tokens;
}
