// Applies pending migrations. Run with: pnpm --filter @ideascope/db migrate
// In Docker Compose this runs as a one-off "migrate" service before api and worker start.
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from '../client';
import { databaseUrlSchema } from '../env';
import { MIGRATIONS_DIR } from '../migrations-dir';

const url = databaseUrlSchema.parse(process.env.DATABASE_URL);
const { db, sql } = createDb(url);

try {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  console.log('[migrate] database is up to date');
} finally {
  await sql.end({ timeout: 5 });
}
