import { describe, expect, it } from 'vitest';
import { cn } from './cn';
import { BENEFITS, NAV_ITEMS } from './site';

describe('cn', () => {
  it('joins truthy class names and drops falsy ones', () => {
    expect(cn('a', false, 'b', null, undefined, '', 'c')).toBe('a b c');
  });
});

describe('site config', () => {
  it('has unique nav hrefs', () => {
    const hrefs = NAV_ITEMS.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('has benefit cards with non-empty copy', () => {
    expect(BENEFITS.length).toBeGreaterThan(0);
    for (const b of BENEFITS) {
      expect(b.title.trim()).not.toBe('');
      expect(b.body.trim()).not.toBe('');
    }
  });
});
