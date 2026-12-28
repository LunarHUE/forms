import { expect, it } from "vitest";

import { columnScale, fittedLogScale, signedScale } from "./scale";

it("is logarithmic when the largest value is 20 times the smallest", () => {
  expect(columnScale([100, 1999]).kind).toBe("linear");
  expect(columnScale([100, 2000]).kind).toBe("log");
});

it("starts a logarithmic axis at a round value below the smallest", () => {
  const { ticks, position } = columnScale([728, 16_001, 83_340]);
  expect(ticks).toEqual([500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]);
  expect(position(500)).toBe(0);
  expect(position(100_000)).toBe(1);
  // Equal ratios are equal distances.
  expect(position(2000) - position(1000)).toBeCloseTo(position(20_000) - position(10_000));
});

it("leaves room under a smallest value that is itself round", () => {
  const { ticks, position } = columnScale([500, 50_000]);
  expect(ticks[0]).toBe(200);
  expect(position(500)).toBeGreaterThan(0.1);
});

it("has a tick per decade over a wide range", () => {
  expect(columnScale([5, 90_000]).ticks).toEqual([1, 10, 100, 1000, 10_000, 100_000]);
});

it("falls back to a linear axis through 0", () => {
  for (const values of [[0, 80_000], [430, 311], [0], []]) {
    const { kind, ticks, baseline, position } = columnScale(values);
    expect(kind).toBe("linear");
    expect([ticks[0], baseline, position(0)]).toEqual([0, 0, 0]);
    expect(position(Math.max(0, ...values))).toBeLessThanOrEqual(1);
  }
  expect(columnScale([-5, 80_000]).kind).toBe("linear");
});

it("covers the largest value with round ticks", () => {
  expect(signedScale([100]).ticks).toEqual([0, 25, 50, 75, 100]);
  expect(signedScale([110_000]).ticks).toEqual([0, 50_000, 100_000, 150_000]);
});

it("puts negative values under the 0 line", () => {
  const { ticks, position } = signedScale([-2000, 20_000]);
  expect(ticks).toEqual([-10_000, 0, 10_000, 20_000]);
  expect(position(0)).toBeCloseTo(1 / 3);
  expect(position(-2000)).toBeLessThan(position(0));
  expect(signedScale([-3000, -1000]).ticks).toEqual([-3000, -2000, -1000, 0]);
});

it("fits a logarithmic axis to values that are close together", () => {
  const { kind, ticks, position } = fittedLogScale([69_179, 84_732, 104_327]);
  expect(kind).toBe("log");
  expect(ticks).toEqual([70_000, 80_000, 90_000, 100_000]);
  expect(position(69_179)).toBeCloseTo(0.0536, 3);
  expect(position(104_327)).toBeCloseTo(1 - position(69_179));
  // Equal ratios are equal distances.
  expect(position(80_000) - position(72_000)).toBeCloseTo(position(100_000) - position(90_000));
});

it("keeps every tick of a fitted axis inside it", () => {
  for (const values of [[50_000], [500, 40_000], [223_473, 327_080]]) {
    const { ticks, position } = fittedLogScale(values);
    expect(ticks.length).toBeGreaterThan(1);
    for (const at of [...ticks, ...values].map(position)) {
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThanOrEqual(1);
    }
  }
});

it("fits nothing below 0 or without values", () => {
  for (const values of [[0, 10], [-4, 10], []]) expect(fittedLogScale(values).kind).toBe("linear");
});
