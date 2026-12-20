import { describe, expect, it } from 'vitest';
import { databaseUrlSchema } from './env';

describe('databaseUrlSchema', () => {
  it.each(['postgres://u:p@localhost:5432/db', 'postgresql://u:p@db.example.com/db'])(
    'accepts %s',
    (url) => {
      expect(databaseUrlSchema.safeParse(url).success).toBe(true);
    },
  );

  it.each(['mysql://u:p@localhost/db', 'http://localhost', 'not a url', ''])(
    'rejects %s',
    (url) => {
      expect(databaseUrlSchema.safeParse(url).success).toBe(false);
    },
  );
});
