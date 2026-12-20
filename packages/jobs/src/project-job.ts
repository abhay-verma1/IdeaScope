import {
  buildRiskReport,
  CATALOGUE_CHECKED_AT,
  cocomoReferences,
  computeCompletion,
  detectFeatures,
  ESTIMATION_NEIGHBOURS,
  estimationThreshold,
  interviewValue,
  toEstimationNeighbours,
  effortComparison,
  extractComponents,
  hygieneIssues,
  isMatureReference,
  layoutSuggestions,
  MIN_REFERENCE_COMMITS,
  REFERENCE_COUNT,
  scoreUniqueness,
  UNIQUENESS_K,
  type Calibration,
  verifyTestsComponent,
  type EarlyStopRate,
  type EstimationNeighbour,
  type RepoSnapshot,
} from '@ideascope/core';
import type { StructureFeatures } from '@ideascope/analysis';
import type { EstimationStats, SimilarDocumentRow } from '@ideascope/db';
import { buildIdeaText } from '@ideascope/embeddings';
import {
  detectionText,
  repoFullNameFromUrl,
  type IdeaInput,
  type ProjectAnalysisResult,
  type RiskEstimate,
} from '@ideascope/shared';

/** Nearest corpus repos considered as candidate references. */
export const CANDIDATE_NEIGHBOURS = 60;
/** At most this many uncached reference repos are fetched from GitHub per analysis. */
export const MAX_REFERENCE_FETCHES = 30;
/** Cached reference snapshots are reused for this long. */
export const SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Structure of the analysed files, plus whether the analysis covered only a sample. */
export type AnalysedStructure = StructureFeatures & { truncated: boolean };

/** The user's repo is missing, private or empty: retrying can't fix that. */
export class RepoUnavailableError extends Error {
  constructor(fullName: string) {
    super(
      `Couldn't read github.com/${fullName}. Check the link, and that the repo is public and not empty.`,
    );
    this.name = 'RepoUnavailableError';
  }
}

export interface ProjectAnalysisDeps {
  fetchSnapshot: (fullName: string) => Promise<RepoSnapshot | null>;
  cachedSnapshots: (fullNames: string[], freshAfter: Date) => Promise<Map<string, RepoSnapshot>>;
  saveSnapshot: (fullName: string, snapshot: RepoSnapshot) => Promise<void>;
  maxInputChars: number;
  /** Embedding model name (picks the model's evaluated similarity cut-off). */
  model: string;
  embedIdea: (text: string) => Promise<number[]>;
  nearest: (vector: number[], limit: number) => Promise<SimilarDocumentRow[]>;
  repoStats: (documentIds: number[]) => Promise<Map<number, { commitCount: number | null }>>;
  calibration: () => Promise<Calibration | null>;
  /** M7 estimate inputs (same sources as POST /risk). */
  estimationStats: (documentIds: number[]) => Promise<Map<number, EstimationStats>>;
  corpusEarlyStop: () => Promise<EarlyStopRate>;
  kloc: (fullNames: string[]) => Promise<number[]>;
  now: () => number;
  log: (message: string) => void;
  /** JS/TS code structure of a repo's selected files (M9); null when there is no JS/TS source. */
  structure: (fullName: string, paths: readonly string[]) => Promise<AnalysedStructure | null>;
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/**
 * One analysis of a tracked project (design: docs/design/m6-completion.md):
 * fetch the repo -> find similar finished repos -> compare components -> report.
 * Projects marked without a repo get the idea-level analysis only.
 */
export async function runProjectAnalysis(
  input: { idea: IdeaInput; repoFullName: string | null },
  deps: ProjectAnalysisDeps,
): Promise<ProjectAnalysisResult> {
  if (input.repoFullName === null) return runIdeaAnalysis(input.idea, deps);
  return runRepoAnalysis({ idea: input.idea, repoFullName: input.repoFullName }, deps);
}

/**
 * An idea marked as a project before any code exists: uniqueness, risk/time/cost and
 * interview value from the idea text, the same as the analyze page shows. Completion,
 * structure and references need a repo, so they are left empty until one is connected.
 */
async function runIdeaAnalysis(
  idea: IdeaInput,
  deps: ProjectAnalysisDeps,
): Promise<ProjectAnalysisResult> {
  const vector = await deps.embedIdea(buildIdeaText(idea, deps.maxInputChars));
  const neighbours = (await deps.nearest(vector, ESTIMATION_NEIGHBOURS)).filter(
    (r) => r.source === 'github',
  );
  const calibration = await deps.calibration();
  const uniqueness = uniquenessScore(idea, neighbours, calibration);
  const estimate = await estimateForProject(idea, [], neighbours, calibration, deps);
  const interview = interviewValue({
    uniqueness,
    closestProject: neighbours[0] ? nameOfRow(neighbours[0]) : null,
    capabilities: estimate.used.capabilities,
    services: estimate.used.services,
    risks: estimate.report.components,
    completion: null,
  });
  deps.log(`idea "${idea.title}": analysed without a repo`);
  return {
    repo: null,
    completion: null,
    effort: null,
    references: [],
    layout: [],
    hygiene: [],
    structure: null,
    uniqueness: { score: uniqueness },
    estimate,
    interview,
  };
}

const nameOfRow = (r: SimilarDocumentRow) => repoFullNameFromUrl(r.url) ?? r.title.toLowerCase();

/** Uniqueness re-measured on the current text, scored like M3. */
function uniquenessScore(
  idea: IdeaInput,
  neighbours: readonly SimilarDocumentRow[],
  calibration: Calibration | null,
): number | null {
  const top = neighbours.slice(0, UNIQUENESS_K).map((r) => r.similarity);
  return calibration && top.length > 0
    ? scoreUniqueness({
        neighbourSimilarities: top,
        calibration,
        ideaWordCount: words([idea.title, idea.description].join(' ')),
      }).score
    : null;
}

async function runRepoAnalysis(
  input: { idea: IdeaInput; repoFullName: string },
  deps: ProjectAnalysisDeps,
): Promise<ProjectAnalysisResult> {
  // 1. The user's repo, always fresh: it is the thing that changes between analyses.
  const user = await deps.fetchSnapshot(input.repoFullName);
  if (!user) throw new RepoUnavailableError(input.repoFullName);
  await deps.saveSnapshot(input.repoFullName, user);

  // 2. Similar corpus repos, using the repo's current README so the comparison follows the
  //    project as it grows past the original idea.
  const text = buildIdeaText(
    { ...input.idea, readme: user.readme ?? input.idea.readme },
    deps.maxInputChars,
  );
  const vector = await deps.embedIdea(text);
  // Enough neighbours for the M7 estimate; the M6 comparison uses the nearest 60 of them.
  const neighbours = (
    await deps.nearest(vector, Math.max(CANDIDATE_NEIGHBOURS, ESTIMATION_NEIGHBOURS))
  ).filter((r) => r.source === 'github' && repoFullNameFromUrl(r.url) !== input.repoFullName);

  // 3. Candidates with enough history, by counts the crawl already stored (no API calls).
  const nearest = neighbours.slice(0, CANDIDATE_NEIGHBOURS);
  const stats = await deps.repoStats(nearest.map((r) => r.documentId));
  const candidates = nearest.filter(
    (r) => (stats.get(r.documentId)?.commitCount ?? 0) >= MIN_REFERENCE_COMMITS,
  );

  // 4. Snapshots: cache first, then GitHub for at most MAX_REFERENCE_FETCHES repos.
  const nameOf = nameOfRow;
  const cached = await deps.cachedSnapshots(
    candidates.map(nameOf),
    new Date(deps.now() - SNAPSHOT_MAX_AGE_MS),
  );
  const references: { row: SimilarDocumentRow; snapshot: RepoSnapshot }[] = [];
  let fetches = 0;
  for (const row of candidates) {
    if (references.length === REFERENCE_COUNT) break;
    const name = nameOf(row);
    let snapshot = cached.get(name) ?? null;
    if (!snapshot && fetches < MAX_REFERENCE_FETCHES) {
      fetches++;
      snapshot = await deps.fetchSnapshot(name);
      if (snapshot) await deps.saveSnapshot(name, snapshot);
    }
    if (snapshot && isMatureReference(snapshot)) references.push({ row, snapshot });
  }
  deps.log(
    `${input.repoFullName}: ${references.length} references (${fetches} fetched from GitHub)`,
  );

  // 5. Code structure (M9, JS/TS only), then compare. Analysis catches placeholder tests:
  //    test files with no test cases don't count as "has tests".
  const structure = await deps.structure(input.repoFullName, user.paths);
  const verified = verifyTestsComponent(extractComponents(user), structure?.tests.cases ?? null);
  const completion = computeCompletion(
    verified.components,
    references.map((r) => extractComponents(r.snapshot)),
  );
  const effort = effortComparison(
    user.commitCount,
    references.flatMap((r) => (r.snapshot.commitCount === null ? [] : [r.snapshot.commitCount])),
  );

  // 6. Uniqueness, re-measured on the current README (scored like M3).
  const calibration = await deps.calibration();
  const uniqueness = uniquenessScore(input.idea, neighbours, calibration);

  // 7. Risk, time and cost (M7): the analyze page's estimate, plus the repo's real dependencies.
  const estimate = await estimateForProject(
    input.idea,
    user.dependencies,
    neighbours,
    calibration,
    deps,
  );

  // 8. Interview value (M8), with completion measured.
  const interview = interviewValue({
    uniqueness,
    closestProject: neighbours[0] ? nameOf(neighbours[0]) : null,
    capabilities: estimate.used.capabilities,
    services: estimate.used.services,
    risks: estimate.report.components,
    completion: completion.completion,
  });

  return {
    structure: structure ? { ...structure, testsDowngraded: verified.downgraded } : null,
    estimate,
    interview,
    repo: {
      fullName: input.repoFullName,
      commitCount: user.commitCount,
      treeTruncated: user.treeTruncated,
    },
    completion: {
      value: completion.completion,
      confidence: completion.confidence,
      expected: completion.expected,
      missing: completion.missing,
    },
    effort,
    references: references.map((r) => ({
      fullName: nameOf(r.row),
      url: r.row.url,
      similarity: r.row.similarity,
      commitCount: r.snapshot.commitCount,
    })),
    layout: layoutSuggestions(
      user.paths,
      references.map((r) => r.snapshot.paths),
    ),
    hygiene: hygieneIssues(user),
    uniqueness: { score: uniqueness },
  };
}

async function estimateForProject(
  idea: IdeaInput,
  dependencies: readonly string[],
  neighbours: readonly SimilarDocumentRow[],
  calibration: Calibration | null,
  deps: ProjectAnalysisDeps,
): Promise<RiskEstimate> {
  const detected = detectFeatures(detectionText(idea), dependencies);
  const notes: string[] = [];
  let similar: EstimationNeighbour[] = [];
  if (calibration) {
    const threshold = estimationThreshold(calibration, deps.model);
    const past = neighbours.filter((r) => r.similarity >= threshold);
    similar = toEstimationNeighbours(
      past,
      await deps.estimationStats(past.map((r) => r.documentId)),
      threshold,
    );
  } else {
    notes.push(
      'The corpus is still being indexed, so completion risk and time estimates are not available yet.',
    );
  }
  const references = cocomoReferences(similar);
  const capabilities = detected.capabilities.map((c) => c.id);
  const services = detected.services.map((s) => s.id);
  return {
    detected,
    used: { capabilities, services },
    report: buildRiskReport({
      capabilities,
      services,
      mentionsDataset: detected.mentionsDataset,
      similar,
      corpusEarlyStop: similar.length > 0 ? await deps.corpusEarlyStop() : null,
      klocSamples: references.length > 0 ? await deps.kloc(references.map((r) => r.fullName)) : [],
      now: new Date(deps.now()),
    }),
    similarProjects: similar.length,
    notes,
    catalogueCheckedAt: CATALOGUE_CHECKED_AT,
  };
}
