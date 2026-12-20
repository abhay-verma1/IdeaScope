import type { Sql } from './client';

export interface DatabaseHealth {
  pgvectorVersion: string | null;
}

export async function checkDatabase(sql: Sql): Promise<DatabaseHealth> {
  const rows = await sql<{ extversion: string }[]>`
    select extversion from pg_extension where extname = 'vector'
  `;
  return { pgvectorVersion: rows[0]?.extversion ?? null };
}
