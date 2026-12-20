export const CORPUS_SOURCES = ['github', 'reddit'] as const;
export type CorpusSource = (typeof CORPUS_SOURCES)[number];

export function isCorpusSource(value: string): value is CorpusSource {
  return (CORPUS_SOURCES as readonly string[]).includes(value);
}
