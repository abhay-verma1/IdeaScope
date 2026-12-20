import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Sql = postgres.Sql;
export type Schema = typeof schema;

export type AnyDb = PgDatabase<PgQueryResultHKT, Schema>;

export function createDb(url: string) {
  const sql = postgres(url, { max: 5 });
  const db = drizzle({ client: sql, schema });
  return { sql, db };
}

export type Db = ReturnType<typeof createDb>['db'];
