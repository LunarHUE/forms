import { describe, expectTypeOf, it } from "vitest";
import type { FormStateSnapshot } from "../../internal/form-state.js";
import type { DeepReadonly } from "../../value.js";
import { planRebase } from "../rebase-plan.js";

interface Values {
  name: string;
  tags: string[];
  note?: string;
}

declare const snapshot: FormStateSnapshot<Values>;
declare const server: Values;

describe("planRebase types", () => {
  it("plans a form's values from its snapshot and a mutable copy", () => {
    const { values: current, baseline } = snapshot;
    const plan = planRebase({ current, baseline, incoming: server, equals: Object.is }, () => "keep");
    expectTypeOf(plan.values).toEqualTypeOf<DeepReadonly<Values>>();
  });

  it("takes the type from the current value alone", () => {
    const { values: current, baseline } = snapshot;
    const loose: { name: string; port: number } = { name: "", port: 1 };
    expectTypeOf(planRebase({ current: { name: "" }, baseline: loose, incoming: loose, equals: Object.is }, () => "take").values).toEqualTypeOf<{ name: string }>();
    // @ts-expect-error The incoming value lacks `tags`.
    planRebase({ current, baseline, incoming: { name: "" }, equals: Object.is }, () => "keep");
    // @ts-expect-error The baseline has another type.
    planRebase({ current, baseline: 1, incoming: server, equals: Object.is }, () => "keep");
  });

  it("gives resolve unknown values and takes only a decision", () => {
    const { values: current, baseline } = snapshot;
    const input = { current, baseline, incoming: server, equals: Object.is };
    planRebase(input, ({ value, dirty }) => {
      expectTypeOf(value).toBeUnknown();
      expectTypeOf(dirty).toBeBoolean();
      return { value };
    });
    // @ts-expect-error Not a decision.
    planRebase(input, () => "skip");
  });
});
