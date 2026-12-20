/**
 * Dependency names from common manifest files. Pure string parsing, no TOML/JSON-schema
 * libraries: we only need package names, and tolerating odd files matters more than full
 * spec compliance. Unparseable files yield an empty list rather than an error.
 *
 * Names are normalised: lower-case, and Python's "_" / "." become "-" (PEP 503), so
 * "PyPDF2", "pypdf2" and "pypdf_2"-style spellings compare equal.
 */

/** Manifest file names we read, anywhere up to MANIFEST_MAX_DEPTH folders deep. */
export const MANIFEST_FILES = ['package.json', 'requirements.txt', 'pyproject.toml'] as const;
/** Monorepos keep manifests in sub-folders (frontend/package.json, backend/requirements.txt). */
export const MANIFEST_MAX_DEPTH = 2;

export function normalizePackageName(name: string): string {
  return name.trim().toLowerCase().replace(/[_.]+/g, '-');
}

export function parsePackageJson(text: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!data || typeof data !== 'object') return [];
  const names: string[] = [];
  for (const field of ['dependencies', 'devDependencies'] as const) {
    const deps = (data as Record<string, unknown>)[field];
    if (deps && typeof deps === 'object') names.push(...Object.keys(deps));
  }
  // npm names keep their case rules; only lower-case them (scopes like @types/x stay intact).
  return [...new Set(names.map((n) => n.trim().toLowerCase()))];
}

export function parseRequirementsTxt(text: string): string[] {
  const names: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line || line.startsWith('-')) continue;
    const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line);
    if (match) names.push(normalizePackageName(match[1]!));
  }
  return [...new Set(names)];
}

/**
 * Package names from pyproject.toml: PEP 621 `dependencies = [...]` (and optional groups)
 * plus Poetry's `[tool.poetry.dependencies]` / dev-dependency tables. A regex-level reader,
 * enough for names.
 */
export function parsePyprojectToml(text: string): string[] {
  const names = new Set<string>();
  const addSpec = (spec: string) => {
    const match = /^\s*["']?([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(spec);
    if (match) names.add(normalizePackageName(match[1]!));
  };

  // Arrays like: dependencies = ["fastapi>=0.1", "SQLAlchemy[asyncio]"]. A regex can't find
  // the closing "]" (extras like "[asyncio]" contain one), so scan: collect quoted strings
  // until a "]" that is outside quotes.
  for (const start of text.matchAll(/^\s*[A-Za-z0-9_-]*dependencies\s*=\s*\[/gm)) {
    let i = start.index + start[0].length;
    let quote: string | null = null;
    let current = '';
    for (; i < text.length; i++) {
      const ch = text[i]!;
      if (quote) {
        if (ch === quote) {
          addSpec(current);
          current = '';
          quote = null;
        } else {
          current += ch;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ']') {
        break;
      }
    }
  }

  let inPoetryTable = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inPoetryTable = /^\[tool\.poetry\.(group\.[^.]+\.)?(dev-)?dependencies\]$/.test(line);
      continue;
    }
    if (!inPoetryTable) continue;
    const key = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line);
    if (key && key[1]!.toLowerCase() !== 'python') names.add(normalizePackageName(key[1]!));
  }
  return [...names];
}

export function parseManifest(path: string, text: string): string[] {
  const file = path.split('/').pop() ?? '';
  if (file === 'package.json') return parsePackageJson(text);
  if (file === 'requirements.txt') return parseRequirementsTxt(text);
  if (file === 'pyproject.toml') return parsePyprojectToml(text);
  return [];
}

/** Manifest paths in a file tree, shallowest first, skipping vendored folders. */
export function findManifestPaths(paths: readonly string[], max: number): string[] {
  return paths
    .filter((p) => {
      const parts = p.split('/');
      return (
        parts.length - 1 <= MANIFEST_MAX_DEPTH &&
        (MANIFEST_FILES as readonly string[]).includes(parts.at(-1)!) &&
        !parts.some((seg) => seg === 'node_modules' || seg === 'vendor' || seg.startsWith('.'))
      );
    })
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .slice(0, max);
}
