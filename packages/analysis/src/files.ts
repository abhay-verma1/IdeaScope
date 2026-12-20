const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'] as const;
const DECLARATION_FILE = /\.d\.[mc]?ts$/;
const IGNORED_DIRS = ['node_modules', 'dist', 'build', '.next', 'coverage'] as const;

export function isAnalyzableSourceFile(path: string): boolean {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const segments = normalized.split('/');
  if (segments.some((s) => (IGNORED_DIRS as readonly string[]).includes(s))) return false;
  if (DECLARATION_FILE.test(normalized)) return false;
  return SOURCE_EXTENSIONS.some((ext) => normalized.endsWith(ext));
}
