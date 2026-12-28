import { describe, expect, expectTypeOf, it } from "vitest";

import type { Metrics } from "../../../../../comparisons/business-app/scripts/metrics";
import { FIXTURE } from "./fixture";
import { chartMetrics, signedSize, steps, type ChartMetrics } from "./metrics";

describe("chartMetrics", () => {
  it("accepts metrics.json and drops what the charts don't read", () => {
    expectTypeOf<Metrics>().toExtend<ChartMetrics>();
    const extra = { ...FIXTURE, versions: {}, libraries: FIXTURE.libraries.map((library) => ({ ...library, full: {} })) };
    expect(chartMetrics(extra)).toEqual(FIXTURE);
  });

  it("rejects a library without one build per stage", () => {
    const [library] = FIXTURE.libraries;
    const broken = { ...FIXTURE, libraries: [{ ...library, builds: library.builds.slice(1) }] };
    expect(() => chartMetrics(broken)).toThrow("lunarhue has 8 builds for 8 pages");
  });
});

it("steps add up to the difference between the last build and the shell", () => {
  const changes = steps(FIXTURE, "minified").map((step) => step.changes[1]);
  expect(changes).toHaveLength(8);
  expect(changes[6]).toBe(-4000);
  expect(changes.reduce((total, change) => total + change, 0)).toBe(116_000);
});

it("signedSize keeps small changes in bytes", () => {
  expect([1234, 4, 0, -4, -1234].map(signedSize)).toEqual(["+1.23 kB", "+4 B", "0 B", "\u22124 B", "\u22121.23 kB"]);
});
