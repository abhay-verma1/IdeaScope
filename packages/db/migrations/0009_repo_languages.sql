CREATE TABLE "repo_languages" (
	"full_name" text PRIMARY KEY NOT NULL,
	"bytes" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
