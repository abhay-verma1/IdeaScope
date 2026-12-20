import { describe, expect, it } from 'vitest';
import { safeCallbackPath } from './redirect';

describe('safeCallbackPath', () => {
  it.each(['/profile', '/analyze', '/projects/3'])('allows %s', (p) => {
    expect(safeCallbackPath(p)).toBe(p);
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'profile', '', undefined])(
    'rejects %s',
    (p) => {
      expect(safeCallbackPath(p)).toBe('/profile');
    },
  );
});
