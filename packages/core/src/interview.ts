/**
 * Interview value (M8; design: docs/design/m8-interview-value.md).
 *
 * A rubric, not a prediction: there is no data on interview outcomes, and training a
 * predictor is a non-goal. Four sub-scores, each from an earlier milestone, combined with
 * fixed, stated weights; plus questions from a versioned bank and rule-based talking points.
 */
import { CAPABILITIES, type CapabilityId, type ServiceId } from './estimation-catalogue';
import type { RiskComponent, RiskComponentId } from './estimation';
import { clamp } from './math';

// ---- sub-scores --------------------------------------------------------------------------

/**
 * How much there is to discuss in an interview about each capability. Separate from the M7
 * scope weight: payments are a big scope but mostly integration, while search, realtime and
 * recommendations raise design questions (ranking, consistency, fan-out, cold start) that
 * can fill a whole interview. 1 = a standard library, 2 = real trade-offs, 3 = a design topic.
 */
export const INTERVIEW_DEPTH: Readonly<Record<CapabilityId, 0 | 1 | 2 | 3>> = {
  database: 1,
  auth: 1,
  payments: 2,
  realtime: 3,
  llm: 2,
  ml_training: 3,
  model_serving: 3,
  scraping: 2,
  mobile: 2,
  file_upload: 1,
  search: 3,
  notifications: 1,
  maps: 1,
  recommendations: 3,
  media: 3,
  background_jobs: 2,
};
/** Depth points that give a depth score of 100 (e.g. realtime + search + LLM + jobs + auth). */
export const DEPTH_FULL_POINTS = 10;

/** Feasibility starts at 100 and loses this much per high / medium M7 risk. */
export const FEASIBILITY_HIGH_PENALTY = 25;
export const FEASIBILITY_MEDIUM_PENALTY = 10;

export type SubScoreId = 'uniqueness' | 'depth' | 'feasibility' | 'completion';

/**
 * Composite weights. Depth weighs most (it is what interviewers dig into), uniqueness next
 * (it decides whether the project is remembered), completion over feasibility (a finished
 * project beats a finishable one). Missing sub-scores are left out and the rest rescaled.
 */
export const INTERVIEW_WEIGHTS: Readonly<Record<SubScoreId, number>> = {
  uniqueness: 0.3,
  depth: 0.35,
  feasibility: 0.15,
  completion: 0.2,
};

/** Sub-score at or above this is called a strength; at or below the other, a weak spot. */
export const STRENGTH_FROM = 70;
export const WEAK_SPOT_TO = 40;
/** At most this many questions are returned. */
export const MAX_QUESTIONS = 8;

export function depthScore(capabilities: readonly CapabilityId[]): {
  value: number;
  points: number;
} {
  const points = capabilities.reduce((sum, id) => sum + INTERVIEW_DEPTH[id], 0);
  return { value: Math.round(clamp((100 * points) / DEPTH_FULL_POINTS, 0, 100)), points };
}

export function feasibilityScore(risks: readonly RiskComponent[]): {
  value: number;
  high: number;
  medium: number;
} {
  const high = risks.filter((r) => r.level === 'high').length;
  const medium = risks.filter((r) => r.level === 'medium').length;
  const value = clamp(
    100 - FEASIBILITY_HIGH_PENALTY * high - FEASIBILITY_MEDIUM_PENALTY * medium,
    0,
    100,
  );
  return { value, high, medium };
}

export interface SubScore {
  id: SubScoreId;
  label: string;
  /** 0-100, or null when it can't be measured (and is then left out of the composite). */
  value: number | null;
  weight: number;
  /** Weight after rescaling over the available sub-scores (0 when value is null). */
  effectiveWeight: number;
  /** value × effectiveWeight: this sub-score's share of the composite, in points. */
  contribution: number;
  explanation: string;
}

export interface Question {
  id: string;
  question: string;
  /** Why an interviewer asks it. */
  why: string;
  /** What a good answer covers. */
  goodAnswer: string;
  /** What in the project triggered it, e.g. "capability:realtime". */
  trigger: string;
}

export interface TalkingPoint {
  kind: 'strength' | 'weak_spot';
  subScore: SubScoreId;
  text: string;
}

export interface InterviewInput {
  /** M3 uniqueness score; null before the corpus is calibrated. */
  uniqueness: number | null;
  /** Nearest existing project (owner/name or post title), used in an evidence question. */
  closestProject: string | null;
  capabilities: readonly CapabilityId[];
  services: readonly ServiceId[];
  /** M7 risk components. */
  risks: readonly RiskComponent[];
  /** M6 completion (0-1) for tracked projects; null for an idea. */
  completion: number | null;
}

export interface InterviewValue {
  /** Weighted mean of the available sub-scores, 0-100. */
  score: number;
  /** True when completion isn't measured: the score is the idea's potential. */
  potential: boolean;
  subScores: SubScore[];
  questions: Question[];
  talkingPoints: TalkingPoint[];
  formula: string;
}

const LABELS: Record<SubScoreId, string> = {
  uniqueness: 'Uniqueness',
  depth: 'Technical depth',
  feasibility: 'Feasibility',
  completion: 'Completion',
};

export function interviewValue(input: InterviewInput): InterviewValue {
  const depth = depthScore(input.capabilities);
  const feasibility = feasibilityScore(input.risks);
  const deep = topDepth(input.capabilities);

  const raw: { id: SubScoreId; value: number | null; explanation: string }[] = [
    {
      id: 'uniqueness',
      value: input.uniqueness,
      explanation:
        input.uniqueness === null
          ? 'Not available until the corpus is calibrated, so it is left out.'
          : 'The uniqueness score from the Similarity tab.',
    },
    {
      id: 'depth',
      value: depth.value,
      explanation:
        depth.points === 0
          ? 'No capabilities with design trade-offs were detected.'
          : `${depth.points} depth points (${DEPTH_FULL_POINTS} = 100)` +
            (deep.length > 0 ? `, mostly from ${joinList(deep)}.` : '.'),
    },
    {
      id: 'feasibility',
      value: feasibility.value,
      explanation: `100 − ${FEASIBILITY_HIGH_PENALTY} per high risk (${feasibility.high}) − ${FEASIBILITY_MEDIUM_PENALTY} per medium risk (${feasibility.medium}), from the Risk & cost tab.`,
    },
    {
      id: 'completion',
      value: input.completion === null ? null : Math.round(input.completion * 100),
      explanation:
        input.completion === null
          ? 'Measured only for tracked projects, so this score is the idea’s potential.'
          : 'Estimated completion against similar finished repos.',
    },
  ];

  const available = raw.reduce((s, r) => s + (r.value === null ? 0 : INTERVIEW_WEIGHTS[r.id]), 0);
  const subScores: SubScore[] = raw.map((r) => {
    const weight = INTERVIEW_WEIGHTS[r.id];
    const effectiveWeight = r.value === null || available === 0 ? 0 : weight / available;
    return {
      id: r.id,
      label: LABELS[r.id],
      value: r.value,
      weight,
      effectiveWeight,
      contribution: (r.value ?? 0) * effectiveWeight,
      explanation: r.explanation,
    };
  });
  const score = Math.round(
    clamp(
      subScores.reduce((s, x) => s + x.contribution, 0),
      0,
      100,
    ),
  );

  return {
    score,
    potential: input.completion === null,
    subScores,
    questions: selectQuestions(input),
    talkingPoints: talkingPoints(subScores, deep, input),
    formula: subScores
      .filter((s) => s.value !== null)
      .map((s) => `${Math.round(s.effectiveWeight * 100)}% × ${lowerFirst(s.label)}`)
      .join(' + '),
  };
}

/** The (up to two) capabilities with the most depth, as lower-case labels. */
function topDepth(capabilities: readonly CapabilityId[]): string[] {
  return [...capabilities]
    .filter((id) => INTERVIEW_DEPTH[id] >= 2)
    .sort((a, b) => INTERVIEW_DEPTH[b] - INTERVIEW_DEPTH[a])
    .slice(0, 2)
    .map((id) => lowerFirst(CAPABILITIES[id].label));
}

// ---- questions ---------------------------------------------------------------------------

type QuestionTemplate = Omit<Question, 'id' | 'trigger'>;

/** One question per capability. Versioned with the catalogue; every capability has one. */
export const CAPABILITY_QUESTIONS: Readonly<Record<CapabilityId, QuestionTemplate>> = {
  database: {
    question: 'Walk me through your data model. Which queries did you design the indexes for?',
    why: 'Checks that the schema came from how the data is used, not from habit.',
    goodAnswer:
      'Main tables and relations, the hottest queries, the indexes behind them, and one thing you would model differently now.',
  },
  auth: {
    question:
      'How do sessions work in your app, and what stops one user from reading another user’s data?',
    why: 'Authorisation bugs are the most common serious flaw in student projects.',
    goodAnswer:
      'Session vs token choice, where the user id comes from on each request, and that every query is scoped by it (with a test proving it).',
  },
  payments: {
    question: 'What happens if the payment webhook arrives twice, or never arrives?',
    why: 'Payments test idempotency and failure handling, not just calling an SDK.',
    goodAnswer:
      'Idempotency keys or event ids stored once, signature verification, and a reconciliation path for missed events.',
  },
  realtime: {
    question: 'Two users edit the same thing at the same moment. What does each of them see?',
    why: 'Realtime features are really about consistency and conflict resolution.',
    goodAnswer:
      'The transport (WebSockets etc.), who is the source of truth, how conflicts resolve (last write wins, OT/CRDT), and reconnect behaviour.',
  },
  llm: {
    question:
      'How do you know your LLM feature gives good answers, and what does one request cost?',
    why: 'Separates a demo from an engineered feature: evaluation, cost and failure modes.',
    goodAnswer:
      'A small eval set or checks, token cost per request, latency, caching, and handling of wrong or unsafe output (including prompt injection).',
  },
  ml_training: {
    question: 'Where did your training data come from, and how do you know the model generalises?',
    why: 'Data and evaluation matter more than the architecture in most ML interviews.',
    goodAnswer:
      'Data source and labelling, the train/validation/test split, a baseline you beat, and the metric you chose and why.',
  },
  model_serving: {
    question:
      'Why host the model yourself instead of calling an API, and what does it cost to keep it running?',
    why: 'Self-hosting is a trade-off between cost, latency, privacy and operations work.',
    goodAnswer:
      'The reason (privacy, cost at volume, offline), hardware needs, cold starts, and the break-even point against an API.',
  },
  scraping: {
    question: 'What happens when the site you scrape changes its layout or blocks you?',
    why: 'Scrapers fail silently; interviewers look for monitoring and respect for terms.',
    goodAnswer:
      'Selectors with checks that alert on empty results, rate limiting and caching, robots.txt and terms, and a fallback.',
  },
  mobile: {
    question: 'How does your app behave offline or on a slow connection?',
    why: 'Mobile is mostly about unreliable networks and app-store constraints.',
    goodAnswer:
      'Local storage or caching, optimistic updates and sync, and how releases and updates reach users.',
  },
  file_upload: {
    question: 'How do you handle a 500 MB upload, or a file that isn’t what it claims to be?',
    why: 'Uploads touch limits, storage and security in one feature.',
    goodAnswer:
      'Size and type validation on the server, direct-to-storage uploads, and keeping files out of the web server.',
  },
  search: {
    question:
      'How do you rank results, and how would you tell whether a change made search better?',
    why: 'Search is a design topic: relevance, indexing and measurement.',
    goodAnswer:
      'Keyword vs semantic search (or hybrid), how the index stays up to date, and an offline measure such as precision on labelled queries.',
  },
  notifications: {
    question: 'How do you avoid sending a notification twice, or at 3 a.m.?',
    why: 'Notifications test background processing and user-facing reliability.',
    goodAnswer:
      'A queue with retries and deduplication, scheduling by time zone, and unsubscribe handling.',
  },
  maps: {
    question: 'How do you find "nearby" items efficiently as the data grows?',
    why: 'Location features hide a spatial-indexing problem.',
    goodAnswer:
      'A geospatial index (PostGIS, geohash), bounding-box filtering before exact distance, and API quota limits.',
  },
  recommendations: {
    question: 'What does a brand-new user see, before you have any data about them?',
    why: 'The cold-start problem is the classic recommender question.',
    goodAnswer:
      'A fallback (popular or content-based items), how feedback is collected, and how you would measure a better recommendation.',
  },
  media: {
    question: 'What is the end-to-end latency of your stream, and what drives it?',
    why: 'Media features are about bandwidth, latency and scaling fan-out.',
    goodAnswer:
      'Protocol choice (WebRTC, HLS), TURN/SFU or CDN, encoding, and what breaks first with more viewers.',
  },
  background_jobs: {
    question: 'A background job crashes halfway. What happens to its work?',
    why: 'Checks understanding of retries, idempotency and at-least-once delivery.',
    goodAnswer:
      'A queue with retries and backoff, idempotent job handlers, and how failed jobs are seen and replayed.',
  },
};

/** Questions about services whose access or cost model is the interesting part. */
export const SERVICE_QUESTIONS: Readonly<Partial<Record<ServiceId, QuestionTemplate>>> = {
  x_api: {
    question: 'The X API is paid per request. How does your design keep that bill bounded?',
    why: 'Shows awareness of third-party cost and rate limits.',
    goodAnswer:
      'Caching, batching, per-user quotas, and what the product does when the budget runs out.',
  },
  reddit_api: {
    question:
      'Reddit’s API needs approval and has rate limits. What if access is refused or revoked?',
    why: 'Tests dependency risk thinking.',
    goodAnswer:
      'Rate-limit handling, storing only what the terms allow, and a degraded mode without the source.',
  },
  stripe: {
    question: 'How do you test payments without charging real cards?',
    why: 'Testing external integrations is a common follow-up.',
    goodAnswer:
      'Test mode keys, the CLI or fixtures to replay webhooks, and keeping test and live config separate.',
  },
};

/** Questions every project can be asked, used to fill up the list. */
export const GENERIC_QUESTIONS: readonly (QuestionTemplate & { id: string })[] = [
  {
    id: 'generic:tradeoff',
    question: 'What was the hardest technical decision in this project, and what did you give up?',
    why: 'The most common project question: it shows judgement, not just output.',
    goodAnswer: 'Two real options, the criteria, the choice, and its cost, ideally with numbers.',
  },
  {
    id: 'generic:scale',
    question: 'What breaks first if usage grows 100×?',
    why: 'Checks that you know where your system’s limits are.',
    goodAnswer:
      'The first bottleneck (database, an API limit, one process), how you know, and the next step.',
  },
  {
    id: 'generic:testing',
    question: 'How do you know it works? What is tested automatically?',
    why: 'Testing habits separate projects from prototypes.',
    goodAnswer:
      'Which parts have unit or integration tests, what runs in CI, and one bug the tests caught.',
  },
  {
    id: 'generic:redo',
    question: 'If you started again tomorrow, what would you do differently?',
    why: 'Shows reflection and honesty about mistakes.',
    goodAnswer: 'One concrete technical change and one process change, with the reason.',
  },
];

const RISK_QUESTIONS: Partial<Record<RiskComponentId, QuestionTemplate>> = {
  deployment: {
    question: 'Draw your deployment: what runs where, and what happens when one piece goes down?',
    why: 'Several hosted pieces invite questions about failure and operations.',
    goodAnswer:
      'Each service and its host, how they talk, health checks, and which failures users notice.',
  },
  completion: {
    question: 'Many similar projects were abandoned early. How did you keep the scope finishable?',
    why: 'Interviewers value finishing; similar projects often stall.',
    goodAnswer: 'What you cut, the minimum version you shipped first, and how you prioritised.',
  },
};

/**
 * Up to MAX_QUESTIONS: the evidence question (closest existing project) first, then
 * capability questions by depth, then service and risk questions, then generic ones.
 */
export function selectQuestions(input: InterviewInput): Question[] {
  const out: Question[] = [];
  if (input.closestProject) {
    out.push({
      id: 'evidence:closest',
      trigger: 'similarity',
      question: `The closest existing project is ${input.closestProject}. What does yours do that it doesn’t?`,
      why: 'Interviewers often search for similar projects; a clear difference makes yours memorable.',
      goodAnswer:
        'One or two concrete differences (a feature, a design choice, a measured result), not just "mine is better".',
    });
  }
  const caps = [...input.capabilities].sort((a, b) => INTERVIEW_DEPTH[b] - INTERVIEW_DEPTH[a]);
  for (const id of caps) {
    if (INTERVIEW_DEPTH[id] === 0) continue;
    out.push({ id: `capability:${id}`, trigger: `capability:${id}`, ...CAPABILITY_QUESTIONS[id] });
  }
  for (const id of input.services) {
    const q = SERVICE_QUESTIONS[id];
    if (q) out.push({ id: `service:${id}`, trigger: `service:${id}`, ...q });
  }
  for (const r of input.risks) {
    const q = RISK_QUESTIONS[r.id];
    if (q && r.level === 'high') out.push({ id: `risk:${r.id}`, trigger: `risk:${r.id}`, ...q });
  }
  // Keep room for at least two generic questions: they are the ones asked most often.
  const specific = out.slice(0, MAX_QUESTIONS - 2);
  const generic = GENERIC_QUESTIONS.map(({ id, ...q }) => ({ id, trigger: 'generic', ...q }));
  return [...specific, ...generic].slice(0, MAX_QUESTIONS);
}

// ---- talking points ----------------------------------------------------------------------

function talkingPoints(
  subScores: readonly SubScore[],
  deep: readonly string[],
  input: InterviewInput,
): TalkingPoint[] {
  const out: TalkingPoint[] = [];
  for (const s of subScores) {
    if (s.value === null) continue;
    const strong = s.value >= STRENGTH_FROM;
    const weak = s.value <= WEAK_SPOT_TO;
    if (!strong && !weak) continue;
    const text = TALKING_POINT_TEXT[s.id](strong, deep, input);
    out.push({ kind: strong ? 'strength' : 'weak_spot', subScore: s.id, text });
  }
  return out;
}

const TALKING_POINT_TEXT: Record<
  SubScoreId,
  (strong: boolean, deep: readonly string[], input: InterviewInput) => string
> = {
  uniqueness: (strong, _deep, input) =>
    strong
      ? 'Few projects like this exist: lead with what makes it different.'
      : `Many similar projects exist${input.closestProject ? ` (closest: ${input.closestProject})` : ''}: prepare a clear answer to "how is yours different?".`,
  depth: (strong, deep) =>
    strong
      ? `Plenty to discuss${deep.length > 0 ? `: ${joinList(deep)} each support a design conversation` : ''}.`
      : 'Few hard engineering problems detected: one deeper feature (search, realtime, background processing) would give interviewers more to dig into.',
  feasibility: (strong) =>
    strong
      ? 'Realistic scope for one person: you can likely finish and polish it.'
      : 'Several high risks (see Risk & cost): cut scope until a first version can ship, then extend.',
  completion: (strong) =>
    strong
      ? 'Close to what similar finished projects have: a working, complete project is the strongest evidence.'
      : 'Far from what similar finished projects have: the missing pieces on the project page are the quickest wins.',
};

/** "Realtime updates" -> "realtime updates", but "LLM calls" keeps its acronym. */
export function lowerFirst(label: string): string {
  return /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
