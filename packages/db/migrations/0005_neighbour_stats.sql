CREATE TABLE "neighbour_stats" (
	"document_id" bigint NOT NULL,
	"model" text NOT NULL,
	"k" integer NOT NULL,
	"top1" double precision NOT NULL,
	"mean_top_k" double precision NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "neighbour_stats_document_id_model_pk" PRIMARY KEY("document_id","model")
);
--> statement-breakpoint
ALTER TABLE "neighbour_stats" ADD CONSTRAINT "neighbour_stats_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "neighbour_stats_model_computed_at_idx" ON "neighbour_stats" USING btree ("model","computed_at");