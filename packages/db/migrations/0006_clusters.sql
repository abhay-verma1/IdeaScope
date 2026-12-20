CREATE TABLE "clusters" (
	"model" text NOT NULL,
	"cluster_id" integer NOT NULL,
	"size" integer NOT NULL,
	"label_terms" text[] NOT NULL,
	"centroid" vector NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clusters_model_cluster_id_pk" PRIMARY KEY("model","cluster_id")
);
--> statement-breakpoint
CREATE TABLE "document_clusters" (
	"document_id" bigint NOT NULL,
	"model" text NOT NULL,
	"cluster_id" integer NOT NULL,
	CONSTRAINT "document_clusters_document_id_model_pk" PRIMARY KEY("document_id","model")
);
--> statement-breakpoint
ALTER TABLE "document_clusters" ADD CONSTRAINT "document_clusters_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_clusters_model_cluster_idx" ON "document_clusters" USING btree ("model","cluster_id");