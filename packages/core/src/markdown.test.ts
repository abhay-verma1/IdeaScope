import { describe, expect, it } from 'vitest';
import { cleanReadme, MAX_README_CHARS, stripBoilerplate } from './markdown';

describe('cleanReadme', () => {
  it.each([
    { name: 'heading', input: '# My App', expected: 'My App' },
    { name: 'emphasis', input: 'A **fast** _small_ `tool`', expected: 'A fast small tool' },
    {
      name: 'link keeps text',
      input: 'Built with [React](https://react.dev)',
      expected: 'Built with React',
    },
    { name: 'image removed', input: 'Look ![screenshot](shot.png) here', expected: 'Look here' },
    {
      name: 'badge removed',
      input: '[![CI](https://x/badge.svg)](https://x/actions) Project',
      expected: 'Project',
    },
    { name: 'bare url removed', input: 'Visit https://example.com today', expected: 'Visit today' },
    {
      name: 'html stripped',
      input: '<p align="center">Hello <b>there</b></p>',
      expected: 'Hello there',
    },
    { name: 'html comment', input: 'a <!-- hidden --> b', expected: 'a b' },
    { name: 'entity', input: 'Tom &amp; Jerry', expected: 'Tom & Jerry' },
    { name: 'list + checkbox', input: '- [x] Login\n- [ ] Signup', expected: 'Login\nSignup' },
    { name: 'blockquote', input: '> Note: beta', expected: 'Note: beta' },
  ])('$name', ({ input, expected }) => {
    expect(cleanReadme(input)).toBe(expected);
  });

  it('removes fenced code blocks entirely', () => {
    const md = 'Install it:\n\n```bash\nnpm install\nnpm run dev\n```\n\nThen enjoy.';
    expect(cleanReadme(md)).toBe('Install it:\n\nThen enjoy.');
  });

  it('flattens tables', () => {
    const md = '| Feature | Status |\n|---|:---:|\n| Auth | Done |';
    expect(cleanReadme(md)).toBe('Feature Status\n\nAuth Done');
  });

  it('collapses runs of blank lines and normalises CRLF', () => {
    expect(cleanReadme('a\r\n\r\n\r\n\r\nb')).toBe('a\n\nb');
  });

  it('truncates very long READMEs', () => {
    expect(cleanReadme('word '.repeat(10_000))).toHaveLength(MAX_README_CHARS);
  });
});

describe('stripBoilerplate', () => {
  it('keeps the author text written above a Create React App template', () => {
    const text =
      'Expense tracker with charts and budgets.\n\nGetting Started with Create React App\nThis project was bootstrapped...';
    expect(stripBoilerplate(text)).toEqual({
      text: 'Expense tracker with charts and budgets.',
      hadBoilerplate: true,
    });
  });

  it('returns empty text when the README is only the template', () => {
    expect(stripBoilerplate('This project was bootstrapped with Create React App.').text).toBe('');
  });

  it('leaves normal READMEs alone', () => {
    expect(stripBoilerplate('A compiler for a tiny language.')).toEqual({
      text: 'A compiler for a tiny language.',
      hadBoilerplate: false,
    });
  });
});

describe('cleanReadme: NUL characters', () => {
  it('removes NULs left by UTF-16 READMEs read as UTF-8', () => {
    const utf16ish =
      '#\u0000 \u0000p\u0000o\u0000r\u0000t\u0000f\u0000o\u0000l\u0000i\u0000o\u0000';
    const cleaned = cleanReadme(utf16ish);
    expect(cleaned).not.toContain('\u0000');
    expect(cleaned).toBe('portfolio');
  });
});
