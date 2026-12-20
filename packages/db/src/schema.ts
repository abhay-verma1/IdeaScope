import type { RepoSnapshot } from '@ideascope/core';
import type { IdeaInput, ProjectAnalysisResult } from '@ideascope/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const corpusSource = pgEnum('corpus_source', ['github', 'reddit']);

export const documents = pgTable(
  'documents',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    source: corpusSource('source').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    summary: text('summary'),
    bodyText: text('body_text').notNull(),
    contentHash: text('content_hash').notNull(),
    duplicateOfId: bigint('duplicate_of_id', { mode: 'number' }).references(
      (): AnyPgColumn => documents.id,
      { onDelete: 'set null' },
    ),
    sourceCreatedAt: timestamp('source_created_at', { withTimezone: true }).notNull(),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('documents_source_external_id_uq').on(t.source, t.externalId),
    index('documents_content_hash_idx').on(t.contentHash),
    index('documents_source_created_at_idx').on(t.sourceCreatedAt),
  ],
);

export const githubRepos = pgTable(
  'github_repos',
  {
    documentId: bigint('document_id', { mode: 'number' })
      .primaryKey()
      .references(() => documents.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    topics: text('topics')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    primaryLanguage: text('primary_language'),
    licenseSpdx: text('license_spdx'),
    stars: integer('stars').notNull(),
    forks: integer('forks').notNull(),
    isArchived: boolean('is_archived').notNull(),
    diskUsageKb: integer('disk_usage_kb'),
    defaultBranch: text('default_branch'),
    commitCount: integer('commit_count'),
    releaseCount: integer('release_count').notNull(),
    firstReleaseAt: timestamp('first_release_at', { withTimezone: true }),
    pushedAt: timestamp('pushed_at', { withTimezone: true }),
  },
  (t) => [
    index('github_repos_topics_gin').using('gin', t.topics),
    index('github_repos_primary_language_idx').on(t.primaryLanguage),
  ],
);

export const redditPosts = pgTable(
  'reddit_posts',
  {
    documentId: bigint('document_id', { mode: 'number' })
      .primaryKey()
      .references(() => documents.id, { onDelete: 'cascade' }),
    subreddit: text('subreddit').notNull(),
    score: integer('score').notNull(),
    numComments: integer('num_comments').notNull(),
    linkUrl: text('link_url'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('reddit_posts_subreddit_idx').on(t.subreddit),
    index('reddit_posts_last_checked_at_idx').on(t.lastCheckedAt),
  ],
);

const vector = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector',
  toDriver: (value) => `[${value.join(',')}]`,
  fromDriver: (value) => JSON.parse(value) as number[],
});

export const embeddings = pgTable(
  'embeddings',
  {
    documentId: bigint('document_id', { mode: 'number' })
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    dimensions: integer('dimensions').notNull(),
    embedding: vector('embedding').notNull(),
    textHash: text('text_hash').notNull(),
    embeddedAt: timestamp('embedded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.model] }),
    check('embeddings_dimensions_match', sql`vector_dims(${t.embedding}) = ${t.dimensions}`),
  ],
);

export const neighbourStats = pgTable(
  'neighbour_stats',
  {
    documentId: bigint('document_id', { mode: 'number' })
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    k: integer('k').notNull(),
    top1: doublePrecision('top1').notNull(),
    meanTopK: doublePrecision('mean_top_k').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.model] }),
    index('neighbour_stats_model_computed_at_idx').on(t.model, t.computedAt),
  ],
);

export const clusters = pgTable(
  'clusters',
  {
    model: text('model').notNull(),
    clusterId: integer('cluster_id').notNull(),
    size: integer('size').notNull(),
    labelTerms: text('label_terms').array().notNull(),
    centroid: vector('centroid').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.model, t.clusterId] })],
);

export const documentClusters = pgTable(
  'document_clusters',
  {
    documentId: bigint('document_id', { mode: 'number' })
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    clusterId: integer('cluster_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.model] }),
    index('document_clusters_model_cluster_idx').on(t.model, t.clusterId),
  ],
);

export const users = pgTable('users', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  githubId: text('github_id').notNull().unique(),
  login: text('login').notNull(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }).notNull().defaultNow(),
});

export const projects = pgTable(
  'projects',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    idea: jsonb('idea').$type<IdeaInput>().notNull(),
    repoFullName: text('repo_full_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('projects_user_repo_uq').on(t.userId, t.repoFullName)],
);

export const repoSnapshots = pgTable('repo_snapshots', {
  fullName: text('full_name').primaryKey(),
  data: jsonb('data').$type<RepoSnapshot>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

export const analysisStatus = pgEnum('analysis_status', ['queued', 'running', 'done', 'failed']);

export const projectAnalyses = pgTable(
  'project_analyses',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    projectId: bigint('project_id', { mode: 'number' })
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    status: analysisStatus('status').notNull().default('queued'),
    result: jsonb('result').$type<ProjectAnalysisResult>(),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('project_analyses_project_idx').on(t.projectId, t.createdAt)],
);

export const repoLanguages = pgTable('repo_languages', {
  fullName: text('full_name').primaryKey(),
  bytes: jsonb('bytes').$type<Record<string, number>>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});
