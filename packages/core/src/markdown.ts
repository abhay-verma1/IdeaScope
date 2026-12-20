/** README text beyond this is dropped. Embedding models read far less than this. */
export const MAX_README_CHARS = 20_000;

const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/**
 * Turns a markdown README into plain prose for embedding.
 *
 * Removed: HTML comments and tags, fenced code blocks, images and badges, link URLs
 * (link text is kept), bare URLs, table syntax, heading/list/quote/emphasis markers.
 * Code blocks go because install commands (`npm install`, `pip install`) look alike in
 * every repo and would make unrelated projects seem similar.
 *
 * Regex-based, not a full markdown parser: fast and predictable, but nested or
 * malformed markdown can leave stray symbols. That costs little for embeddings.
 */
export function cleanReadme(markdown: string): string {
  // NUL characters come from READMEs saved as UTF-16 and read as UTF-8. Postgres refuses
  // them in text columns, which used to fail the whole crawl job on every retry.
  let text = markdown.replaceAll('\u0000', '').replace(/\r\n?/g, '\n');

  text = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, ' ')
    // Images first (badges are images wrapped in links), then the now-empty links.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, ' ')
    .replace(/\[\s*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, ' ')
    .replace(/<[^>\n]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (entity) => HTML_ENTITIES[entity.toLowerCase()] ?? ' ');

  const lines = text.split('\n').map((line) =>
    line
      .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/, '') // table separator rows
      .replace(/\|/g, ' ')
      .replace(/^\s{0,3}#{1,6}\s+/, '') // headings
      .replace(/^\s*>\s?/, '') // blockquotes
      .replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '') // list items and checkboxes
      .replace(/(\*\*|__|\*|_|~~|`)/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );

  // Keep paragraph breaks but never more than one blank line in a row.
  const out: string[] = [];
  for (const line of lines) {
    if (line === '' && (out.length === 0 || out.at(-1) === '')) continue;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, MAX_README_CHARS);
}

/**
 * Starter-template READMEs. Thousands of repos ship them unchanged, so they say nothing
 * about the project and would all look identical to the duplicate detector.
 */
const BOILERPLATE_MARKERS = [
  'getting started with create react app',
  'this project was bootstrapped with create react app',
  'this template provides a minimal setup to get react working in vite',
  'this is a next.js project bootstrapped with',
  'this project was generated with angular cli',
  'this template should help get you started developing with vue 3 in vite',
] as const;

/**
 * Cuts the README at the first starter-template marker. Developers usually write their own
 * description above the template text, so whatever comes before the marker is kept.
 */
export function stripBoilerplate(cleaned: string): { text: string; hadBoilerplate: boolean } {
  const lower = cleaned.toLowerCase();
  let cut = -1;
  for (const marker of BOILERPLATE_MARKERS) {
    const i = lower.indexOf(marker);
    if (i !== -1 && (cut === -1 || i < cut)) cut = i;
  }
  if (cut === -1) return { text: cleaned, hadBoilerplate: false };
  return { text: cleaned.slice(0, cut).trim(), hadBoilerplate: true };
}
