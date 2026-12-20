export interface RepoSnapshot {
  paths: readonly string[];
  dependencies: readonly string[];
  readme: string | null;
  homepage: string | null;
  hasLicense: boolean;
  commitCount: number | null;
  releaseCount: number;
  treeTruncated: boolean;
}

export interface ComponentDef {
  id: string;
  label: string;
  why: string;
}

const anyPath = (paths: readonly string[], re: RegExp) => paths.some((p) => re.test(p));
const README_SECTION = (words: string) => new RegExp(`^#{1,4}\\s*(?:${words})\\b`, 'im');

export const GENERIC_COMPONENTS: readonly (ComponentDef & {
  detect: (s: RepoSnapshot) => boolean;
})[] = [
  {
    id: 'tests',
    label: 'Automated tests',
    why: 'Shows the code works and keeps it working as it changes.',
    detect: (s) =>
      anyPath(
        s.paths,
        /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(py|go)$|(^|\/)(pytest\.ini|conftest\.py)$/i,
      ),
  },
  {
    id: 'ci',
    label: 'Continuous integration',
    why: 'Runs checks on every push; reviewers look for it.',
    detect: (s) =>
      anyPath(
        s.paths,
        /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$|^\.circleci\/|(^|\/)Jenkinsfile$/,
      ),
  },
  {
    id: 'container',
    label: 'Docker setup',
    why: 'Lets anyone run the project with one command.',
    detect: (s) => anyPath(s.paths, /(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/),
  },
  {
    id: 'deploy_config',
    label: 'Deployment config',
    why: 'Shows the project is set up to be deployed, not just run locally.',
    detect: (s) =>
      anyPath(
        s.paths,
        /(^|\/)(vercel\.json|netlify\.toml|Procfile|fly\.toml|render\.yaml|app\.yaml|railway\.json)$|(^|\/)(k8s|kubernetes|helm)\//,
      ),
  },
  {
    id: 'deployed_demo',
    label: 'Live demo link',
    why: 'Interviewers can try the project without cloning it.',
    detect: (s) => Boolean(s.homepage && /^https?:\/\//.test(s.homepage)),
  },
  {
    id: 'env_template',
    label: 'Environment template',
    why: 'Documents the required settings without committing secrets.',
    detect: (s) => anyPath(s.paths, /(^|\/)\.env\.(example|sample|template)$/),
  },
  {
    id: 'lint',
    label: 'Linting / formatting',
    why: 'Keeps style consistent; a sign of a maintained codebase.',
    detect: (s) =>
      anyPath(
        s.paths,
        /(^|\/)(\.eslintrc[^/]*|eslint\.config\.[cm]?[jt]s|\.prettierrc[^/]*|ruff\.toml|\.ruff\.toml|\.flake8|\.pylintrc)$/,
      ) ||
      s.dependencies.some((d) =>
        ['eslint', 'prettier', 'ruff', 'black', 'flake8', 'pylint'].includes(d),
      ),
  },
  {
    id: 'types',
    label: 'Static type checking',
    why: 'Catches whole classes of bugs before running the code.',
    detect: (s) =>
      anyPath(s.paths, /(^|\/)(tsconfig\.json|mypy\.ini)$/) || s.dependencies.includes('mypy'),
  },
  {
    id: 'migrations',
    label: 'Database migrations',
    why: 'Schema changes are versioned and repeatable.',
    detect: (s) => anyPath(s.paths, /(^|\/)(migrations|alembic|prisma|drizzle)\//),
  },
  {
    id: 'readme_setup',
    label: 'README setup instructions',
    why: 'Someone new can install and run it.',
    detect: (s) =>
      Boolean(
        s.readme &&
        README_SECTION(
          'installation|install|setup|getting started|how to run|usage|run locally',
        ).test(s.readme),
      ),
  },
  {
    id: 'readme_visuals',
    label: 'Screenshots or demo GIF in README',
    why: 'Shows the result at a glance.',
    detect: (s) => Boolean(s.readme && /!\[[^\]]*\]\(|<img\s/i.test(s.readme)),
  },
  {
    id: 'docs',
    label: 'Extra documentation',
    why: 'Architecture or contribution docs beyond the README.',
    detect: (s) => anyPath(s.paths, /^docs\/|(^|\/)(CONTRIBUTING|ARCHITECTURE)\.md$/i),
  },
  {
    id: 'license',
    label: 'License',
    why: 'Says how others may use the code.',
    detect: (s) => s.hasLicense || anyPath(s.paths, /^(LICENSE|LICENCE|COPYING)(\.[a-z]+)?$/i),
  },
];

export const DEPENDENCY_ROLES: Readonly<
  Record<string, { label: string; why: string; packages: readonly string[] }>
> = {
  llm_sdk: {
    label: 'LLM SDK',
    why: 'Calls a language model.',
    packages: [
      'openai',
      'anthropic',
      '@anthropic-ai/sdk',
      'langchain',
      'langchain-openai',
      'langchain-community',
      'langchain-core',
      '@langchain/openai',
      '@langchain/core',
      'llama-index',
      'google-generativeai',
      '@google/generative-ai',
      'groq',
      'groq-sdk',
      'ollama',
      'transformers',
      'ai',
    ],
  },
  vector_store: {
    label: 'Vector store',
    why: 'Stores embeddings for semantic search.',
    packages: [
      'faiss-cpu',
      'faiss-gpu',
      'faiss',
      'chromadb',
      'pinecone-client',
      'pinecone',
      '@pinecone-database/pinecone',
      'qdrant-client',
      '@qdrant/js-client-rest',
      'weaviate-client',
      'pgvector',
      'pymilvus',
      'lancedb',
    ],
  },
  document_parsing: {
    label: 'Document parsing',
    why: 'Reads PDFs and other documents.',
    packages: [
      'pypdf',
      'pypdf2',
      'pdfplumber',
      'pymupdf',
      'pdf-parse',
      'pdfjs-dist',
      'unstructured',
      'python-docx',
      'docx2txt',
      'mammoth',
    ],
  },
  database: {
    label: 'Database layer',
    why: 'Persists data properly.',
    packages: [
      'prisma',
      '@prisma/client',
      'mongoose',
      'mongodb',
      'sqlalchemy',
      'pg',
      'mysql2',
      'sequelize',
      'typeorm',
      'drizzle-orm',
      'psycopg2',
      'psycopg2-binary',
      'psycopg',
      'pymongo',
      'redis',
      'ioredis',
      'firebase',
      'firebase-admin',
      '@supabase/supabase-js',
      'supabase',
    ],
  },
  auth: {
    label: 'Authentication',
    why: 'Lets users sign in securely.',
    packages: [
      'next-auth',
      '@auth/core',
      'passport',
      'jsonwebtoken',
      'bcrypt',
      'bcryptjs',
      'flask-login',
      'flask-jwt-extended',
      'django-allauth',
      '@clerk/nextjs',
      'firebase-auth',
      'python-jose',
      'passlib',
    ],
  },
  web_api: {
    label: 'Web API framework',
    why: 'Serves a backend API.',
    packages: [
      'express',
      'fastify',
      '@nestjs/core',
      'koa',
      'hono',
      'fastapi',
      'flask',
      'django',
      'djangorestframework',
      'starlette',
    ],
  },
  realtime: {
    label: 'Realtime updates',
    why: 'Pushes live changes to users.',
    packages: [
      'socket.io',
      'socket.io-client',
      'ws',
      'pusher',
      'pusher-js',
      'channels',
      'python-socketio',
      'flask-socketio',
      '@supabase/realtime-js',
    ],
  },
  charts: {
    label: 'Charts / visualisation',
    why: 'Shows data visually.',
    packages: [
      'chart.js',
      'react-chartjs-2',
      'recharts',
      'd3',
      'plotly',
      'plotly.js',
      'matplotlib',
      'seaborn',
      'altair',
      'apexcharts',
    ],
  },
  payments: {
    label: 'Payments',
    why: 'Takes payments.',
    packages: ['stripe', '@stripe/stripe-js', 'razorpay', 'paypal-rest-sdk'],
  },
  ui_app: {
    label: 'Python UI app framework',
    why: 'Gives the project a usable interface.',
    packages: ['streamlit', 'gradio', 'chainlit'],
  },
  validation: {
    label: 'Input validation',
    why: 'Rejects bad input at the edges.',
    packages: ['zod', 'joi', 'yup', 'pydantic', 'marshmallow', 'class-validator'],
  },
};

export const GENERIC_DEPENDENCIES: ReadonlySet<string> = new Set([
  'react',
  'react-dom',
  'react-scripts',
  'next',
  'vue',
  'vite',
  'typescript',
  'webpack',
  'webpack-cli',
  'babel-loader',
  'nodemon',
  'dotenv',
  'python-dotenv',
  'cors',
  'axios',
  'requests',
  'numpy',
  'pandas',
  'setuptools',
  'wheel',
  'pip',
  'jest',
  'vitest',
  'pytest',
  'mocha',
  'chai',
  'eslint',
  'prettier',
  'ruff',
  'black',
  'flake8',
  'pylint',
  'mypy',
  'tailwindcss',
  'postcss',
  'autoprefixer',
  'web-vitals',
  'concurrently',
  'uvicorn',
  'gunicorn',
]);

const PACKAGE_TO_ROLE: ReadonlyMap<string, string> = new Map(
  Object.entries(DEPENDENCY_ROLES).flatMap(([role, def]) =>
    def.packages.map((p) => [p, role] as const),
  ),
);

export function describeComponent(id: string): ComponentDef {
  const generic = GENERIC_COMPONENTS.find((c) => c.id === id);
  if (generic) return { id, label: generic.label, why: generic.why };
  if (id.startsWith('role:')) {
    const role = DEPENDENCY_ROLES[id.slice(5)];
    if (role) return { id, label: role.label, why: role.why };
  }
  const name = id.startsWith('dep:') ? id.slice(4) : id;
  return { id, label: `\`${name}\` library`, why: 'Used by most similar finished projects.' };
}

export function extractComponents(snapshot: RepoSnapshot): Set<string> {
  const ids = new Set<string>();
  for (const c of GENERIC_COMPONENTS) if (c.detect(snapshot)) ids.add(c.id);
  for (const dep of snapshot.dependencies) {
    if (dep.startsWith('@types/') || GENERIC_DEPENDENCIES.has(dep)) continue;
    const role = PACKAGE_TO_ROLE.get(dep);
    ids.add(role ? `role:${role}` : `dep:${dep}`);
  }
  return ids;
}

export const EXPECTED_COMPONENT_SHARE = 0.5;
export const MIN_REFERENCES = 5;

export interface ExpectedComponent extends ComponentDef {
  share: number;
  count: number;
  has: boolean;
}

export interface CompletionResult {
  completion: number | null;
  references: number;
  confidence: 'normal' | 'low';
  expected: ExpectedComponent[];
  missing: ExpectedComponent[];
}

export function computeCompletion(
  repo: ReadonlySet<string>,
  references: readonly ReadonlySet<string>[],
): CompletionResult {
  const n = references.length;
  const counts = new Map<string, number>();
  for (const ref of references) for (const id of ref) counts.set(id, (counts.get(id) ?? 0) + 1);

  const expected: ExpectedComponent[] = [...counts.entries()]
    .filter(([, count]) => n > 0 && count / n >= EXPECTED_COMPONENT_SHARE)
    .map(([id, count]) => ({
      ...describeComponent(id),
      share: count / n,
      count,
      has: repo.has(id),
    }))
    .sort((a, b) => b.share - a.share || a.label.localeCompare(b.label));

  const total = expected.reduce((s, c) => s + c.share, 0);
  const got = expected.reduce((s, c) => s + (c.has ? c.share : 0), 0);

  return {
    completion: total === 0 ? null : got / total,
    references: n,
    confidence: n < MIN_REFERENCES ? 'low' : 'normal',
    expected,
    missing: expected.filter((c) => !c.has),
  };
}

export function effortComparison(
  commitCount: number | null,
  referenceCommits: readonly number[],
): { commits: number | null; referenceMedian: number | null } {
  const sorted = [...referenceCommits].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length === 0
      ? null
      : sorted.length % 2 === 1
        ? sorted[mid]!
        : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return { commits: commitCount, referenceMedian: median };
}

export const MIN_REFERENCE_COMMITS = 30;
export const REFERENCE_COUNT = 15;

export function isMatureReference(snapshot: RepoSnapshot): boolean {
  if ((snapshot.commitCount ?? 0) < MIN_REFERENCE_COMMITS) return false;
  const c = extractComponents(snapshot);
  return snapshot.releaseCount > 0 || c.has('deployed_demo') || c.has('ci') || c.has('tests');
}

export const LAYOUT_MIN_SHARE = 0.6;

export interface LayoutSuggestion {
  folder: string;
  count: number;
  references: number;
}

export function topLevelFolders(paths: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const p of paths) {
    const i = p.indexOf('/');
    if (i > 0 && !p.startsWith('.')) out.add(p.slice(0, i));
  }
  return out;
}

export function layoutSuggestions(
  repoPaths: readonly string[],
  referencePaths: readonly (readonly string[])[],
): LayoutSuggestion[] {
  const n = referencePaths.length;
  if (n === 0) return [];
  const mine = topLevelFolders(repoPaths);
  const counts = new Map<string, number>();
  for (const ref of referencePaths)
    for (const f of topLevelFolders(ref)) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([folder, count]) => count / n >= LAYOUT_MIN_SHARE && !mine.has(folder))
    .map(([folder, count]) => ({ folder, count, references: n }))
    .sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder));
}

export interface HygieneIssue {
  id: string;
  message: string;
  paths: string[];
}

export function hygieneIssues(snapshot: RepoSnapshot): HygieneIssue[] {
  const issues: HygieneIssue[] = [];
  const matching = (re: RegExp) => snapshot.paths.filter((p) => re.test(p)).slice(0, 5);

  const envFiles = matching(/(^|\/)\.env(\.local|\.production|\.development)?$/);
  if (envFiles.length > 0) {
    issues.push({
      id: 'committed_env',
      message:
        'A .env file is committed. It may contain secrets: remove it, rotate any keys, and add it to .gitignore.',
      paths: envFiles,
    });
  }
  const deps = matching(/(^|\/)(node_modules|venv|\.venv|env\/lib|site-packages)\//);
  if (deps.length > 0) {
    issues.push({
      id: 'committed_dependencies',
      message:
        'Installed dependencies are committed (node_modules or a virtualenv). They belong in .gitignore; the manifest is enough.',
      paths: deps,
    });
  }
  if (!snapshot.paths.some((p) => p === '.gitignore')) {
    issues.push({
      id: 'no_gitignore',
      message: 'No .gitignore at the root, which is how build output and secrets end up committed.',
      paths: [],
    });
  }
  if (!snapshot.readme) {
    issues.push({
      id: 'no_readme',
      message: 'No README: nobody can tell what the project is or how to run it.',
      paths: [],
    });
  }
  const junk = matching(/(^|\/)(\.DS_Store|Thumbs\.db|__pycache__\/)/);
  if (junk.length > 0) {
    issues.push({
      id: 'os_or_cache_files',
      message: 'OS or cache files are committed (.DS_Store, __pycache__).',
      paths: junk,
    });
  }
  return issues;
}

export const MIN_TEST_CASES = 1;

export function verifyTestsComponent(
  components: ReadonlySet<string>,
  testCases: number | null,
): { components: Set<string>; downgraded: boolean } {
  const out = new Set(components);
  if (testCases === null || testCases >= MIN_TEST_CASES || !out.has('tests')) {
    return { components: out, downgraded: false };
  }
  out.delete('tests');
  return { components: out, downgraded: true };
}
