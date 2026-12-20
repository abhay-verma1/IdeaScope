import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  averagePrecision,
  bestF1,
  buildCalibration,
  confusionAt,
  crossValidatedF1,
  cosineSimilarity,
  estimationThreshold,
  precisionRecallCurve,
  quantile,
  TREND_SIMILARITY_QUANTILE,
  type Confusion,
  type ScoredPair,
} from '@ideascope/core';
import { createDb, getRepoEmbeddings, loadNeighbourStats } from '@ideascope/db';
import { buildIdeaText, createEmbeddingProvider } from '@ideascope/embeddings';
import { EMBEDDING_MODEL_NAMES } from '@ideascope/shared';
import { loadPairs, type Pair } from './pairs';
import { prCurveSvg } from './pr-svg';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const results = join(root, 'results');
const COLORS = ['#2a78d6', '#eb6834'];
const DEFAULT_DB = 'postgres://ideascope:ideascope@localhost:5432/ideascope';

interface ModelResult {
  model: string;
  scored: (Pair & { score: number })[];
  averagePrecision: number;
  thresholds: { name: string; why: string; confusion: Confusion }[];
  best: Confusion | null;
  crossValidated: Confusion | null;
  curve: Confusion[];
}

async function main() {
  const pairs = loadPairs(join(root, 'pairs.json'));
  const { db, sql } = createDb(process.env.DATABASE_URL ?? DEFAULT_DB);
  const out: ModelResult[] = [];

  try {
    for (const model of EMBEDDING_MODEL_NAMES) {
      const provider = createEmbeddingProvider(model, {
        ollamaUrl: process.env.OLLAMA_URL ?? 'http://localhost:11434',
        ...(process.env.TRANSFORMERS_CACHE_DIR
          ? { transformersCacheDir: process.env.TRANSFORMERS_CACHE_DIR }
          : {}),
      });
      const vectors = await getRepoEmbeddings(db, model, [...new Set(pairs.map((p) => p.repo))]);
      const missing = [
        ...new Set(pairs.filter((p) => !vectors.has(p.repo.toLowerCase())).map((p) => p.repo)),
      ];
      if (missing.length > 0) {
        throw new Error(`${model}: no stored vector for ${missing.join(', ')}`);
      }

      const scored: ModelResult['scored'] = [];
      for (const p of pairs) {
        const text = buildIdeaText(
          { ...p.idea, features: [], techStack: [] },
          provider.maxInputChars,
        );
        const idea = await provider.embedIdea(text);
        scored.push({ ...p, score: cosineSimilarity(idea, vectors.get(p.repo.toLowerCase())!) });
      }

      const calibration = buildCalibration(await loadNeighbourStats(db, model));
      if (!calibration) throw new Error(`${model}: corpus not calibrated`);
      const points: ScoredPair[] = scored.map((s) => ({ score: s.score, similar: s.similar }));
      out.push({
        model,
        scored,
        averagePrecision: averagePrecision(points),
        thresholds: [
          {
            name: 'Trend cut-off (M4)',
            why: 'median of the corpus crowding values',
            confusion: confusionAt(
              points,
              quantile(calibration.meanTopKSorted, TREND_SIMILARITY_QUANTILE),
            ),
          },
          {
            name: 'Estimate cut-off (M7)',
            why: '25th percentile of the corpus crowding values',
            confusion: confusionAt(points, estimationThreshold(calibration, model)),
          },
        ],
        best: bestF1(points),
        crossValidated: crossValidatedF1(
          scored.map((s) => ({ score: s.score, similar: s.similar, group: s.id.split('-')[0]! })),
        ),
        curve: precisionRecallCurve(points),
      });
      console.log(`${model}: average precision ${out.at(-1)!.averagePrecision.toFixed(3)}`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }

  mkdirSync(results, { recursive: true });
  writeFileSync(join(results, 'pairs.json'), JSON.stringify(out, null, 2));
  const chance = pairs.filter((p) => p.similar).length / pairs.length;
  writeFileSync(
    join(results, 'pr-curve.svg'),
    prCurveSvg(
      out.map((r, i) => ({
        label: r.model,
        color: COLORS[i % COLORS.length]!,
        curve: r.curve,
        averagePrecision: r.averagePrecision,
      })),
      chance,
    ),
  );
  writeFileSync(join(results, 'pairs.md'), report(out, pairs));
  console.log(`wrote ${results}`);
}

const f2 = (x: number) => x.toFixed(2);
const f3 = (x: number) => x.toFixed(3);

function report(models: readonly ModelResult[], pairs: readonly Pair[]): string {
  const count = (k: Pair['kind']) => pairs.filter((p) => p.kind === k).length;
  const lines = [
    '# Similarity evaluation results',
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`pnpm --filter @ideascope/eval pairs\`.`,
    `${pairs.length} pairs: ${count('positive')} similar, ${count('hard_negative')} hard negatives, ${count('easy_negative')} easy negatives.`,
    '',
    '| Model | Average precision | Threshold | Cut-off | Precision | Recall | F1 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const m of models) {
    const rows = m.thresholds.map((t) => ({ name: t.name, c: t.confusion }));
    if (m.best) rows.push({ name: 'Best F1 on these pairs (in-sample, optimistic)', c: m.best });
    if (m.crossValidated) {
      rows.push({ name: 'Best F1, leave-one-idea-out (honest)', c: m.crossValidated });
    }
    for (const { name, c } of rows) {
      lines.push(
        `| ${m.model} | ${f3(m.averagePrecision)} | ${name} | ${f3(c.threshold)} | ${f2(c.precision)} | ${f2(c.recall)} | ${f2(c.f1)} |`,
      );
    }
  }
  lines.push('', '![Precision-recall curves](pr-curve.svg)', '');
  for (const m of models) {
    if (!m.best) continue;
    const cut = m.best.threshold;
    const wrong = m.scored.filter((s) => s.score >= cut !== s.similar);
    lines.push(
      `## ${m.model}: mistakes at the best-F1 threshold (${f3(cut)})`,
      '',
      '| Pair | Label | Kind | Score | Idea | Repo |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const s of wrong.sort((a, b) => b.score - a.score)) {
      lines.push(
        `| ${s.id} | ${s.similar ? 'similar' : 'not similar'} | ${s.kind} | ${f3(s.score)} | ${s.idea.title} | ${s.repo} |`,
      );
    }
    if (wrong.length === 0) lines.push('| none | | | | | |');
    lines.push('');
  }
  return lines.join('\n');
}

await main();
