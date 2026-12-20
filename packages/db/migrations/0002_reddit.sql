CREATE TABLE "reddit_posts" (
	"document_id" bigint PRIMARY KEY NOT NULL,
	"subreddit" text NOT NULL,
	"score" integer NOT NULL,
	"num_comments" integer NOT NULL,
	"link_url" text,
	"last_checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reddit_posts" ADD CONSTRAINT "reddit_posts_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reddit_posts_subreddit_idx" ON "reddit_posts" USING btree ("subreddit");--> statement-breakpoint
CREATE INDEX "reddit_posts_last_checked_at_idx" ON "reddit_posts" USING btree ("last_checked_at");