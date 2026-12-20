import { defineConfig } from 'drizzle-kit';
import { databaseUrlSchema } from './src/env';

// `drizzle-kit generate` diffs the schema against snapshots and never connects,
// so DATABASE_URL is only required for commands that touch a real database.
// Commands run from packages/db, so the repo's .env is two levels up. Missing is fine.
try {
  process.loadEnvFile('../../.env');
} catch {
  // no .env: rely on the environment
}
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
  dbCredentials: { url: url ? databaseUrlSchema.parse(url) : 'postgres://unset/unset' },
});
