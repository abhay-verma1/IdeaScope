/**
 * Trend of an idea's space over time (M4): how many similar projects appeared per quarter,
 * and whether that is growing, flat or shrinking.
 *
 * Counts are normalised by corpus size per quarter. Two biases hit raw counts:
 *  - The crawl keeps repos with >= 5 stars, and new repos haven't had time to earn stars,
 *    so the most recent quarters are undercounted for every topic.
 *  - Crawl coverage differs by year (GitHub search caps, see the README).
 * Both affect every topic about equally, so "similar repos per 1,000 corpus repos from the
 * same quarter" cancels most of them, while raw counts would show a fake decline.
 */

/** First quarter shown. Matches the crawl's start year (DEFAULT_FROM_YEAR in packages/ingest). */
export const TREND_START = new Date(Date.UTC(2019, 0, 1));
/** Neighbours fetched as candidates for the "similar projects" set. */
export const TREND_NEIGHBOURS = 500;
/**
 * A candidate counts as similar if it is at least as close as this quantile of the corpus's
 * crowding values (mean similarity of each project's 10 nearest neighbours): the median,
 * i.e. "inside the radius of a typical project's neighbourhood". This describes the idea's
 * space, not just near-copies.
 *
 * Measured on the live corpus (nomic, 19.7k repos): the median *closest-match* similarity
 * was 0.843, which kept only ~20 near-copies of a "chat with your PDFs" idea and cut off
 * other PDF and RAG chat apps at 0.82-0.84. The median crowding value (0.812) keeps them.
 * Corpus-relative, so it means the same thing for every embedding model.
 */
export const TREND_SIMILARITY_QUANTILE = 0.5;
/** Fewer similar projects than this in total: not enough data to draw the series at all. */
export const TREND_MIN_SIMILAR = 15;
/**
 * Fewer similar projects than this inside the trend window: too few to call a trend. With
 * 0-3 projects per quarter one project more or less swings the slope wildly (a live test
 * labelled such a space "declining, -89%/year" from pure noise).
 */
export const TREND_MIN_WINDOW_SIMILAR = 30;
/** Complete quarters used for the trend line (two years). */
export const TREND_WINDOW_QUARTERS = 8;
/** Share growing at least this much per year (+25%) is "emerging". */
export const EMERGING_GROWTH_PER_YEAR = 0.25;
/** Share shrinking at least this much per year (−25%) is "declining". */
export const DECLINING_GROWTH_PER_YEAR = -0.25;
/** A flat trend with at least this many similar projects in the last 4 complete quarters is "saturated". */
export const SATURATED_MIN_RECENT = 20;

export type TrendClass = 'emerging' | 'saturated' | 'declining' | 'steady' | 'insufficient_data';

export interface QuarterPoint {
  /** e.g. "2024-Q3" */
  quarter: string;
  similar: number;
  corpusTotal: number;
  /** similar per 1,000 corpus projects created in the same quarter. */
  sharePerThousand: number;
  /** The current, unfinished quarter: shown, but excluded from the trend line. */
  partial: boolean;
}

export interface TrendResult {
  series: QuarterPoint[];
  classification: TrendClass;
  /** Relative change of the share per year from the trend line, e.g. 0.4 = +40%/year. Null if not computable. */
  growthPerYear: number | null;
  totalSimilar: number;
  /** Similar projects in the last 4 complete quarters. */
  recentSimilar: number;
  /**
   * The least-squares line the classification was computed from, evaluated at each quarter
   * of the trend window, so a chart draws exactly what the label is based on. Null when no
   * trend was computed.
   */
  fit: { quarter: string; sharePerThousand: number }[] | null;
  explanation: string[];
}

/** "2024-Q3" for a UTC date. */
export function quarterKey(date: Date): string {
  return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}

/** Every quarter key from `from` to `to` inclusive, in order. */
export function quarterRange(from: Date, to: Date): string[] {
  const keys: string[] = [];
  let year = from.getUTCFullYear();
  let q = Math.floor(from.getUTCMonth() / 3);
  const endYear = to.getUTCFullYear();
  const endQ = Math.floor(to.getUTCMonth() / 3);
  while (year < endYear || (year === endYear && q <= endQ)) {
    keys.push(`${year}-Q${q + 1}`);
    q += 1;
    if (q === 4) {
      q = 0;
      year += 1;
    }
  }
  return keys;
}

/**
 * Ordinary least-squares slope of y on x: Σ(x−x̄)(y−ȳ) / Σ(x−x̄)².
 * Null when it is undefined (fewer than 2 points, or all x equal).
 */
export function linearSlope(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length) throw new RangeError('xs and ys differ in length');
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  return den === 0 ? null : num / den;
}

const pctText = (x: number) => `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;

export function buildTrend(input: {
  /** Creation dates of the projects judged similar to the idea. */
  similarDates: readonly Date[];
  /** Corpus project counts per quarter key, over the same corpus the neighbours come from. */
  corpusPerQuarter: ReadonlyMap<string, number>;
  /** First quarter to show. */
  from: Date;
  now: Date;
}): TrendResult {
  const keys = quarterRange(input.from, input.now);
  const currentKey = quarterKey(input.now);
  const similarPerQuarter = new Map<string, number>();
  for (const d of input.similarDates) {
    const k = quarterKey(d);
    similarPerQuarter.set(k, (similarPerQuarter.get(k) ?? 0) + 1);
  }

  const series: QuarterPoint[] = keys.map((quarter) => {
    const similar = similarPerQuarter.get(quarter) ?? 0;
    const corpusTotal = input.corpusPerQuarter.get(quarter) ?? 0;
    return {
      quarter,
      similar,
      corpusTotal,
      sharePerThousand: corpusTotal === 0 ? 0 : (1000 * similar) / corpusTotal,
      partial: quarter === currentKey,
    };
  });

  const complete = series.filter((p) => !p.partial);
  const window = complete.slice(-TREND_WINDOW_QUARTERS);
  const recentSimilar = complete.slice(-4).reduce((s, p) => s + p.similar, 0);
  const totalSimilar = series.reduce((s, p) => s + p.similar, 0);

  const windowSimilar = window.reduce((s, p) => s + p.similar, 0);

  const base = { series, totalSimilar, recentSimilar };
  if (totalSimilar < TREND_MIN_SIMILAR || window.length < 4) {
    return {
      ...base,
      classification: 'insufficient_data',
      growthPerYear: null,
      fit: null,
      explanation: [
        `Only ${totalSimilar} similar projects found; at least ${TREND_MIN_SIMILAR} are needed to call a trend.`,
      ],
    };
  }
  if (windowSimilar < TREND_MIN_WINDOW_SIMILAR) {
    return {
      ...base,
      classification: 'insufficient_data',
      growthPerYear: null,
      fit: null,
      explanation: [
        `${totalSimilar} similar projects found since ${series[0]!.quarter}, but only ${windowSimilar} in the last ${window.length} complete quarters; at least ${TREND_MIN_WINDOW_SIMILAR} are needed for a reliable trend, so none is claimed.`,
      ],
    };
  }

  const shares = window.map((p) => p.sharePerThousand);
  const meanShare = shares.reduce((a, b) => a + b, 0) / shares.length;
  const slopePerQuarter = linearSlope(
    window.map((_, i) => i),
    shares,
  );
  const growthPerYear =
    slopePerQuarter === null || meanShare === 0 ? null : (4 * slopePerQuarter) / meanShare;
  // y = intercept + slope·x, with x = 0..n-1 over the window; the line passes through the means.
  const fit =
    slopePerQuarter === null
      ? null
      : window.map((p, i) => ({
          quarter: p.quarter,
          sharePerThousand: Math.max(
            0,
            meanShare + slopePerQuarter * (i - (window.length - 1) / 2),
          ),
        }));

  let classification: TrendClass;
  if (growthPerYear === null) classification = 'insufficient_data';
  else if (growthPerYear >= EMERGING_GROWTH_PER_YEAR) classification = 'emerging';
  else if (growthPerYear <= DECLINING_GROWTH_PER_YEAR) classification = 'declining';
  else if (recentSimilar >= SATURATED_MIN_RECENT) classification = 'saturated';
  else classification = 'steady';

  const first = window[0]!.quarter;
  const last = window.at(-1)!.quarter;
  const explanation = [
    `${totalSimilar} similar projects found since ${series[0]!.quarter}; ${recentSimilar} in the last four complete quarters.`,
  ];
  if (growthPerYear !== null) {
    explanation.push(
      `From ${first} to ${last}, their share of new projects in our corpus changed by ${pctText(growthPerYear)} per year (trend line over ${window.length} quarters).`,
    );
  }
  explanation.push(
    {
      emerging:
        'The space is emerging: similar projects are a growing share of new projects in our corpus.',
      declining:
        'The space is declining: similar projects are a shrinking share of new projects in our corpus.',
      saturated:
        'The space is saturated: activity is high and not growing, so new projects compete with many existing ones.',
      steady: 'The space is steady: activity is moderate and roughly flat.',
      insufficient_data: 'The trend could not be computed.',
    }[classification],
  );
  if (series.some((p) => p.partial)) {
    explanation.push(
      `${currentKey} is still in progress, so it is shown but not used for the trend.`,
    );
  }

  return { ...base, classification, growthPerYear, fit, explanation };
}
