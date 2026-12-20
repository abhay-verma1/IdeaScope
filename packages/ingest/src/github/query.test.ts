import { describe, expect, it } from 'vitest';
import { buildSearchQuery } from './query';

const base = { minStars: 5, createdFrom: '2024-01-01', createdTo: '2024-06-30' };

describe('buildSearchQuery', () => {
  it('builds a topic query', () => {
    expect(buildSearchQuery({ ...base, kind: 'topic', term: 'todo-app' })).toBe(
      'topic:todo-app stars:>=5 created:2024-01-01..2024-06-30 fork:false',
    );
  });

  it('builds a quoted keyword query restricted to name and description', () => {
    expect(buildSearchQuery({ ...base, kind: 'keyword', term: 'url shortener' })).toBe(
      '"url shortener" in:name,description stars:>=5 created:2024-01-01..2024-06-30 fork:false',
    );
  });

  it('strips quotes from keyword terms', () => {
    expect(buildSearchQuery({ ...base, kind: 'keyword', term: 'a"b' })).toMatch(/^"ab" /);
  });

  it.each(['Rag', 'two words', '-leading', 'topic:x'])('rejects invalid topic %s', (term) => {
    expect(() => buildSearchQuery({ ...base, kind: 'topic', term })).toThrow(RangeError);
  });
});
