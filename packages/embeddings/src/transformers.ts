import { z } from 'zod';
import type { RawEmbedder } from './provider';

const vectorsSchema = z.array(z.array(z.number()));

/**
 * Runs a model in-process with transformers.js (ONNX Runtime). No extra service, which is
 * why it suits small free-tier hosts that can't run Ollama.
 *
 * The library (and its ~100 MB native runtime) is imported lazily on first use, so
 * processes that only use Ollama never load it. The model files (~35 MB, int8-quantised)
 * download from Hugging Face on first use and are cached in `cacheDir`.
 *
 * BGE models use the [CLS] token's vector as the sentence embedding (not mean pooling).
 */
export function createTransformersEmbedder(options: {
  huggingFaceId: string;
  cacheDir?: string;
}): RawEmbedder {
  type Extractor = (
    texts: string[],
    opts: { pooling: 'cls'; normalize: boolean },
  ) => Promise<{ tolist(): unknown }>;
  let extractor: Promise<Extractor> | null = null;

  async function load(): Promise<Extractor> {
    const { pipeline, env } = await import('@huggingface/transformers');
    if (options.cacheDir) env.cacheDir = options.cacheDir;
    const pipe = await pipeline('feature-extraction', options.huggingFaceId, { dtype: 'q8' });
    return (texts, opts) => pipe(texts, opts);
  }

  return async (texts) => {
    // Load once; concurrent first calls share the same promise. Reset on failure so a
    // transient download error can be retried.
    extractor ??= load().catch((error: unknown) => {
      extractor = null;
      throw error;
    });
    const run = await extractor;
    const output = await run(texts, { pooling: 'cls', normalize: true });
    return vectorsSchema.parse(output.tolist());
  };
}
