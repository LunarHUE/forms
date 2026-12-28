import { describe, expectTypeOf, it } from "vitest";
import { pipe } from "../../define/pipe.js";
import { feature, type FeatureContext } from "../feature.js";
import { featurePlan, installFeatures } from "../plan.js";

const base = featurePlan<object>({});

describe("onCleanup types", () => {
  it("leaves the arguments and the API inferred", () => {
    const timer = feature({
      name: "timer",
      setup: ({ onCleanup }, delay: number) => {
        expectTypeOf(onCleanup).toEqualTypeOf<(cleanup: () => void) => void>();
        // @ts-expect-error A cleanup gets no arguments.
        onCleanup((_form: object) => {});
        // @ts-expect-error A cleanup is a function.
        onCleanup(undefined);
        return { delay };
      },
    });
    expectTypeOf(timer).parameters.toEqualTypeOf<[delay: number]>();
    expectTypeOf(installFeatures(pipe(base, timer(1)), {}).timer).toEqualTypeOf<{ delay: number }>();
  });

  it("is in the context beside the required features", () => {
    const save = feature({
      name: "save",
      requires: ["timer"],
      setup: ({ form, onCleanup }: FeatureContext<{ timer: { stop(): void } }>) => onCleanup(() => form.timer.stop()),
    });
    expectTypeOf(save).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error timer is missing.
    pipe(base, save());
  });

  it("lets a caller with a lifecycle collect the cleanups", () => {
    const cleanups: (() => void)[] = [];
    installFeatures(base, {}, (cleanup) => {
      expectTypeOf(cleanup).toEqualTypeOf<() => void>();
      cleanups.push(cleanup);
    });
    // @ts-expect-error The third argument registers cleanups. It isn't one.
    installFeatures(base, {}, (first: string) => { void first; });
  });
});
