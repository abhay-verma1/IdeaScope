import type { GithubSearchSlice } from '@ideascope/shared';

/**
 * Search terms for the initial corpus: project types students commonly build.
 * Each one is searched both as a GitHub topic and as a keyword in name/description,
 * because many student repos never set topics.
 */
export const DEFAULT_SEED_TERMS = [
  'chatbot',
  'rag',
  'llm',
  'todo-app',
  'portfolio',
  'e-commerce',
  'weather-app',
  'blog',
  'chat-app',
  'social-media',
  'expense-tracker',
  'url-shortener',
  'recommendation-system',
  'stock-prediction',
  'sentiment-analysis',
  'face-recognition',
  'object-detection',
  'music-player',
  'quiz-app',
  'notes-app',
  'fitness-tracker',
  'movie-recommendation',
  'compiler',
  'interpreter',
  'game-engine',
  'file-sharing',
  'video-streaming',
  'kanban',
  'markdown-editor',
  'discord-bot',
  'web-scraper',
  'password-manager',
  'resume-builder',
  'code-editor',
  'job-portal',
  // Added after live testing: a "multi-agent AI assistant" idea scored 77 ("some room")
  // only because none of the terms above covered agents, so the corpus barely had any.
  'ai-agent',
  'mcp',
  'multi-agent',
  'llm-agent',
  'ai-assistant',
  'voice-assistant',
  'browser-extension',
  'saas',
  // Added after the M10 evaluation: common student projects the corpus was thin on.
  'telegram-bot',
  'habit-tracker',
  'recipe-app',
  'pomodoro',
  'flashcards',
  'personal-finance',
  'budget-tracker',
  'library-management',
  'hospital-management',
  'attendance-system',
  'inventory-management',
  'chess',
  'image-generation',
  'text-to-speech',
  'speech-recognition',
  'news-app',
  'travel-planner',
  'cli-tool',
] as const;

export const DEFAULT_MIN_STARS = 5;
export const DEFAULT_FROM_YEAR = 2019;

export interface SeedPlanOptions {
  terms: readonly string[];
  kinds: readonly GithubSearchSlice['kind'][];
  minStars: number;
  fromYear: number;
  /** Upper bound for the last slice, as YYYY-MM-DD. */
  today: string;
}

/**
 * One slice per (term, kind, year). Years that turn out to have more than 1,000 results
 * are split further at run time, so the plan doesn't need to guess the right size.
 */
export function planSeedSlices(options: SeedPlanOptions): GithubSearchSlice[] {
  const lastYear = Number(options.today.slice(0, 4));
  if (options.fromYear > lastYear) throw new RangeError('fromYear is in the future');

  const slices: GithubSearchSlice[] = [];
  for (const term of options.terms) {
    for (const kind of options.kinds) {
      // Multi-word keywords read better with spaces: "todo app", not "todo-app".
      const searchTerm = kind === 'keyword' ? term.replaceAll('-', ' ') : term;
      for (let year = options.fromYear; year <= lastYear; year++) {
        slices.push({
          kind,
          term: searchTerm,
          minStars: options.minStars,
          createdFrom: `${year}-01-01`,
          createdTo: year === lastYear ? options.today : `${year}-12-31`,
          cursor: null,
        });
      }
    }
  }
  return slices;
}

/** Days re-crawled by the daily recent crawl. */
export const RECENT_CRAWL_DAYS = 90;

/**
 * Slices for the daily recent crawl: every term, created in the last `days` days. The
 * window is long on purpose: a repo only enters the corpus once it has DEFAULT_MIN_STARS
 * stars, which new repos often reach weeks after creation. Re-crawling the window also
 * refreshes the stars, commits and releases of recent repos (upserts are idempotent).
 */
export function planRecentSlices(options: {
  terms: readonly string[];
  kinds: readonly ('topic' | 'keyword')[];
  minStars: number;
  /** YYYY-MM-DD */
  today: string;
  days: number;
}): GithubSearchSlice[] {
  const end = new Date(`${options.today}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) throw new RangeError(`invalid date: ${options.today}`);
  const start = new Date(end.getTime() - options.days * 24 * 60 * 60 * 1000);
  const createdFrom = start.toISOString().slice(0, 10);
  return options.terms.flatMap((term) =>
    options.kinds.map((kind) => ({
      kind,
      term: kind === 'keyword' ? term.replaceAll('-', ' ') : term,
      minStars: options.minStars,
      createdFrom,
      createdTo: options.today,
      cursor: null,
    })),
  );
}

/**
 * Deterministic queue job id, so the same slice is never queued twice: BullMQ ignores
 * an add() whose id already exists. BullMQ reserves ':' in ids, so '|' is the separator.
 */
export function sliceJobId(slice: Omit<GithubSearchSlice, 'cursor'>): string {
  const term = slice.term.replaceAll(/[^a-z0-9-]+/gi, '_');
  return ['gh', slice.kind, term, slice.minStars, slice.createdFrom, slice.createdTo].join('|');
}
