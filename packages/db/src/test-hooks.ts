import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import type { AnyDb } from './client';
import { createTestDb } from './testing';

export function useTestDb(): () => AnyDb {
  let handle: Awaited<ReturnType<typeof createTestDb>> | undefined;

  beforeAll(async () => {
    handle = await createTestDb();
  }, 60_000);

  afterAll(async () => {
    await handle?.close();
  });

  beforeEach(async () => {
    if (!handle) throw new Error('test database failed to start');
    await handle.db.execute(sql`
      do $$
      declare tables text;
      begin
        select string_agg(format('%I.%I', schemaname, tablename), ', ') into tables
        from pg_tables where schemaname = 'public';
        if tables is not null then
          execute 'truncate table ' || tables || ' restart identity cascade';
        end if;
      end $$`);
  });

  return () => {
    if (!handle) throw new Error('test database is not ready');
    return handle.db;
  };
}
