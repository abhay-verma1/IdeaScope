import { describe, expect, it } from 'vitest';
import { prepareRepo } from './filter';
import { ENGLISH_README, repoNode } from './testing/fixtures';

describe('prepareRepo', () => {
  it('normalises a good repo', () => {
    const result = prepareRepo(repoNode());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.repo).toMatchObject({
      externalId: '123456',
      fullName: 'alice/expense-tracker',
      topics: ['expense-tracker', 'react'],
      primaryLanguage: 'TypeScript',
      commitCount: 87,
      releaseCount: 2,
      firstReleaseAt: new Date('2024-03-01T00:00:00Z'),
      createdAt: new Date('2024-01-15T10:00:00Z'),
    });
    expect(result.repo.readmeText).not.toContain('npm install');
    expect(result.repo.readmeText).not.toContain('badge.svg');
    expect(result.repo.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('falls back to other README file names', () => {
    const result = prepareRepo(repoNode({ readme1: null, readme5: { text: ENGLISH_README } }));
    expect(result.ok).toBe(true);
  });

  it('tolerates a null commit history (GitHub timeout on large repos)', () => {
    const result = prepareRepo(repoNode({ defaultBranchRef: { name: 'main', target: null } }));
    expect(result.ok && result.repo.commitCount).toBeNull();
  });

  it.each([
    { reason: 'invalid_payload', node: { nameWithOwner: 'x/y' } },
    { reason: 'fork', node: repoNode({ isFork: true }) },
    { reason: 'mirror', node: repoNode({ isMirror: true }) },
    { reason: 'template', node: repoNode({ isTemplate: true }) },
    { reason: 'awesome_list', node: repoNode({ name: 'awesome-rag' }) },
    { reason: 'awesome_list', node: repoNode({ description: 'A curated list of RAG tools' }) },
    { reason: 'no_readme', node: repoNode({ readme1: null }) },
    { reason: 'no_readme', node: repoNode({ readme1: {} }) },
    { reason: 'readme_too_short', node: repoNode({ readme1: { text: '# todo\nmy todo app' } }) },
    {
      reason: 'boilerplate_readme',
      node: repoNode({
        readme1: {
          text: '# Getting Started with Create React App\n\nThis project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).\n\n'.repeat(
            5,
          ),
        },
      }),
    },
    {
      reason: 'not_english',
      node: repoNode({
        readme1: {
          text: 'Este proyecto es una aplicación para controlar los gastos personales. Permite agregar gastos, agruparlos por categoría y ver un gráfico mensual de dónde se va el dinero. El servidor guarda los datos en Postgres y la interfaz está desplegada en Vercel. También se pueden exportar los datos como CSV desde la página de ajustes, lo cual es útil para los impuestos.',
        },
      }),
    },
  ])('rejects with reason $reason', ({ reason, node }) => {
    const result = prepareRepo(node);
    expect(result).toMatchObject({ ok: false, reason });
  });
});
