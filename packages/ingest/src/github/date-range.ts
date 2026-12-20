const MS_PER_DAY = 86_400_000;

/** Parses a YYYY-MM-DD string to a whole UTC day number (days since 1970-01-01). */
export function toDayNumber(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new RangeError(`not a YYYY-MM-DD date: ${isoDate}`);
  const [, y, m, d] = match;
  const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
  const day = ms / MS_PER_DAY;
  // Date.UTC silently rolls 2023-02-30 into March; reject it instead.
  if (fromDayNumber(day) !== isoDate) throw new RangeError(`invalid calendar date: ${isoDate}`);
  return day;
}

export function fromDayNumber(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

export type DateRange = readonly [from: string, to: string];

/**
 * Splits an inclusive date range into two halves that don't overlap and leave no gaps.
 * Returns null for a single-day range, which can't be split further.
 *
 * GitHub search caps every query at 1,000 results, so a slice with more matches is
 * bisected recursively. Like binary search, the number of splits grows with
 * log2(days), and each half is fetched independently.
 */
export function splitDateRange(from: string, to: string): [DateRange, DateRange] | null {
  const a = toDayNumber(from);
  const b = toDayNumber(to);
  if (a > b) throw new RangeError(`from (${from}) is after to (${to})`);
  if (a === b) return null;
  const mid = Math.floor((a + b) / 2);
  return [
    [from, fromDayNumber(mid)],
    [fromDayNumber(mid + 1), to],
  ];
}
