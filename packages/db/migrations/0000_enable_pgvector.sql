-- pgvector powers similarity search (M2). Managed hosts (Neon, Supabase) allow this
-- statement for the database owner, so the same migration works locally and in production.
CREATE EXTENSION IF NOT EXISTS vector;
