import { EMBEDDING_MODELS, type EmbeddingModelName } from '@ideascope/shared';
import { createOllamaEmbedder } from './ollama';
import { wrapEmbedder, type EmbeddingProvider } from './provider';
import { createTransformersEmbedder } from './transformers';

export interface EmbeddingConfig {
  /** e.g. http://ollama:11434 */
  ollamaUrl: string;
  /** Where transformers.js caches downloaded models. */
  transformersCacheDir?: string;
}

/** Picks the backend for a model from the registry in @ideascope/shared. */
export function createEmbeddingProvider(
  model: EmbeddingModelName,
  config: EmbeddingConfig,
): EmbeddingProvider {
  const spec = EMBEDDING_MODELS[model];
  switch (spec.provider) {
    case 'ollama':
      return wrapEmbedder(model, createOllamaEmbedder({ baseUrl: config.ollamaUrl, model }));
    case 'transformers':
      return wrapEmbedder(
        model,
        createTransformersEmbedder({
          huggingFaceId: spec.huggingFaceId,
          ...(config.transformersCacheDir ? { cacheDir: config.transformersCacheDir } : {}),
        }),
      );
  }
}
