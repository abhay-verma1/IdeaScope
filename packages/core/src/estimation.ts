/**
 * Everything here is a pure function of plain data:
 *  - detectFeatures: idea text (+ repo dependencies) -> capabilities and services, by the
 *    keyword catalogue in estimation-catalogue.ts. The user can correct the result.
 *  - five named risk components, each low / medium / high with the evidence behind it. No
 *    blended risk score: that would need weights we can't justify, and it hides which risk
 *    matters.
 *  - time: time to first release of similar projects that shipped (headline), plus basic
 *    COCOMO as a labelled textbook baseline.
 *  - cost: two named usage scenarios priced from the dated catalogue.
 */
import { MIN_REFERENCE_COMMITS } from './completion';
import {
  CAPABILITIES,
  CAPABILITY_IDS,
  DEPLOYMENT_PIECE_LABELS,
  HOSTING,
  PACKAGE_TO_CAPABILITIES,
  PACKAGE_TO_SERVICES,
  REDIS_FREE_COMMANDS_PER_MONTH,
  REDIS_USD_PER_100K_COMMANDS,
  SERVICE_IDS,
  SERVICES,
  type Capability,
  type CapabilityId,
  type DeploymentPiece,
  type Service,
  type ServiceId,
  type SourceQuality,
} from './estimation-catalogue';
import { quantile, sortedAscending } from './percentile';
import type { Calibration } from './uniqueness';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Detected<Id extends string> {
  id: Id;
  evidence: string[];
}

export interface DetectedFeatures {
  capabilities: Detected<CapabilityId>[];
  services: Detected<ServiceId>[];
  mentionsDataset: boolean;
}

export const DATASET_TERMS: readonly string[] = [
  'dataset',
  'datasets',
  'data set',
  'kaggle',
  'hugging face',
  'huggingface',
  'labelled data',
  'labeled data',
  'open data',
  'public data',
];

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function containsTerm(text: string, term: string): boolean {
  return new RegExp(`(?<![a-z0-9])${escapeRegex(term)}(?![a-z0-9])`).test(text);
}

function matchTerms(text: string, terms: readonly string[]): string[] {
  return terms.filter((t) => containsTerm(text, t));
}

function addEvidence<Id extends string>(map: Map<Id, Set<string>>, id: Id, evidence: string) {
  const set = map.get(id) ?? new Set<string>();
  set.add(evidence);
  map.set(id, set);
}

const toDetected = <Id extends string>(map: Map<Id, Set<string>>, order: readonly Id[]) =>
  order.filter((id) => map.has(id)).map((id) => ({ id, evidence: [...map.get(id)!] }));

export function detectFeatures(
  text: string,
  dependencies: readonly string[] = [],
): DetectedFeatures {
  const lower = text.toLowerCase();
  const caps = new Map<CapabilityId, Set<string>>();
  const services = new Map<ServiceId, Set<string>>();

  for (const id of CAPABILITY_IDS) {
    for (const term of matchTerms(lower, (CAPABILITIES[id] as Capability).terms)) {
      addEvidence(caps, id, term);
    }
  }
  for (const id of SERVICE_IDS) {
    for (const term of matchTerms(lower, (SERVICES[id] as Service).terms)) {
      addEvidence(services, id, term);
    }
  }
  for (const dep of dependencies) {
    const name = dep.toLowerCase();
    for (const id of PACKAGE_TO_CAPABILITIES.get(name) ?? [])
      addEvidence(caps, id, `package:${name}`);
    for (const id of PACKAGE_TO_SERVICES.get(name) ?? [])
      addEvidence(services, id, `package:${name}`);
  }
  for (const id of services.keys()) {
    const implied = (SERVICES[id] as Service).implies;
    if (implied) addEvidence(caps, implied, `via ${SERVICES[id].label}`);
  }

  return {
    capabilities: toDetected(caps, CAPABILITY_IDS),
    services: toDetected(services, SERVICE_IDS),
    mentionsDataset: matchTerms(lower, DATASET_TERMS).length > 0,
  };
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown';
export type RiskComponentId = 'completion' | 'scope' | 'third_party' | 'deployment' | 'data';

export interface RiskComponent {
  id: RiskComponentId;
  label: string;
  level: RiskLevel;
  summary: string;
  evidence: string[];
}

export const SCOPE_MEDIUM_FROM = 4;
export const SCOPE_HIGH_FROM = 8;

export function assessScope(capabilities: readonly CapabilityId[]): RiskComponent {
  const weighted = capabilities
    .map((id) => ({ id, ...(CAPABILITIES[id] as Capability) }))
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const total = weighted.reduce((s, c) => s + c.weight, 0);
  const level: RiskLevel =
    total >= SCOPE_HIGH_FROM ? 'high' : total >= SCOPE_MEDIUM_FROM ? 'medium' : 'low';
  const heavy = weighted.filter((c) => c.weight === 3).map((c) => c.label.toLowerCase());
  const summary =
    weighted.length === 0
      ? 'No capabilities beyond a basic app were detected.'
      : `${weighted.length} ${weighted.length === 1 ? 'capability' : 'capabilities'} with a scope weight of ${total}` +
        (heavy.length > 0 ? `, including ${joinList(heavy)}.` : '.');
  return {
    id: 'scope',
    label: 'Scope size',
    level,
    summary,
    evidence: [
      ...weighted.map((c) => `${c.label}: weight ${c.weight}`),
      `Medium from weight ${SCOPE_MEDIUM_FROM}, high from ${SCOPE_HIGH_FROM}.`,
    ],
  };
}

export const THIRD_PARTY_MEDIUM_COUNT = 3;

export function assessThirdParty(services: readonly ServiceId[]): RiskComponent {
  const list = services.map((id) => ({ id, ...(SERVICES[id] as Service) }));
  const blocking = list.filter((s) => s.access === 'paid_only' || s.access === 'approval_required');
  const billed = list.filter((s) => s.access === 'usage_billed');
  const level: RiskLevel =
    blocking.length > 0
      ? 'high'
      : billed.length > 0 || list.length >= THIRD_PARTY_MEDIUM_COUNT
        ? 'medium'
        : 'low';
  let summary: string;
  if (list.length === 0) summary = 'No external APIs were detected.';
  else if (blocking.length > 0)
    summary = `Depends on ${joinList(blocking.map((s) => s.label))}, which ${blocking.length === 1 ? 'needs' : 'need'} payment or approval before you can build.`;
  else if (billed.length > 0)
    summary = `Depends on usage-billed ${joinList(billed.map((s) => s.label))}: every call costs money.`;
  else
    summary = `${list.length} external ${list.length === 1 ? 'service' : 'services'}, all with free tiers.`;
  return {
    id: 'third_party',
    label: 'Third-party APIs',
    level,
    summary,
    evidence: list.map((s) => `${s.label}: ${s.note}`),
  };
}

export const DEPLOYMENT_MEDIUM_FROM = 3;
export const DEPLOYMENT_HIGH_FROM = 5;

export function deploymentPieces(
  capabilities: readonly CapabilityId[],
  services: readonly ServiceId[],
): DeploymentPiece[] {
  const pieces = new Set<DeploymentPiece>();
  for (const id of capabilities)
    for (const p of (CAPABILITIES[id] as Capability).pieces) pieces.add(p);
  if (services.length > 0) pieces.add('api');
  if (!capabilities.includes('mobile')) pieces.add('frontend');
  const order = Object.keys(DEPLOYMENT_PIECE_LABELS) as DeploymentPiece[];
  return order.filter((p) => pieces.has(p));
}

export function assessDeployment(pieces: readonly DeploymentPiece[]): RiskComponent {
  const gpu = pieces.includes('gpu');
  const level: RiskLevel =
    gpu || pieces.length >= DEPLOYMENT_HIGH_FROM
      ? 'high'
      : pieces.length >= DEPLOYMENT_MEDIUM_FROM
        ? 'medium'
        : 'low';
  return {
    id: 'deployment',
    label: 'Deployment complexity',
    level,
    summary:
      `${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'} to host` +
      (gpu ? ', including a GPU, which has no free hosting.' : '.'),
    evidence: [
      ...pieces.map((p) => DEPLOYMENT_PIECE_LABELS[p]),
      `Medium from ${DEPLOYMENT_MEDIUM_FROM} pieces, high from ${DEPLOYMENT_HIGH_FROM} or with a GPU.`,
    ],
  };
}

export function assessDataAvailability(
  capabilities: readonly CapabilityId[],
  mentionsDataset: boolean,
): RiskComponent {
  const evidence: string[] = [];
  let level: RiskLevel = 'low';
  const raise = (to: RiskLevel) => {
    if (to === 'high' || (to === 'medium' && level === 'low')) level = to;
  };
  if (capabilities.includes('scraping')) {
    raise('high');
    evidence.push(
      'Scraping: sites may forbid it in their terms, block it, or change their markup.',
    );
  }
  if (capabilities.includes('ml_training')) {
    raise(mentionsDataset ? 'medium' : 'high');
    evidence.push(
      mentionsDataset
        ? 'Training a model: a dataset is named, but labelling and cleaning it is usually most of the work.'
        : 'Training a model: no dataset is named in the idea.',
    );
  }
  if (capabilities.includes('recommendations')) {
    raise('medium');
    evidence.push('Recommendations need usage data that a new app does not have yet (cold start).');
  }
  return {
    id: 'data',
    label: 'Data availability',
    level,
    summary:
      evidence.length === 0
        ? 'Nothing detected that needs data the idea may not have.'
        : (evidence[0] ?? ''),
    evidence,
  };
}

export const EARLY_STOP_MAX_COMMITS = 10;
export const EARLY_STOP_DAYS = 30;
export const MIN_COMPLETION_SAMPLES = 20;
export const COMPLETION_HIGH_RATIO = 1.25;
export const COMPLETION_LOW_RATIO = 0.8;

export interface EstimationNeighbour {
  fullName: string;
  url: string;
  similarity: number;
  createdAt: Date;
  firstReleaseAt: Date | null;
  releaseCount: number;
  commitCount: number | null;
  pushedAt: Date | null;
}

export const ESTIMATION_NEIGHBOURS = 100;

/**
 * A corpus project counts as "similar" for the estimates if it is at least as close as this
 * quantile of the corpus's crowding values (mean similarity of each project's 10 nearest).
 *
 * Looser than the trend graph's median (TREND_SIMILARITY_QUANTILE = 0.5): the trend asks
 * "how crowded is this exact space", while time and completion risk ask "how did projects
 * of this kind go", which needs enough samples. Measured live (nomic, 57.7k repos,
 * 2026-10-28), counting the 50 nearest projects past each cut-off:
 *
 *   idea                  median (0.798)   p25 (0.765)   p10 (0.739)
 *   chat with PDFs              50              50            50
 *   MCP server for Postgres      0              19            50
 *   team habit tracker           0               1            17
 *   markdown slides CLI          0               2            14
 *
 * At the median the MCP idea got nothing, although its nearest projects (0.78-0.80) are all
 * MCP servers. At p25 they are still MCP servers; at p10 unrelated apps appear (a social
 * media tracker UI for the habit tracker). So p25.
 */
export const ESTIMATION_SIMILARITY_QUANTILE = 0.25;

/**
 * Absolute "same kind of project" cut-offs per embedding model, from the M10 pairs
 * evaluation (eval/results/pairs.md): the best-F1 threshold under leave-one-idea-out
 * cross-validation (F1 0.90 for nomic, 0.85 for bge on 99 labelled pairs).
 *
 * They replace the corpus-relative quantile because the evaluation showed it was far too
 * strict: labelled similar pairs score 0.50-0.79, while even the corpus's 1st percentile
 * of crowding is 0.69, so no quantile of that distribution can express the right cut-off.
 * Crowding measures how close a project's nearest neighbours are; "same kind of project"
 * is a looser relation. Models without an evaluated value fall back to the quantile.
 */
export const SAME_KIND_THRESHOLDS: Readonly<Record<string, number>> = {
  'nomic-embed-text': 0.617,
  'bge-small-en-v1.5': 0.61,
};

export function estimationThreshold(calibration: Calibration, model: string): number {
  return (
    SAME_KIND_THRESHOLDS[model] ??
    quantile(calibration.meanTopKSorted, ESTIMATION_SIMILARITY_QUANTILE)
  );
}

/**
 * Nearest rows past the cut-off, joined with their repo stats, nearest first. Rows without
 * stats (Reddit posts, or repos missing from the stats query) are dropped.
 */
export function toEstimationNeighbours(
  rows: readonly { documentId: number; url: string; similarity: number }[],
  stats: ReadonlyMap<number, Omit<EstimationNeighbour, 'url' | 'similarity'>>,
  threshold: number,
): EstimationNeighbour[] {
  return rows.flatMap((r) => {
    const s = r.similarity >= threshold ? stats.get(r.documentId) : undefined;
    return s ? [{ ...s, url: r.url, similarity: r.similarity }] : [];
  });
}

/** Old enough to tell whether it went quiet, with the counts needed to decide. */
export function canJudgeEarlyStop(n: EstimationNeighbour, now: Date): boolean {
  return (
    n.commitCount !== null &&
    n.pushedAt !== null &&
    now.getTime() - n.createdAt.getTime() >= EARLY_STOP_DAYS * DAY_MS
  );
}

export function wentQuietEarly(n: EstimationNeighbour): boolean {
  return (
    n.commitCount !== null &&
    n.pushedAt !== null &&
    n.commitCount <= EARLY_STOP_MAX_COMMITS &&
    n.pushedAt.getTime() - n.createdAt.getTime() <= EARLY_STOP_DAYS * DAY_MS
  );
}

export interface EarlyStopRate {
  quiet: number;
  judged: number;
}

/** Share of repos that went quiet early, among those old enough to tell. */
export function earlyStopRate(
  neighbours: readonly EstimationNeighbour[],
  now: Date,
): EarlyStopRate {
  const judged = neighbours.filter((n) => canJudgeEarlyStop(n, now));
  return { quiet: judged.filter(wentQuietEarly).length, judged: judged.length };
}

/**
 * Completion risk: how often projects like this one were abandoned within a month, against
 * the whole corpus. The one risk measured from outcomes rather than inferred from keywords.
 * Bias: the corpus only keeps repos with 5+ stars, so both rates undercount abandonment.
 */
export function assessCompletion(
  similar: EarlyStopRate,
  corpus: EarlyStopRate | null,
): RiskComponent {
  const base = { id: 'completion' as const, label: 'Completion risk' };
  const rule = `"Went quiet" = at most ${EARLY_STOP_MAX_COMMITS} commits and no push after day ${EARLY_STOP_DAYS}.`;
  if (similar.judged < MIN_COMPLETION_SAMPLES || !corpus || corpus.judged === 0) {
    return {
      ...base,
      level: 'unknown',
      summary: `Too few similar projects to measure (${similar.judged}; at least ${MIN_COMPLETION_SAMPLES} needed).`,
      evidence: [rule],
    };
  }
  const share = similar.quiet / similar.judged;
  const baseRate = corpus.quiet / corpus.judged;
  const ratio = baseRate === 0 ? (share === 0 ? 1 : Infinity) : share / baseRate;
  const level: RiskLevel =
    ratio >= COMPLETION_HIGH_RATIO ? 'high' : ratio <= COMPLETION_LOW_RATIO ? 'low' : 'medium';
  return {
    ...base,
    level,
    summary: `${pct(share)} of similar projects went quiet within a month; the corpus average is ${pct(baseRate)}.`,
    evidence: [
      `${similar.quiet} of ${similar.judged} similar projects old enough to judge.`,
      `Corpus: ${corpus.quiet.toLocaleString('en-US')} of ${corpus.judged.toLocaleString('en-US')}.`,
      rule,
      `High from ${COMPLETION_HIGH_RATIO}x the corpus rate, low at ${COMPLETION_LOW_RATIO}x or less.`,
    ],
  };
}

const LEVEL_RANK: Record<RiskLevel, number> = { unknown: 0, low: 1, medium: 2, high: 3 };

/** Components at the highest level found (medium or high only); the UI highlights them. */
export function highestRisks(components: readonly RiskComponent[]): RiskComponentId[] {
  const top = Math.max(0, ...components.map((c) => LEVEL_RANK[c.level]));
  if (top < LEVEL_RANK.medium) return [];
  return components.filter((c) => LEVEL_RANK[c.level] === top).map((c) => c.id);
}

// ---- time --------------------------------------------------------------------------------

/** Releases sooner than this after creation are templates or instant tags, not "shipping". */
export const MIN_RELEASE_AGE_DAYS = 7;
/** Fewer qualifying projects than this: "not enough data" instead of a number. */
export const MIN_TIME_SAMPLES = 8;

export interface Range {
  p25: number;
  median: number;
  p75: number;
}

export interface TimeEstimate {
  /** Days from repo creation to first release among similar projects that shipped. */
  daysToFirstRelease: Range | null;
  releasedSamples: number;
  /** Commits of similar finished projects (30+ commits and a release). */
  commits: Range | null;
  finishedSamples: number;
  /**
   * Fallback when too few projects tag releases (T2): commits needed ÷ commit pace. Computed
   * whenever there is data; the UI shows it only if daysToFirstRelease is null.
   */
  paceBased: PaceEstimate | null;
  explanation: string[];
}

export interface PaceEstimate {
  /** Weeks of work: effort quartiles divided by the median pace. */
  weeks: Range;
  /** Commits of similar projects with 30+ commits (a release is not required). */
  effortCommits: Range;
  effortSamples: number;
  /** Median commits per week of similar projects built in one burst. */
  commitsPerWeek: number;
  paceSamples: number;
}

/**
 * A repo whose whole history (creation to last push) fits in this many weeks was built in
 * one burst, so commits ÷ weeks is its build pace. Longer histories mix in months of
 * maintenance and would make the pace look slower than building is.
 */
export const BURST_MAX_WEEKS = 26;
/** Shorter than a week, or fewer commits than this, is too little history for a pace. */
export const BURST_MIN_WEEKS = 1;
export const BURST_MIN_COMMITS = 5;

const WEEK_MS = 7 * DAY_MS;

/** T2: effort (commits of substantial similar projects) ÷ pace (commits/week of burst-built ones). */
export function estimatePace(neighbours: readonly EstimationNeighbour[]): PaceEstimate | null {
  const effort = neighbours.flatMap((n) =>
    n.commitCount !== null && n.commitCount >= MIN_REFERENCE_COMMITS ? [n.commitCount] : [],
  );
  const paces = neighbours.flatMap((n) => {
    if (n.commitCount === null || n.pushedAt === null || n.commitCount < BURST_MIN_COMMITS)
      return [];
    const weeks = (n.pushedAt.getTime() - n.createdAt.getTime()) / WEEK_MS;
    return weeks >= BURST_MIN_WEEKS && weeks <= BURST_MAX_WEEKS ? [n.commitCount / weeks] : [];
  });
  if (effort.length < MIN_TIME_SAMPLES || paces.length < MIN_TIME_SAMPLES) return null;
  const effortCommits = range(effort);
  const commitsPerWeek = quantile(sortedAscending(paces), 0.5);
  return {
    weeks: {
      p25: effortCommits.p25 / commitsPerWeek,
      median: effortCommits.median / commitsPerWeek,
      p75: effortCommits.p75 / commitsPerWeek,
    },
    effortCommits,
    effortSamples: effort.length,
    commitsPerWeek,
    paceSamples: paces.length,
  };
}

function range(values: readonly number[]): Range {
  const sorted = sortedAscending(values);
  return {
    p25: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
  };
}

/** Finished by corpus signals alone: 30+ commits (as in M6) and at least one release. */
export function isFinished(n: EstimationNeighbour): boolean {
  return (n.commitCount ?? 0) >= MIN_REFERENCE_COMMITS && n.releaseCount > 0;
}

export function estimateTime(neighbours: readonly EstimationNeighbour[]): TimeEstimate {
  const days = neighbours.flatMap((n) => {
    if (!n.firstReleaseAt) return [];
    const d = (n.firstReleaseAt.getTime() - n.createdAt.getTime()) / DAY_MS;
    return d >= MIN_RELEASE_AGE_DAYS ? [d] : [];
  });
  const commits = neighbours.filter(isFinished).map((n) => n.commitCount!);
  const explanation = [
    `Measured on similar projects that published a release at least ${MIN_RELEASE_AGE_DAYS} days after the repo was created (earlier releases are usually templates).`,
    'Only projects that shipped are measured, and some projects never tag releases, so this is optimistic. Part-time builders should expect the upper end.',
  ];
  if (days.length < MIN_TIME_SAMPLES) {
    explanation.unshift(
      `Only ${days.length} similar ${days.length === 1 ? 'project has' : 'projects have'} a qualifying release; at least ${MIN_TIME_SAMPLES} are needed for a range.`,
    );
  }
  return {
    daysToFirstRelease: days.length >= MIN_TIME_SAMPLES ? range(days) : null,
    releasedSamples: days.length,
    commits: commits.length >= MIN_TIME_SAMPLES ? range(commits) : null,
    finishedSamples: commits.length,
    paceBased: estimatePace(neighbours),
    explanation,
  };
}

// ---- COCOMO baseline ---------------------------------------------------------------------

/** Basic COCOMO, organic mode (Boehm 1981): effort = A * KLOC^B person-months. */
export const COCOMO_ORGANIC_A = 2.4;
export const COCOMO_ORGANIC_B = 1.05;
/** schedule = C * effort^D months. */
export const COCOMO_ORGANIC_C = 2.5;
export const COCOMO_ORGANIC_D = 0.38;
/**
 * Bytes per line of code, to turn GitHub's per-language byte counts into lines. Measured on
 * 400 random source files per language from this repo's dependencies (2026-10-28):
 * TypeScript 32.4 (61.7k lines), TSX 33.5, JavaScript 44.2 (inflated by bundled files).
 * Includes blank and comment lines, which COCOMO excludes, so KLOC is slightly overstated.
 */
export const BYTES_PER_LINE = 35;
/** References used for KLOC (the nearest finished ones). */
export const COCOMO_REFERENCES = 15;
/** Fewer references with a size than this: no baseline. */
export const MIN_KLOC_SAMPLES = 5;
/** GitHub languages that are markup, styling, notebooks or build files, not code. */
export const NON_CODE_LANGUAGES: ReadonlySet<string> = new Set([
  'HTML',
  'CSS',
  'SCSS',
  'Sass',
  'Less',
  'Stylus',
  'Jupyter Notebook',
  'TeX',
  'Roff',
  'Rich Text Format',
  'PostScript',
  'Dockerfile',
  'Makefile',
  'Procfile',
  'Mermaid',
  'Markdown',
  'MDX',
]);

/** Thousands of code lines from a GitHub languages map (language -> bytes). */
export function codeKloc(languageBytes: Readonly<Record<string, number>>): number {
  const bytes = Object.entries(languageBytes)
    .filter(([lang]) => !NON_CODE_LANGUAGES.has(lang))
    .reduce((s, [, b]) => s + b, 0);
  return bytes / BYTES_PER_LINE / 1000;
}

export function cocomoOrganic(kloc: number): {
  effortPersonMonths: number;
  scheduleMonths: number;
} {
  if (!(kloc >= 0)) throw new RangeError(`kloc must be >= 0, got ${kloc}`);
  const effort = COCOMO_ORGANIC_A * kloc ** COCOMO_ORGANIC_B;
  return {
    effortPersonMonths: effort,
    scheduleMonths: effort === 0 ? 0 : COCOMO_ORGANIC_C * effort ** COCOMO_ORGANIC_D,
  };
}

export interface CocomoEstimate {
  kloc: Range;
  samples: number;
  effortPersonMonths: number;
  scheduleMonths: number;
  formula: string;
}

/** COCOMO on the median code size of similar finished projects. Null if too few sizes. */
export function estimateCocomo(klocSamples: readonly number[]): CocomoEstimate | null {
  const usable = klocSamples.filter((k) => k > 0);
  if (usable.length < MIN_KLOC_SAMPLES) return null;
  const kloc = range(usable);
  return {
    kloc,
    samples: usable.length,
    ...cocomoOrganic(kloc.median),
    formula: `effort = ${COCOMO_ORGANIC_A} × KLOC^${COCOMO_ORGANIC_B} person-months; schedule = ${COCOMO_ORGANIC_C} × effort^${COCOMO_ORGANIC_D} months`,
  };
}

// ---- cost --------------------------------------------------------------------------------

export interface Scenario {
  id: 'demo' | 'small_launch';
  label: string;
  usersPerMonth: number;
  requestsPerUser: number;
}

/** The two usage scenarios every cost estimate is computed for. */
export const COST_SCENARIOS: readonly Scenario[] = [
  { id: 'demo', label: 'Demo', usersPerMonth: 50, requestsPerUser: 20 },
  { id: 'small_launch', label: 'Small launch', usersPerMonth: 1_000, requestsPerUser: 30 },
];
/** Assumed LLM tokens per request: a prompt with some retrieved context, a short answer. */
export const LLM_INPUT_TOKENS_PER_REQUEST = 2_000;
export const LLM_OUTPUT_TOKENS_PER_REQUEST = 500;
/** Assumed Redis commands per request (session read, rate limit, a cache read and write...). */
export const REDIS_COMMANDS_PER_REQUEST = 5;
/** Paid per-unit APIs (e.g. X post reads): assumed units per request. */
export const SERVICE_UNITS_PER_REQUEST = 1;
/** Without a named LLM provider, LLM calls are priced with this one (the cheapest in the catalogue). */
export const DEFAULT_LLM_SERVICE: ServiceId = 'anthropic';

export interface CostLine {
  item: string;
  /** Monthly dollars; null when the price isn't in the catalogue. */
  usd: number | null;
  note: string;
  source: string;
  quality: SourceQuality;
}

export interface ScenarioCost extends Scenario {
  requests: number;
  lines: CostLine[];
  /** Sum of the priced lines. */
  knownTotalUsd: number;
  /** Some lines have no price, so the real total is higher than knownTotalUsd. */
  hasUnpriced: boolean;
  fitsFreeTiers: boolean;
}

function hostingLine(
  key: keyof typeof HOSTING,
  usd: number | null,
  note: string,
  item?: string,
): CostLine {
  const h = HOSTING[key];
  return { item: item ?? h.label, usd, note, source: h.source, quality: h.quality };
}

export function estimateCosts(
  pieces: readonly DeploymentPiece[],
  capabilities: readonly CapabilityId[],
  services: readonly ServiceId[],
): ScenarioCost[] {
  return COST_SCENARIOS.map((scenario) => {
    const requests = scenario.usersPerMonth * scenario.requestsPerUser;
    const demo = scenario.id === 'demo';
    const lines: CostLine[] = [];

    if (pieces.includes('frontend')) {
      lines.push(hostingLine('frontend', 0, HOSTING.frontend.freeNote));
    }
    // One container each for the API, the worker and a WebSocket server. A demo can run the
    // API on a free sleeping instance; a launch needs it always on.
    const containers: [DeploymentPiece, string][] = [
      ['api', 'API server'],
      ['worker', 'Background worker'],
      ['websocket', 'WebSocket server'],
    ];
    for (const [piece, item] of containers) {
      if (!pieces.includes(piece)) continue;
      const free = demo && piece === 'api';
      lines.push(
        hostingLine(
          'container',
          free ? 0 : HOSTING.container.paidMonthlyUsd,
          free ? HOSTING.container.freeNote : HOSTING.container.paidNote,
          `${item} (Render)`,
        ),
      );
    }
    if (pieces.includes('database')) {
      lines.push(hostingLine('database', 0, HOSTING.database.freeNote));
    }
    if (pieces.includes('cache_queue')) {
      const commands = requests * REDIS_COMMANDS_PER_REQUEST;
      const over = Math.max(0, commands - REDIS_FREE_COMMANDS_PER_MONTH);
      lines.push(
        hostingLine(
          'cache_queue',
          (over / 100_000) * REDIS_USD_PER_100K_COMMANDS,
          `${commands.toLocaleString('en-US')} commands (${REDIS_COMMANDS_PER_REQUEST} per request). ${HOSTING.cache_queue.freeNote}`,
        ),
      );
    }
    if (pieces.includes('object_storage')) {
      lines.push(hostingLine('object_storage', 0, HOSTING.object_storage.freeNote));
    }
    if (pieces.includes('gpu')) {
      lines.push(hostingLine('gpu', null, HOSTING.gpu.paidNote));
    }

    // LLM calls: each named provider, or the default one if the idea calls an LLM without naming it.
    const llmServices = services.filter((id) => SERVICES[id].price?.kind === 'llm');
    const needsLlm = capabilities.includes('llm');
    const pricedLlms = llmServices.length > 0 ? llmServices : needsLlm ? [DEFAULT_LLM_SERVICE] : [];
    for (const id of pricedLlms) {
      const s = SERVICES[id] as Service;
      if (s.price?.kind !== 'llm') continue;
      const perRequest =
        (LLM_INPUT_TOKENS_PER_REQUEST * s.price.inputPerMillionUsd +
          LLM_OUTPUT_TOKENS_PER_REQUEST * s.price.outputPerMillionUsd) /
        1_000_000;
      lines.push({
        item: `${s.label}: ${s.price.model}`,
        usd: requests * perRequest,
        note:
          `${requests.toLocaleString('en-US')} calls × (${LLM_INPUT_TOKENS_PER_REQUEST.toLocaleString('en-US')} input + ${LLM_OUTPUT_TOKENS_PER_REQUEST} output tokens).` +
          (llmServices.length === 0
            ? ' No provider named, so priced with the cheapest in the catalogue.'
            : ''),
        source: s.source,
        quality: s.quality,
      });
    }

    for (const id of services) {
      const s = SERVICES[id] as Service;
      if (s.price?.kind === 'llm') continue;
      if (s.price?.kind === 'unit') {
        const units = requests * SERVICE_UNITS_PER_REQUEST;
        lines.push({
          item: s.label,
          usd: units * s.price.usdPerUnit,
          note: `${units.toLocaleString('en-US')} × ${s.price.unit} at $${s.price.usdPerUnit}.`,
          source: s.source,
          quality: s.quality,
        });
      } else {
        lines.push({
          item: s.label,
          usd: s.access === 'free_tier' ? 0 : null,
          note: s.note,
          source: s.source,
          quality: s.quality,
        });
      }
    }

    const knownTotalUsd = lines.reduce((sum, l) => sum + (l.usd ?? 0), 0);
    const hasUnpriced = lines.some((l) => l.usd === null);
    return {
      ...scenario,
      requests,
      lines,
      knownTotalUsd,
      hasUnpriced,
      fitsFreeTiers: knownTotalUsd === 0 && !hasUnpriced,
    };
  });
}

// ---- the whole report --------------------------------------------------------------------

export interface RiskReportInput {
  capabilities: readonly CapabilityId[];
  services: readonly ServiceId[];
  mentionsDataset: boolean;
  /** Similar corpus projects (already filtered by similarity), nearest first. */
  similar: readonly EstimationNeighbour[];
  /** Early-stop rate of the whole corpus; null if not loaded. */
  corpusEarlyStop: EarlyStopRate | null;
  /** Code size (KLOC) of the nearest finished similar projects that have one. */
  klocSamples: readonly number[];
  now: Date;
}

export interface RiskReport {
  components: RiskComponent[];
  highest: RiskComponentId[];
  pieces: DeploymentPiece[];
  time: TimeEstimate;
  cocomo: CocomoEstimate | null;
  costs: ScenarioCost[];
}

export function buildRiskReport(input: RiskReportInput): RiskReport {
  const pieces = deploymentPieces(input.capabilities, input.services);
  const components = [
    assessCompletion(earlyStopRate(input.similar, input.now), input.corpusEarlyStop),
    assessScope(input.capabilities),
    assessThirdParty(input.services),
    assessDeployment(pieces),
    assessDataAvailability(input.capabilities, input.mentionsDataset),
  ];
  return {
    components,
    highest: highestRisks(components),
    pieces,
    time: estimateTime(input.similar),
    cocomo: estimateCocomo(input.klocSamples),
    costs: estimateCosts(pieces, input.capabilities, input.services),
  };
}

/** The finished projects whose code size feeds COCOMO: the nearest COCOMO_REFERENCES. */
export function cocomoReferences(similar: readonly EstimationNeighbour[]): EstimationNeighbour[] {
  return similar.filter(isFinished).slice(0, COCOMO_REFERENCES);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
