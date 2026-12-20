import { createHash } from 'node:crypto';

/**
 * sha256 of the text after lower-casing and collapsing whitespace, so formatting-only
 * differences (a trailing newline, CRLF, indentation) don't create different hashes.
 * Only catches exact copies; near-duplicates are left to embedding similarity.
 */
export function contentHash(text: string): string {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}
