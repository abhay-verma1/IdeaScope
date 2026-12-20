import type { NormalizedRedditPost } from '@ideascope/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import {
  deleteDocuments,
  getCorpusStats,
  listRedditPostsToRefresh,
  markRedditPostsChecked,
  recomputeDuplicates,
  upsertRedditPost,
} from './corpus';
import { documents, redditPosts } from './schema';
import { useTestDb } from './test-hooks';

function post(overrides: Partial<NormalizedRedditPost> = {}): NormalizedRedditPost {
  return {
    externalId: 't3_abc1',
    subreddit: 'SideProject',
    title: 'I built a kanban board with real-time sync',
    bodyText: 'I built a kanban board with real-time sync\n\nIt uses websockets and Postgres.',
    contentHash: 'a'.repeat(64),
    url: 'https://www.reddit.com/r/SideProject/comments/abc1/i_built_a_kanban_board/',
    linkUrl: null,
    score: 42,
    numComments: 7,
    createdAt: new Date('2025-02-01T12:00:00Z'),
    ...overrides,
  };
}

const testDb = useTestDb();
let db: AnyDb;
beforeEach(() => {
  db = testDb();
});

describe('upsertRedditPost', () => {
  it('inserts, then updates in place on re-ingest', async () => {
    const first = await upsertRedditPost(db, post());
    const second = await upsertRedditPost(db, post({ score: 100 }));

    expect(first.inserted).toBe(true);
    expect(second).toEqual({ documentId: first.documentId, inserted: false });
    const rows = await db.select().from(redditPosts);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ subreddit: 'SideProject', score: 100 });

    const stats = await getCorpusStats(db);
    expect(stats.bySource).toEqual([{ source: 'reddit', count: 1 }]);
  });
});

describe('refresh bookkeeping', () => {
  it('lists the least recently checked posts first and respects the cutoff', async () => {
    await upsertRedditPost(db, post({ externalId: 't3_old', contentHash: 'b'.repeat(64) }));
    await upsertRedditPost(db, post({ externalId: 't3_new', contentHash: 'c'.repeat(64) }));
    const oldId = (await db.select().from(documents).where(eq(documents.externalId, 't3_old')))[0]!
      .id;
    await db
      .update(redditPosts)
      .set({ lastCheckedAt: new Date('2025-01-01Z') })
      .where(eq(redditPosts.documentId, oldId));

    const cutoff = new Date(Date.now() - 60_000);
    expect(await listRedditPostsToRefresh(db, { checkedBefore: cutoff, limit: 10 })).toEqual([
      't3_old',
    ]);

    await markRedditPostsChecked(db, ['t3_old']);
    expect(await listRedditPostsToRefresh(db, { checkedBefore: cutoff, limit: 10 })).toEqual([]);
  });
});

describe('deleteDocuments', () => {
  it('removes the post and its side row, and re-points duplicates', async () => {
    const original = await upsertRedditPost(
      db,
      post({ externalId: 't3_orig', createdAt: new Date('2025-01-01Z') }),
    );
    const repost = await upsertRedditPost(
      db,
      post({ externalId: 't3_repost', createdAt: new Date('2025-03-01Z') }),
    );
    await recomputeDuplicates(db);

    expect(await deleteDocuments(db, 'reddit', ['t3_orig', 't3_missing'])).toBe(1);

    expect(await db.select().from(redditPosts)).toHaveLength(1);
    const [left] = await db.select().from(documents);
    expect(left).toMatchObject({ id: repost.documentId, duplicateOfId: null });
    expect(original.documentId).not.toBe(repost.documentId);
  });

  it('only deletes within the given source', async () => {
    await upsertRedditPost(db, post());
    expect(await deleteDocuments(db, 'github', ['t3_abc1'])).toBe(0);
    expect(await deleteDocuments(db, 'reddit', [])).toBe(0);
  });
});
