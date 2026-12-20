import { isAnalyzableSourceFile } from './files';
import { isTestPath } from './structure';

export const MAX_SOURCE_FILES = 200;
export const MAX_TEST_FILES = 60;
export const MAX_SOURCE_BYTES = 300_000;

export function selectSourcePaths(paths: readonly string[]): {
  paths: string[];
  truncated: boolean;
} {
  const source = paths
    .filter(isAnalyzableSourceFile)
    .sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0));
  const tests = source.filter(isTestPath).slice(0, MAX_TEST_FILES);
  const code = source.filter((p) => !isTestPath(p)).slice(0, MAX_SOURCE_FILES - tests.length);
  const chosen = [...code, ...tests];
  return { paths: chosen, truncated: chosen.length < source.length };
}
