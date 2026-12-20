import { buildRiskReport, CATALOGUE_CHECKED_AT } from '@ideascope/core';
import type { RiskEstimate } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { estimateSummary } from './projects';

function estimate(over: Partial<RiskEstimate['report']['time']> = {}): RiskEstimate {
  const report = buildRiskReport({
    capabilities: ['payments', 'realtime', 'llm'],
    services: ['stripe'],
    mentionsDataset: false,
    similar: [],
    corpusEarlyStop: null,
    klocSamples: [],
    now: new Date('2026-10-28Z'),
  });
  return {
    detected: { capabilities: [], services: [], mentionsDataset: false },
    used: { capabilities: ['payments', 'realtime', 'llm'], services: ['stripe'] },
    report: { ...report, time: { ...report.time, ...over } },
    similarProjects: 0,
    notes: [],
    catalogueCheckedAt: CATALOGUE_CHECKED_AT,
  };
}

const weeks = { p25: 2, median: 3, p75: 4 };

describe('estimateSummary', () => {
  it('is null for analyses made before M7', () => {
    expect(estimateSummary(undefined)).toBeNull();
  });

  it('takes the highest level and the components at it', () => {
    const s = estimateSummary(estimate());
    expect(s?.riskLevel).toBe('high');
    expect(s?.highestRisks).toEqual(['Scope size', 'Deployment complexity']);
    expect(s?.launchCostAtLeast).toBe(true);
  });

  it('prefers release-based time, then the pace fallback in days', () => {
    const release = { p25: 10, median: 20, p75: 30 };
    expect(estimateSummary(estimate({ daysToFirstRelease: release }))).toMatchObject({
      timeDays: release,
      timeMethod: 'release',
    });
    const pace = {
      weeks,
      effortCommits: weeks,
      effortSamples: 8,
      commitsPerWeek: 5,
      paceSamples: 8,
    };
    expect(estimateSummary(estimate({ paceBased: pace }))).toMatchObject({
      timeDays: { p25: 14, median: 21, p75: 28 },
      timeMethod: 'pace',
    });
  });

  it('handles estimates stored before the pace fallback existed', () => {
    const old = estimate();
    delete (old.report.time as { paceBased?: unknown }).paceBased;
    expect(estimateSummary(old)).toMatchObject({ timeDays: null, timeMethod: null });
  });
});
