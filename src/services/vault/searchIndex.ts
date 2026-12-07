import {parseNote} from './frontmatter';
import {tokenize} from './tokenize';
import type {IndexedNote, NoteStat, SearchHit, SearchIndex} from './types';

const K1 = 1.2;
const B = 0.75;

const BOOST = {
  title: 4,
  tags: 3,
  frontmatter: 2,
  body: 1,
} as const;

const addTokens = (
  terms: Map<string, number>,
  text: string,
  boost: number,
): void => {
  for (const token of tokenize(text)) {
    terms.set(token, (terms.get(token) ?? 0) + boost);
  }
};

export function indexNoteText(file: NoteStat, text: string): IndexedNote {
  const parsed = parseNote(file.relativePath, text);
  const terms = new Map<string, number>();
  addTokens(terms, parsed.title, BOOST.title);
  addTokens(terms, parsed.tags.join(' '), BOOST.tags);
  addTokens(terms, parsed.frontmatterText, BOOST.frontmatter);
  addTokens(terms, parsed.body, BOOST.body);
  let weightedLength = 0;
  const record: Record<string, number> = {};
  for (const [term, weight] of terms) {
    record[term] = weight;
    weightedLength += weight;
  }
  return {
    relativePath: file.relativePath,
    size: file.size,
    mtimeMs: file.mtimeMs,
    weightedLength,
    terms: record,
  };
}

const averageLength = (notes: IndexedNote[]): number => {
  if (notes.length === 0) {
    return 1;
  }
  let sum = 0;
  for (const note of notes) {
    sum += note.weightedLength;
  }
  return sum / notes.length || 1;
};

/** Okapi BM25 over the weighted term bags. Higher score is a better match. */
export function scoreQuery(index: SearchIndex, query: string): SearchHit[] {
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0 || index.notes.length === 0) {
    return [];
  }
  const documentCount = index.notes.length;
  const avgdl = averageLength(index.notes);
  const documentFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const note of index.notes) {
      if (note.terms[term]) {
        count += 1;
      }
    }
    documentFrequency.set(term, count);
  }

  const hits: SearchHit[] = [];
  for (const note of index.notes) {
    let score = 0;
    for (const term of queryTerms) {
      const tf = note.terms[term] ?? 0;
      if (tf === 0) {
        continue;
      }
      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (documentCount - df + 0.5) / (df + 0.5));
      const denom = tf + K1 * (1 - B + B * (note.weightedLength / avgdl));
      score += idf * ((tf * (K1 + 1)) / denom);
    }
    if (score > 0) {
      hits.push({relativePath: note.relativePath, score});
    }
  }
  hits.sort(
    (a, b) => b.score - a.score || a.relativePath.localeCompare(b.relativePath),
  );
  return hits;
}

export interface SyncResult {
  index: SearchIndex;
  /** Relative paths whose bodies were read on this pass. */
  readPaths: string[];
}

/**
 * Rebuild the index from a fresh file listing. Unchanged size and mtime
 * keep the previous term bag, so a repeat search does not re-read those notes.
 * A different vaultKey drops the previous bags.
 */
export async function syncSearchIndex(
  previous: SearchIndex | null,
  vaultKey: string,
  files: NoteStat[],
  readText: (relativePath: string) => Promise<string>,
): Promise<SyncResult> {
  const reusable =
    previous && previous.version === 1 && previous.vaultKey === vaultKey
      ? new Map(previous.notes.map(note => [note.relativePath, note]))
      : new Map<string, IndexedNote>();
  const notes: IndexedNote[] = [];
  const readPaths: string[] = [];
  for (const file of files) {
    const prior = reusable.get(file.relativePath);
    if (prior && prior.size === file.size && prior.mtimeMs === file.mtimeMs) {
      notes.push(prior);
      continue;
    }
    readPaths.push(file.relativePath);
    const text = await readText(file.relativePath);
    notes.push(indexNoteText(file, text));
  }
  notes.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return {index: {version: 1, vaultKey, notes}, readPaths};
}
