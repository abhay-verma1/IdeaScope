// Clamp a number into [min, max].
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) {
    throw new RangeError('clamp: value is NaN');
  }
  if (min > max) {
    throw new RangeError(`clamp: min (${min}) is greater than max (${max})`);
  }
  const clamped = Math.min(max, Math.max(min, value));
  // Normalise -0 to 0 so equality checks and JSON output stay predictable.
  return clamped === 0 ? 0 : clamped;
}
