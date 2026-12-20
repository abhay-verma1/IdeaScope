import { describe, expect, it } from 'vitest';
import { loadEnv, redditCredentials } from './env';

const base = { REDIS_URL: 'redis://localhost:6379', DATABASE_URL: 'postgres://u:p@localhost/db' };

describe('loadEnv', () => {
  it('treats empty strings as unset', () => {
    const env = loadEnv({ ...base, GITHUB_TOKEN: '', REDDIT_CLIENT_ID: '' });
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(redditCredentials(env)).toBeNull();
  });

  it('accepts a full set of Reddit credentials', () => {
    const env = loadEnv({
      ...base,
      REDDIT_CLIENT_ID: 'id',
      REDDIT_CLIENT_SECRET: 'secret',
      REDDIT_USERNAME: 'bob_dev',
    });
    expect(redditCredentials(env)).toEqual({
      clientId: 'id',
      clientSecret: 'secret',
      username: 'bob_dev',
    });
  });

  it('rejects a partial set of Reddit credentials', () => {
    expect(() => loadEnv({ ...base, REDDIT_CLIENT_ID: 'id' })).toThrow(/REDDIT_CLIENT_SECRET/);
  });

  it('rejects a username with the u/ prefix', () => {
    expect(() =>
      loadEnv({
        ...base,
        REDDIT_CLIENT_ID: 'id',
        REDDIT_CLIENT_SECRET: 's',
        REDDIT_USERNAME: 'u/bob',
      }),
    ).toThrow();
  });
});
