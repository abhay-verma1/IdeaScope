import { describe, expect, it } from 'vitest';
import { ideaInputSchema, normalizeGithubRepoUrl } from './embeddings';

describe('normalizeGithubRepoUrl', () => {
  it.each([
    ['https://github.com/Alice/Kanban', 'https://github.com/alice/kanban'],
    ['github.com/alice/kanban/', 'https://github.com/alice/kanban'],
    ['http://www.github.com/alice/kanban.git', 'https://github.com/alice/kanban'],
    ['https://github.com/alice/kanban/tree/main/src', 'https://github.com/alice/kanban'],
    [
      'https://github.com/alice/my.repo-name_2?tab=readme',
      'https://github.com/alice/my.repo-name_2',
    ],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeGithubRepoUrl(input)).toBe(expected);
  });

  it.each(['https://gitlab.com/alice/kanban', 'https://github.com/alice', 'not a url', ''])(
    'rejects %s',
    (input) => {
      expect(normalizeGithubRepoUrl(input)).toBeNull();
    },
  );
});

describe('ideaInputSchema', () => {
  const base = { title: 'Kanban', description: 'A kanban board with realtime sync.' };

  it('accepts an optional GitHub link and defaults lists', () => {
    const idea = ideaInputSchema.parse({ ...base, githubUrl: 'github.com/alice/kanban' });
    expect(idea).toMatchObject({
      githubUrl: 'github.com/alice/kanban',
      features: [],
      techStack: [],
    });
  });

  it('rejects a non-GitHub link', () => {
    expect(ideaInputSchema.safeParse({ ...base, githubUrl: 'https://example.com' }).success).toBe(
      false,
    );
  });
});
