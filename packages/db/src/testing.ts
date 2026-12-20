import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { AnyDb } from './client';
import { MIGRATIONS_DIR } from './migrations-dir';
import * as schema from './schema';

export async function createTestDb(): Promise<{ db: AnyDb; close: () => Promise<void> }> {
  const client = new PGlite({ extensions: { vector } });
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db, close: () => client.close() };
}
