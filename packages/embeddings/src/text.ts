import { cleanReadme } from '@ideascope/core';
import type { IdeaInput } from '@ideascope/shared';
import { createHash } from 'node:crypto';

export interface DocumentForEmbedding {
  source: 'github' | 'reddit';
  /** GitHub: "owner/repo". Reddit: post title. */
  title: string;
  summary: string | null;
  topics: string[] | null;
  /** GitHub: cleaned README. Reddit: title + cleaned excerpt. */
  bodyText: string;
}

/** "owner/expense-tracker_app" -> "expense tracker app". The owner name carries no meaning. */
export function humanizeRepoName(fullName: string): string {
  const name = fullName.includes('/') ? fullName.slice(fullName.indexOf('/') + 1) : fullName;
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2') // camelCase -> camel Case
    .replace(/[-_.]+/g, ' ')
    .trim();
}

/** Cuts to at most `maxChars`, backing up to the last space so no word is split. */
export function truncateAtWord(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxChars * 0.8 ? cut.slice(0, lastSpace) : cut).trimEnd();
}

export function buildDocumentText(doc: DocumentForEmbedding, maxChars: number): string {
  if (doc.source === 'reddit') return truncateAtWord(doc.bodyText, maxChars);

  const parts = [humanizeRepoName(doc.title)];
  if (doc.summary) parts.push(doc.summary.trim());
  if (doc.topics && doc.topics.length > 0) parts.push(`Topics: ${doc.topics.join(', ')}`);
  parts.push('', doc.bodyText);
  return truncateAtWord(parts.join('\n'), maxChars);
}

export function buildIdeaText(idea: IdeaInput, maxChars: number): string {
  const parts = [idea.title.trim(), idea.description.trim()];
  if (idea.features.length > 0) parts.push(`Features: ${idea.features.join(', ')}`);
  if (idea.techStack.length > 0) parts.push(`Topics: ${idea.techStack.join(', ')}`);
  if (idea.readme) parts.push('', cleanReadme(idea.readme));
  return truncateAtWord(parts.join('\n'), maxChars);
}

/** sha256 of the exact text sent to the model. Equal hash means the vector is still valid. */
export function embeddingTextHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** README/post text used for a project's short description when it has no summary. */
export const DESCRIPTION_FALLBACK_CHARS = 300;

/**
 * A short, idea-shaped description of a corpus project: name, one-line summary, topics.
 * Used to calibrate the uniqueness score: each project is measured exactly the way a
 * user's idea is (a short text against full corpus documents), so percentiles compare
 * like with like. See docs/design/m3-uniqueness.md, "Measuring like with like".
 */
export function buildDescriptionText(doc: DocumentForEmbedding, maxChars: number): string {
  if (doc.source === 'reddit') {
    return truncateAtWord(doc.bodyText, Math.min(maxChars, DESCRIPTION_FALLBACK_CHARS));
  }
  const parts = [humanizeRepoName(doc.title)];
  parts.push(doc.summary?.trim() || truncateAtWord(doc.bodyText, DESCRIPTION_FALLBACK_CHARS));
  if (doc.topics && doc.topics.length > 0) parts.push(`Topics: ${doc.topics.join(', ')}`);
  return truncateAtWord(parts.join('\n'), maxChars);
}
