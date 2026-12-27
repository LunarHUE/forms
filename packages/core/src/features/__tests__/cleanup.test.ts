import { expect, it, vi } from "vitest";
import { pipe } from "../../define/pipe.js";
import { feature } from "../feature.js";
import { featurePlan, installFeatures } from "../plan.js";

const base = featurePlan<object>({});
const refused = "This form can't run feature cleanups, because nothing disposes it.";

it("refuses a cleanup on a form installed without a lifecycle", () => {
  const cleanup = vi.fn<() => void>();
  const timer = feature({ name: "timer", setup: ({ onCleanup }) => onCleanup(cleanup) });
  expect(() => installFeatures(pipe(base, timer()), {})).toThrow(refused);
  expect(cleanup).not.toHaveBeenCalled();
});

it("refuses one registered after setup too", () => {
  const timer = feature({ name: "timer", setup: ({ onCleanup }) => ({ start: () => onCleanup(() => {}) }) });
  const form = installFeatures(pipe(base, timer()), {});
  expect(() => form.timer.start()).toThrow(refused);
});

it("hands each cleanup to the caller's lifecycle without running it", () => {
  const collected: (() => void)[] = [];
  const cleanup = vi.fn<() => void>();
  const timer = feature({
    name: "timer",
    setup: ({ onCleanup }, delay: number) => {
      onCleanup(cleanup);
      return { delay };
    },
  });
  const form = installFeatures(pipe(base, timer(5)), {}, (registered) => { collected.push(registered); });
  expect(form.timer.delay).toBe(5);
  expect(collected).toEqual([cleanup]);
  expect(cleanup).not.toHaveBeenCalled();
});
