/** How many times the smallest size the largest is before the axis turns logarithmic. */
const LOG_RANGE = 20;
/** Keeps the smallest column clear of a logarithmic axis's baseline. */
const CLEARANCE = 1.2;
/** Up to this many decades, the axis also has ticks at 2 and 5. */
const FINE_DECADES = 3;

export interface Scale {
  readonly kind: "linear" | "log";
  /** In the values' unit, lowest first. */
  readonly ticks: readonly number[];
  /** The value columns grow from. */
  readonly baseline: number;
  /** How far up the axis a value is, from 0 to 1. */
  readonly position: (value: number) => number;
}

/**
 * One scale for every column. Linear from 0, unless the small columns would
 * vanish beside the large ones. A logarithmic axis has no 0, so it starts at a
 * round value below the smallest. It can't show 0 or less, which stays linear.
 */
export function columnScale(values: readonly number[]): Scale {
  const smallest = Math.min(...values);
  const largest = Math.max(...values);
  if (values.length === 0 || smallest <= 0 || largest / smallest < LOG_RANGE) return signedScale(values);

  const steps = Math.log10(largest / smallest) <= FINE_DECADES ? [1, 2, 5] : [1];
  const firstDecade = Math.floor(Math.log10(smallest)) - 1;
  const decades = Math.ceil(Math.log10(largest)) - firstDecade + 1;
  const round = Array.from({ length: decades }, (_, index) => steps.map((step) => step * 10 ** (firstDecade + index))).flat();
  const base = round.findLast((tick) => tick * CLEARANCE <= smallest) ?? smallest / 10;
  const top = round.find((tick) => tick >= largest) ?? largest;
  return {
    kind: "log",
    ticks: round.filter((tick) => tick >= base && tick <= top),
    baseline: base,
    position: (value) => Math.log(value / base) / Math.log(top / base),
  };
}

/** Linear through 0, with room below it when a value is negative. */
export function signedScale(values: readonly number[]): Scale {
  const smallest = Math.min(0, ...values);
  const largest = Math.max(0, ...values);
  const step = tickStep(largest - smallest || 1000, 4);
  const first = Math.floor(smallest / step);
  const ticks = multiples(step, first, Math.max(first + 1, Math.ceil(largest / step)));
  const [bottom = 0] = ticks;
  const span = (ticks[ticks.length - 1] ?? 1) - bottom;
  return { kind: "linear", ticks, baseline: 0, position: (value) => (value - bottom) / span };
}

/**
 * Logarithmic and only as tall as the values need, for lines that stay close
 * together. It has no baseline, so don't draw columns on it. Linear from 0 when
 * a value is 0 or less.
 */
export function fittedLogScale(values: readonly number[]): Scale {
  const smallest = Math.min(...values);
  const largest = Math.max(...values);
  if (values.length === 0 || smallest <= 0) return signedScale(values);

  // A margin of 6% of the height, and enough of one for values that are all equal.
  const margin = Math.max(1.02, (largest / smallest) ** 0.06);
  const bottom = smallest / margin;
  const top = largest * margin;
  const even = tickStep(top - bottom, 5);
  const ticks =
    top / bottom < 10
      ? multiples(even, Math.ceil(bottom / even), Math.floor(top / even))
      : roundValues(bottom, top, [1, 2, 5]);
  return {
    kind: "log",
    ticks,
    baseline: bottom,
    position: (value) => Math.log(value / bottom) / Math.log(top / bottom),
  };
}

/** A round step that splits `span` into about `count` parts, and never more. */
function tickStep(span: number, count: number): number {
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5].find((factor) => factor * power >= rough) ?? 10) * power;
}

const multiples = (step: number, first: number, last: number): number[] =>
  Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);

/** `steps` times every power of ten, from `low` to `high`. */
function roundValues(low: number, high: number, steps: readonly number[]): number[] {
  const first = Math.floor(Math.log10(low));
  return multiples(1, first, Math.ceil(Math.log10(high)))
    .flatMap((power) => steps.map((step) => step * 10 ** power))
    .filter((value) => value >= low && value <= high);
}
