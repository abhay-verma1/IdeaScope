import { describe, expect, it } from 'vitest';
import { wrapEmbedder } from './provider';
import { withQueryCache } from './query-cache';

function counting(fail = false) {
  const calls: string[] = [];
  const provider = wrapEmbedder('bge-small-en-v1.5', (texts) => {
    calls.push(...texts);
    if (fail) return Promise.reject(new Error('down'));
    return Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)]));
  });
  return { provider, calls };
}

describe('withQueryCache', () => {
  it('embeds the same query once, including concurrent calls', async () => {
    const { provider, calls } = counting();
    const cached = withQueryCache(provider);
    await Promise.all([cached.embedIdea('a'), cached.embedIdea('a')]);
    await cached.embedIdea('a');
    expect(calls).toHaveLength(1);
  });

  it('evicts the least recently used entry when full', async () => {
    const { provider, calls } = counting();
    const cached = withQueryCache(provider, 2);
    await cached.embedIdea('a');
    await cached.embedIdea('b');
    await cached.embedIdea('a'); // a is now most recent
    await cached.embedIdea('c'); // evicts b
    await cached.embedIdea('a');
    await cached.embedIdea('b');
    expect(calls.filter((t) => t.endsWith('b'))).toHaveLength(2);
    expect(calls.filter((t) => t.endsWith('a'))).toHaveLength(1);
  });

  it('does not cache failures', async () => {
    const { provider, calls } = counting(true);
    const cached = withQueryCache(provider);
    await expect(cached.embedIdea('a')).rejects.toThrow('down');
    await expect(cached.embedIdea('a')).rejects.toThrow('down');
    expect(calls).toHaveLength(2);
  });

  it('keeps ideas and search queries apart (different prefixes, different vectors)', async () => {
    const { provider, calls } = counting();
    const cached = withQueryCache(provider);
    await cached.embedIdea('kanban');
    await cached.embedQuery('kanban');
    expect(calls).toEqual([
      'kanban',
      'Represent this sentence for searching relevant passages: kanban',
    ]);
  });

  it('leaves document embedding uncached', async () => {
    const { provider, calls } = counting();
    const cached = withQueryCache(provider);
    await cached.embedDocuments(['d']);
    await cached.embedDocuments(['d']);
    expect(calls).toHaveLength(2);
  });
});
