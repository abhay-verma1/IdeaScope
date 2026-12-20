CREATE TABLE "embeddings" (
	"document_id" bigint NOT NULL,
	"model" text NOT NULL,
	"dimensions" integer NOT NULL,
	"embedding" vector NOT NULL,
	"text_hash" text NOT NULL,
	"embedded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "embeddings_document_id_model_pk" PRIMARY KEY("document_id","model"),
	CONSTRAINT "embeddings_dimensions_match" CHECK (vector_dims("embeddings"."embedding") = "embeddings"."dimensions")
);
--> statement-breakpoint
ALTER TABLE "embeddings" ADD CONSTRAINT "embeddings_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;