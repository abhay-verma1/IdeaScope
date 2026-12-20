/** A realistic GraphQL repo node, as GitHub returns it. Tests override single fields. */
export function repoNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    databaseId: 123456,
    nameWithOwner: 'alice/expense-tracker',
    name: 'expense-tracker',
    url: 'https://github.com/alice/expense-tracker',
    description: 'Track expenses with charts',
    createdAt: '2024-01-15T10:00:00Z',
    pushedAt: '2024-05-01T08:30:00Z',
    stargazerCount: 12,
    forkCount: 3,
    isFork: false,
    isMirror: false,
    isTemplate: false,
    isArchived: false,
    diskUsage: 840,
    primaryLanguage: { name: 'TypeScript' },
    licenseInfo: { spdxId: 'MIT' },
    repositoryTopics: {
      nodes: [{ topic: { name: 'expense-tracker' } }, { topic: { name: 'react' } }],
    },
    defaultBranchRef: { name: 'main', target: { history: { totalCount: 87 } } },
    releases: { totalCount: 2, nodes: [{ createdAt: '2024-03-01T00:00:00Z' }] },
    readme1: { text: ENGLISH_README },
    readme2: null,
    readme3: null,
    readme4: null,
    readme5: null,
    readme6: null,
    ...overrides,
  };
}

export const ENGLISH_README = `# Expense Tracker

[![CI](https://github.com/alice/expense-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/alice/expense-tracker/actions)

A personal expense tracker built with React, Node and Postgres. It lets you add expenses,
group them by category and see a monthly chart of where your money goes.

## Features

- Add, edit and delete expenses
- Category budgets with alerts when you are close to the limit
- Monthly and yearly charts
- Export your data as CSV

## Getting started

\`\`\`bash
npm install
npm run dev
\`\`\`

The backend is an Express API and the frontend is deployed on Vercel.
`;
