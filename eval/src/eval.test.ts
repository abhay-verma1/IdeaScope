import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { precisionRecallCurve } from '@ideascope/core';
import { describe, expect, it } from 'vitest';
import { loadPairs } from './pairs';
import { prCurveSvg } from './pr-svg';
import { sample } from './sample';

const pair = (id: string, similar: boolean) => ({
  id,
  idea: { title: 'PDF chat', description: 'Chat with your PDF documents using an LLM.' },
  repo: 'someone/pdf-chat',
  similar,
  kind: similar ? 'positive' : 'easy_negative',
  reason: 'Same product.',
});

function write(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), 'pairs-')), 'pairs.json');
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe('loadPairs', () => {
  it('parses a valid file', () => {
    expect(loadPairs(write([pair('a', true), pair('b', false)]))).toHaveLength(2);
  });

  it('rejects duplicate ids and labels that contradict the kind', () => {
    expect(() => loadPairs(write([pair('a', true), pair('a', false)]))).toThrow();
    expect(() => loadPairs(write([{ ...pair('a', true), kind: 'hard_negative' }]))).toThrow();
  });
});

describe('prCurveSvg', () => {
  it('draws one line and legend entry per model', () => {
    const curve = precisionRecallCurve([
      { score: 0.9, similar: true },
      { score: 0.4, similar: false },
    ]);
    const svg = prCurveSvg(
      [
        { label: 'a<b', color: '#2a78d6', curve, averagePrecision: 1 },
        { label: 'c', color: '#eb6834', curve, averagePrecision: 0.5 },
      ],
      0.5,
    );
    expect(svg.match(/<polyline/g)).toHaveLength(2);
    expect(svg).toContain('a&lt;b (AP 1.00)');
    expect(svg).toContain('chance (0.50)');
  });
});

describe('sample', () => {
  it('is deterministic for a seed and draws without repeats', () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    const a = sample(items, 10, 0.42);
    expect(sample(items, 10, 0.42)).toEqual(a);
    expect(new Set(a).size).toBe(10);
    expect(sample(items, 10, 0.43)).not.toEqual(a);
    expect(sample([1, 2], 5, 0.1)).toHaveLength(2);
  });
});
