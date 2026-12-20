/** Parallel downloads per repo. */
export const SOURCE_FETCH_CONCURRENCY = 8;

export interface FetchedSource {
  path: string;
  text: string;
}

/**
 * Raw file contents from raw.githubusercontent.com at the default branch (HEAD). Raw
 * downloads don't count against the REST API quota, which matters at up to 200 files per
 * repo. Missing files and files over `maxBytes` are skipped; a network error fails the whole
 * fetch so the job retries instead of analysing half a repo.
 */
export async function fetchSourceTexts(
  fullName: string,
  paths: readonly string[],
  options: { maxBytes: number; fetchFn?: typeof fetch },
): Promise<FetchedSource[]> {
  const fetchFn = options.fetchFn ?? fetch;
  const out: FetchedSource[] = [];
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const path = paths[next++]!;
      const url = `https://raw.githubusercontent.com/${fullName}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`;
      const res = await fetchFn(url);
      if (!res.ok) continue;
      const text = await res.text();
      if (text.length <= options.maxBytes) out.push({ path, text });
    }
  };
  await Promise.all(Array.from({ length: SOURCE_FETCH_CONCURRENCY }, worker));
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
