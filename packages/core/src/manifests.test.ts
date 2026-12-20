import { describe, expect, it } from 'vitest';
import {
  findManifestPaths,
  normalizePackageName,
  parseManifest,
  parsePackageJson,
  parsePyprojectToml,
  parseRequirementsTxt,
} from './manifests';

describe('normalizePackageName', () => {
  it.each([
    ['PyPDF2', 'pypdf2'],
    ['faiss_cpu', 'faiss-cpu'],
    ['zope.interface', 'zope-interface'],
  ])('%s -> %s', (input, out) => {
    expect(normalizePackageName(input)).toBe(out);
  });
});

describe('parsePackageJson', () => {
  it('reads dependencies and devDependencies, keeping scopes', () => {
    const json = JSON.stringify({
      dependencies: { react: '^19', 'Socket.IO': '4' },
      devDependencies: { '@types/node': '22', vitest: '3' },
    });
    expect(parsePackageJson(json).sort()).toEqual(['@types/node', 'react', 'socket.io', 'vitest']);
  });

  it('returns nothing for invalid JSON or a manifest without dependencies', () => {
    expect(parsePackageJson('{ not json')).toEqual([]);
    expect(parsePackageJson('{"name":"x"}')).toEqual([]);
    expect(parsePackageJson('null')).toEqual([]);
  });
});

describe('parseRequirementsTxt', () => {
  it('ignores comments, options, versions, extras and markers', () => {
    const txt = [
      '# core',
      'langchain==0.2.1',
      'faiss_cpu>=1.7  # vector store',
      'uvicorn[standard]~=0.30',
      'pypdf; python_version > "3.8"',
      '-r dev.txt',
      '-e .',
      '',
    ].join('\n');
    expect(parseRequirementsTxt(txt)).toEqual(['langchain', 'faiss-cpu', 'uvicorn', 'pypdf']);
  });
});

describe('parsePyprojectToml', () => {
  it('reads PEP 621 dependency arrays', () => {
    const toml = `
[project]
name = "app"
dependencies = [
  "fastapi>=0.110",
  "SQLAlchemy[asyncio]",
]
[project.optional-dependencies]
dev = ["pytest"]
`;
    expect(parsePyprojectToml(toml).sort()).toEqual(['fastapi', 'sqlalchemy']);
  });

  it('reads Poetry dependency tables but not python itself', () => {
    const toml = `
[tool.poetry.dependencies]
python = "^3.11"
streamlit = "^1.30"
chromadb = { version = "^0.4" }

[tool.poetry.group.dev.dependencies]
ruff = "^0.4"

[tool.ruff]
line-length = 100
`;
    expect(parsePyprojectToml(toml).sort()).toEqual(['chromadb', 'ruff', 'streamlit']);
  });
});

describe('parseManifest / findManifestPaths', () => {
  it('dispatches on file name, wherever the file sits', () => {
    expect(parseManifest('backend/requirements.txt', 'flask\n')).toEqual(['flask']);
    expect(parseManifest('README.md', 'flask')).toEqual([]);
  });

  it('finds manifests shallowest first, skipping vendored and hidden folders', () => {
    const paths = [
      'frontend/package.json',
      'package.json',
      'node_modules/react/package.json',
      'a/b/c/package.json',
      '.github/package.json',
      'backend/requirements.txt',
    ];
    expect(findManifestPaths(paths, 10)).toEqual([
      'package.json',
      'backend/requirements.txt',
      'frontend/package.json',
    ]);
    expect(findManifestPaths(paths, 1)).toEqual(['package.json']);
  });
});
