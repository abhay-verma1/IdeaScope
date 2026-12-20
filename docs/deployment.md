# Deploying IdeaScope

Use a staging database and a test OAuth app for the first rehearsal. Record the commit,
model, migration version and corpus snapshot so the same release can be reproduced.

## Choose the runtime

| Service          | Small deployment                                                            | Background workers                                                 |
| ---------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Web and API      | Deploy the `web` and `api` Docker targets                                   | Same                                                               |
| Database         | PostgreSQL with pgvector                                                    | Same                                                               |
| Project analysis | Omit `REDIS_URL`. Keep one API process running to drain the database queue. | Set `REDIS_URL` on the API and worker. Deploy the `worker` target. |
| Corpus refresh   | Schedule ingestion separately                                               | Monitor the worker's scheduled jobs                                |

## Before opening traffic

- [ ] Publish only the web service over HTTPS. The development Compose file exposes
      Postgres, Redis, Ollama and the API on host ports and uses local database credentials.
      Set `DATABASE_URL` for database clients and use a private `API_INTERNAL_URL` on web.
- [ ] Set the same random `INTERNAL_API_SECRET` (32+ characters) on web and API. Set
      `CORS_ORIGIN` to the public web origin. Configure the ingress to replace untrusted
      forwarding headers. Check that two different visitors get separate rate limits.
      The API keeps counters in memory per instance.
- [ ] For accounts, set `NEXTAUTH_URL` to the HTTPS origin, generate a separate
      `NEXTAUTH_SECRET` and configure `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
      Register `/api/auth/callback/github` on that origin. Supply a read-only
      `GITHUB_TOKEN` to the process fetching repository data.
- [ ] Back up the database and test a restore. For a new database, run
      `pnpm --filter @ideascope/db migrate` with the target environment. If restoring a
      snapshot, check its schema and migration history before applying pending migrations.
- [ ] Import or ingest projects. Match `EMBEDDING_MODEL` to the stored vectors. The slim
      export requires `bge-small-en-v1.5`. For `nomic-embed-text`, configure `OLLAMA_URL`
      and pull the model. Confirm the model loads after a cold start and at least 50
      projects have calibration statistics. Check a real report for neighbours and a score.

## Release checks

- [ ] Run `pnpm check` and `pnpm build`. Confirm both GitHub Actions jobs pass.
      Run `pnpm e2e` against a seeded test stack with Chromium installed. Account tests
      skip without `E2E_SESSION_TOKEN`. Use a disposable account and its `E2E_PROJECT_ID`.
- [ ] Probe web `/api/health` and API `/health/ready` from the appropriate networks.
      Readiness checks the database, pgvector and optional Redis. It does not run a report.
      Verify anonymous analysis, GitHub login, tracking, re-analysis and account deletion.
- [ ] Alert on errors, latency, failed or stuck jobs, disk usage and stale corpus data.
      Keep credentials, session cookies and submitted ideas out of logs. Check the privacy
      page against actual retention, including backups.
- [ ] Rehearse rollback to the previous images. Confirm the previous version can read
      the migrated schema or prepare a recovery plan before switching traffic.
