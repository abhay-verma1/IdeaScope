-- One HNSW index per embedding model. The embeddings column is untyped (models have
-- different dimensions), so each index covers only its model's rows (WHERE) and casts
-- to that model's fixed dimension. kNN queries must use the same cast and filter to hit it:
--   ORDER BY embedding::vector(768) <=> $query WHERE model = 'nomic-embed-text'
-- vector_cosine_ops: the planner uses these for the cosine-distance operator <=>.
-- Keep in sync with EMBEDDING_MODELS in packages/shared/src/embeddings.ts.
CREATE INDEX "embeddings_nomic_embed_text_hnsw" ON "embeddings"
  USING hnsw ((embedding::vector(768)) vector_cosine_ops)
  WHERE model = 'nomic-embed-text';
--> statement-breakpoint
CREATE INDEX "embeddings_bge_small_en_v1_5_hnsw" ON "embeddings"
  USING hnsw ((embedding::vector(384)) vector_cosine_ops)
  WHERE model = 'bge-small-en-v1.5';
