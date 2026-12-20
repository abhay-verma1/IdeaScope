import type { GithubSearchSlice } from '@ideascope/shared';

const TOPIC_PATTERN = /^[a-z0-9][a-z0-9-]{0,49}$/;

/**
 * Builds a GitHub search string for one slice.
 *  - topic:   `topic:rag stars:>=5 created:2024-01-01..2024-06-30 fork:false`
 *  - keyword: `"rag" in:name,description stars:>=5 created:... fork:false`
 * `fork:false` is GitHub's default; it is spelled out so the query documents itself.
 */
export function buildSearchQuery(
  slice: Pick<GithubSearchSlice, 'kind' | 'term' | 'minStars' | 'createdFrom' | 'createdTo'>,
): string {
  const filters = `stars:>=${slice.minStars} created:${slice.createdFrom}..${slice.createdTo} fork:false`;

  if (slice.kind === 'topic') {
    if (!TOPIC_PATTERN.test(slice.term)) {
      throw new RangeError(`invalid GitHub topic: "${slice.term}"`);
    }
    return `topic:${slice.term} ${filters}`;
  }

  // Quotes would break out of the phrase; GitHub search has no escape syntax for them.
  const phrase = slice.term.replaceAll('"', '').trim();
  if (phrase === '') throw new RangeError('keyword term is empty');
  return `"${phrase}" in:name,description ${filters}`;
}
