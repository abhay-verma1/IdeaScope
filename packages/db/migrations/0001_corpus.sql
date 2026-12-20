CREATE TYPE "public"."corpus_source" AS ENUM('github', 'reddit');--> statement-breakpoint
CREATE TABLE "documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" "corpus_source" NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"body_text" text NOT NULL,
	"content_hash" text NOT NULL,
	"duplicate_of_id" bigint,
	"source_created_at" timestamp with time zone NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_repos" (
	"document_id" bigint PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"primary_language" text,
	"license_spdx" text,
	"stars" integer NOT NULL,
	"forks" integer NOT NULL,
	"is_archived" boolean NOT NULL,
	"disk_usage_kb" integer,
	"default_branch" text,
	"commit_count" integer,
	"release_count" integer NOT NULL,
	"first_release_at" timestamp with time zone,
	"pushed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_duplicate_of_id_documents_id_fk" FOREIGN KEY ("duplicate_of_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_repos" ADD CONSTRAINT "github_repos_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_source_external_id_uq" ON "documents" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "documents_content_hash_idx" ON "documents" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "documents_source_created_at_idx" ON "documents" USING btree ("source_created_at");--> statement-breakpoint
CREATE INDEX "github_repos_topics_gin" ON "github_repos" USING gin ("topics");--> statement-breakpoint
CREATE INDEX "github_repos_primary_language_idx" ON "github_repos" USING btree ("primary_language");