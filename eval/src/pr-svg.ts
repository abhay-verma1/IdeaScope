import type { Confusion } from '@ideascope/core';

export interface CurveSeries {
  label: string;
  color: string;
  curve: readonly Confusion[];
  averagePrecision: number;
}

const W = 560;
const H = 420;
const M = { top: 24, right: 24, bottom: 56, left: 64 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

const x = (recall: number) => M.left + recall * PW;
const y = (precision: number) => M.top + (1 - precision) * PH;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function prCurveSvg(series: readonly CurveSeries[], chance: number): string {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const grid = ticks
    .map(
      (t) =>
        `<line x1="${x(0)}" x2="${x(1)}" y1="${y(t)}" y2="${y(t)}" stroke="#e4e3df" stroke-width="1"/>` +
        `<text x="${M.left - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>` +
        `<text x="${x(t)}" y="${M.top + PH + 18}" text-anchor="middle">${t}</text>`,
    )
    .join('');
  const lines = series
    .map((s) => {
      const pts = s.curve.flatMap((p, i) => {
        const prevRecall = i === 0 ? 0 : s.curve[i - 1]!.recall;
        return [`${x(prevRecall)},${y(p.precision)}`, `${x(p.recall)},${y(p.precision)}`];
      });
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
    })
    .join('');
  const legendTop = M.top + PH - 12 - series.length * 20;
  const legend = series
    .map(
      (s, i) =>
        `<rect x="${M.left + 12}" y="${legendTop + i * 20}" width="12" height="3" rx="1.5" fill="${s.color}"/>` +
        `<text x="${M.left + 30}" y="${legendTop + 5 + i * 20}">${escape(s.label)} (AP ${s.averagePrecision.toFixed(2)})</text>`,
    )
    .join('');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" font-size="12" fill="#52514e">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    grid,
    `<line x1="${x(0)}" x2="${x(1)}" y1="${y(chance)}" y2="${y(chance)}" stroke="#52514e" stroke-width="1" stroke-dasharray="4 4"/>`,
    `<text x="${x(1)}" y="${y(chance) - 6}" text-anchor="end">chance (${chance.toFixed(2)})</text>`,
    lines,
    legend,
    `<text x="${M.left + PW / 2}" y="${H - 12}" text-anchor="middle" fill="#0b0b0b">Recall</text>`,
    `<text transform="translate(16 ${M.top + PH / 2}) rotate(-90)" text-anchor="middle" fill="#0b0b0b">Precision</text>`,
    '</svg>',
  ].join('\n');
}
