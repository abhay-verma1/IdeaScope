#!/usr/bin/env bash
# Exports a slim copy of the corpus database for small free hosting (e.g. Neon's 1 GB free
# plan). The local database is never modified: everything happens in a scratch copy.
#
#   scripts/export-slim.sh [model-to-keep] [output-file]
#   scripts/export-slim.sh bge-small-en-v1.5 ideascope-slim.dump      (the defaults)
#
# What the copy drops, and why that is safe:
#  - Vectors, neighbour stats and clusters of every other embedding model. Production can
#    only run one model (bge runs inside the API; Ollama can't run on free hosts).
#  - README text beyond 2,000 characters: bge reads at most 2,000 characters per document
#    (maxInputChars in packages/shared), so trimming changes no vector and no text hash.
#  - User accounts, projects and analyses (personal data, and local test accounts).
#  - Cached repo snapshots (they include users' own repos; re-fetched on demand).
#
# Restore into the hosted database (needs pg_restore 17; Docker shown, so nothing to install):
#   docker run --rm -v "$PWD:/w" postgres:17 \
#     pg_restore --no-owner --no-acl -d "$HOSTED_DATABASE_URL" /w/ideascope-slim.dump
set -euo pipefail

KEEP_MODEL="${1:-bge-small-en-v1.5}"
OUT="${2:-ideascope-slim.dump}"
TRIM_CHARS=2000
SLIM_DB=ideascope_slim

pg() { docker compose exec -T postgres "$@"; }
psql_on() { pg psql -U ideascope -v ON_ERROR_STOP=1 -q -d "$1" "${@:2}"; }

echo "[export] copying the database into scratch database $SLIM_DB"
psql_on postgres -c "DROP DATABASE IF EXISTS $SLIM_DB" -c "CREATE DATABASE $SLIM_DB"
pg sh -c "pg_dump -U ideascope -d ideascope | psql -U ideascope -q -v ON_ERROR_STOP=1 -d $SLIM_DB" >/dev/null

echo "[export] keeping only $KEEP_MODEL, trimming text, removing personal data"
psql_on "$SLIM_DB" -v keep="$KEEP_MODEL" -v trim="$TRIM_CHARS" <<'SQL'
BEGIN;
DELETE FROM embeddings WHERE model <> :'keep';
DELETE FROM neighbour_stats WHERE model <> :'keep';
DELETE FROM document_clusters WHERE model <> :'keep';
DELETE FROM clusters WHERE model <> :'keep';
UPDATE documents SET body_text = left(body_text, :trim) WHERE length(body_text) > :trim;
TRUNCATE users, projects, project_analyses, repo_snapshots;
COMMIT;
SQL
# VACUUM FULL can't run inside a transaction; it rewrites tables so the space is really freed.
# More memory lets it rebuild the vector index in one pass instead of spilling to disk.
psql_on "$SLIM_DB" -c "SET maintenance_work_mem = '512MB'" -c "VACUUM FULL ANALYZE"

echo "[export] sizes"
psql_on "$SLIM_DB" -At -c "SELECT 'total: ' || pg_size_pretty(pg_database_size('$SLIM_DB'))"
psql_on "$SLIM_DB" -At -c "SELECT relname || ': ' || pg_size_pretty(pg_total_relation_size(relid)) FROM pg_statio_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 5"
psql_on "$SLIM_DB" -At -c "SELECT 'vectors kept: ' || count(*) || ' (' || string_agg(DISTINCT model, ',') || ')' FROM embeddings"

echo "[export] writing $OUT"
pg pg_dump -U ideascope -Fc -d "$SLIM_DB" > "$OUT"
psql_on postgres -c "DROP DATABASE $SLIM_DB"
echo "[export] done: $(du -h "$OUT" | cut -f1) in $OUT"
