import type { EmbeddingProvider } from './provider';

/** Recent idea/query vectors kept in memory (~3 KB each for 768-d). */
export const QUERY_CACHE_SIZE = 256;

/**
 * Wraps a provider so repeated ideas (and queries) for the same text reuse the vector. The
 * report calls several endpoints (uniqueness, trend, ...) for one idea; this embeds it once.
 *
 * A Map remembers insertion order, so it doubles as an LRU: on a hit the entry is moved
 * to the end, and when full the first (least recently used) entry is evicted. O(1) each.
 * Concurrent calls for the same text share one in-flight promise.
 */
export function withQueryCache(
  provider: EmbeddingProvider,
  maxEntries = QUERY_CACHE_SIZE,
): EmbeddingProvider {
  const cache = new Map<string, Promise<number[]>>();

  function cached(key: string, compute: () => Promise<number[]>): Promise<number[]> {
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const pending = compute();
    cache.set(key, pending);
    // Don't cache failures: the next request should retry the model.
    pending.catch(() => cache.delete(key));
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
    return pending;
  }

  return {
    ...provider,
    // Different prefixes give different vectors, so the kind is part of the key.
    embedIdea: (text) => cached(`idea\u0000${text}`, () => provider.embedIdea(text)),
    embedQuery: (text) => cached(`query\u0000${text}`, () => provider.embedQuery(text)),
  };
}
