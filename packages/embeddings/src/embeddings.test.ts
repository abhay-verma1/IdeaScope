import { cosineSimilarity, norm } from '@ideascope/core';
import { describe, expect, it } from 'vitest';
import { createOllamaEmbedder, OllamaModelMissingError } from './ollama';
import { wrapEmbedder } from './provider';
import {
  buildDescriptionText,
  buildDocumentText,
  buildIdeaText,
  embeddingTextHash,
  humanizeRepoName,
  truncateAtWord,
} from './text';
import { createTransformersEmbedder } from './transformers';

describe('text preparation', () => {
  it.each([
    ['alice/expense-tracker', 'expense tracker'],
    ['bob/myKanbanBoard', 'my Kanban Board'],
    ['carol/url_shortener.js', 'url shortener js'],
    ['no-owner', 'no owner'],
  ])('humanizeRepoName(%s) = %s', (input, expected) => {
    expect(humanizeRepoName(input)).toBe(expected);
  });

  it('truncates at a word boundary', () => {
    expect(truncateAtWord('alpha beta gamma delta', 19)).toBe('alpha beta gamma');
    expect(truncateAtWord('short', 100)).toBe('short');
  });

  it('cuts mid-word rather than losing over 20% of the budget to one long token', () => {
    expect(truncateAtWord(`ab ${'x'.repeat(50)}`, 20)).toHaveLength(20);
  });

  it('builds GitHub document text with name, summary, topics and README', () => {
    const text = buildDocumentText(
      {
        source: 'github',
        title: 'alice/expense-tracker',
        summary: 'Track spending',
        topics: ['react', 'finance'],
        bodyText: 'A personal expense tracker.',
      },
      1000,
    );
    expect(text).toBe(
      'expense tracker\nTrack spending\nTopics: react, finance\n\nA personal expense tracker.',
    );
  });

  it('uses the stored body for Reddit posts (title is already in it)', () => {
    const text = buildDocumentText(
      { source: 'reddit', title: 'T', summary: null, topics: null, bodyText: 'T\n\nBody' },
      1000,
    );
    expect(text).toBe('T\n\nBody');
  });

  it('builds idea text in the same layout and cleans a pasted README', () => {
    const text = buildIdeaText(
      {
        title: 'Expense tracker',
        description: 'Track personal spending with charts.',
        features: ['budgets', 'CSV export'],
        techStack: ['react', 'postgres'],
        readme: '# Expense\n![shot](a.png) **Fast** setup',
      },
      1000,
    );
    expect(text).toBe(
      'Expense tracker\nTrack personal spending with charts.\nFeatures: budgets, CSV export\nTopics: react, postgres\n\nExpense\nFast setup',
    );
  });

  it('hashes the exact text', () => {
    expect(embeddingTextHash('a')).toMatch(/^[0-9a-f]{64}$/);
    expect(embeddingTextHash('a')).not.toBe(embeddingTextHash('a '));
  });
});

describe('wrapEmbedder', () => {
  const seen: string[][] = [];
  const raw = (texts: string[]) => {
    seen.push(texts);
    return Promise.resolve(texts.map(() => [3, 4, ...new Array<number>(382).fill(0)]));
  };
  const provider = wrapEmbedder('bge-small-en-v1.5', raw);

  it('adds the query prefix for queries and none for documents', async () => {
    seen.length = 0;
    await provider.embedQuery('kanban board');
    await provider.embedDocuments(['doc']);
    expect(seen[0]).toEqual([
      'Represent this sentence for searching relevant passages: kanban board',
    ]);
    expect(seen[1]).toEqual(['doc']);
  });

  it('embeds ideas exactly like documents, so they compare as peers', async () => {
    seen.length = 0;
    await provider.embedIdea('kanban board');
    expect(seen[0]).toEqual(['kanban board']);
  });

  it('returns unit-length vectors', async () => {
    const [v] = await provider.embedDocuments(['x']);
    expect(norm(v!)).toBeCloseTo(1);
    expect(v![0]).toBeCloseTo(0.6);
  });

  it('skips the backend for an empty batch', async () => {
    seen.length = 0;
    expect(await provider.embedDocuments([])).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('rejects vectors of the wrong dimension', async () => {
    const bad = wrapEmbedder('bge-small-en-v1.5', () => Promise.resolve([[1, 2, 3]]));
    await expect(bad.embedDocuments(['x'])).rejects.toThrow(/3 dimensions, expected 384/);
  });

  it('rejects a backend that returns the wrong number of vectors', async () => {
    const bad = wrapEmbedder('bge-small-en-v1.5', () => Promise.resolve([]));
    await expect(bad.embedDocuments(['x'])).rejects.toThrow(/expected 1 vectors, got 0/);
  });

  it('adds nomic task prefixes', async () => {
    const texts: string[] = [];
    const nomic = wrapEmbedder('nomic-embed-text', (t) => {
      texts.push(...t);
      return Promise.resolve(t.map(() => new Array<number>(768).fill(1)));
    });
    await nomic.embedDocuments(['d']);
    await nomic.embedQuery('q');
    await nomic.embedIdea('i');
    expect(texts).toEqual(['search_document: d', 'search_query: q', 'search_document: i']);
  });
});

describe('createOllamaEmbedder', () => {
  it('posts the batch to /api/embed and returns the vectors', async () => {
    let request: { url: string; body: unknown } | null = null;
    const embed = createOllamaEmbedder({
      baseUrl: 'http://ollama:11434',
      model: 'nomic-embed-text',
      fetch: (url, init) => {
        const href = url instanceof Request ? url.url : url.toString();
        const body = typeof init?.body === 'string' ? init.body : '';
        request = { url: href, body: JSON.parse(body) as unknown };
        return Promise.resolve(
          Response.json({
            embeddings: [
              [1, 2],
              [3, 4],
            ],
          }),
        );
      },
    });
    expect(await embed(['a', 'b'])).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(request).toEqual({
      url: 'http://ollama:11434/api/embed',
      body: { model: 'nomic-embed-text', input: ['a', 'b'], truncate: true },
    });
  });

  it('explains how to fix a missing model', async () => {
    const embed = createOllamaEmbedder({
      baseUrl: 'http://ollama:11434',
      model: 'nomic-embed-text',
      fetch: () => Promise.resolve(new Response('model not found', { status: 404 })),
    });
    await expect(embed(['a'])).rejects.toBeInstanceOf(OllamaModelMissingError);
  });

  it('rejects a malformed response', async () => {
    const embed = createOllamaEmbedder({
      baseUrl: 'http://ollama:11434',
      model: 'nomic-embed-text',
      fetch: () => Promise.resolve(Response.json({ embedding: [1, 2] })),
    });
    await expect(embed(['a'])).rejects.toThrow();
  });
});

// Downloads ~35 MB on first run, so it only runs when asked: RUN_MODEL_TESTS=1 pnpm test
describe.runIf(process.env.RUN_MODEL_TESTS === '1')(
  'transformers.js bge-small (live model)',
  () => {
    it('embeds related texts closer than unrelated ones', async () => {
      const provider = wrapEmbedder(
        'bge-small-en-v1.5',
        createTransformersEmbedder({ huggingFaceId: 'Xenova/bge-small-en-v1.5' }),
      );
      const [kanban, trello, weather] = await provider.embedDocuments([
        'Kanban board app with drag and drop task cards and columns',
        'Trello clone: project boards, lists and cards you can drag between lists',
        'Weather forecast app showing temperature and rain for your city',
      ]);
      expect(kanban).toHaveLength(384);
      expect(cosineSimilarity(kanban!, trello!)).toBeGreaterThan(
        cosineSimilarity(kanban!, weather!),
      );
    }, 180_000);
  },
);

describe('buildDescriptionText', () => {
  it('uses name, summary and topics, without the README', () => {
    expect(
      buildDescriptionText(
        {
          source: 'github',
          title: 'alice/expense-tracker',
          summary: 'Track spending',
          topics: ['react'],
          bodyText: 'A long README...',
        },
        1000,
      ),
    ).toBe('expense tracker\nTrack spending\nTopics: react');
  });

  it('falls back to the start of the README when there is no summary', () => {
    const text = buildDescriptionText(
      {
        source: 'github',
        title: 'a/b',
        summary: null,
        topics: null,
        bodyText: 'word '.repeat(200),
      },
      1000,
    );
    expect(text.startsWith('b\nword word')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(2 + 300);
  });
});
