import { rebaseRows } from "../rebase-rows.js";
import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withTimedValidation } from "../../define/with-validation.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import type { RebaseConflict, RebaseDecision } from "../rebase-plan.js";
import { rebase, type RebaseResult } from "../rebase.js";

const definition = define({ defaultValues: { name: "", tags: ["a"] }, onSubmit: () => {} });
const take = () => "take" as const;

describe("rebase", () => {
  it("takes a copy of the form's values", () => {
    const { form } = mountDefinition(withPlan(definition, (plan, made, update) => pipe(plan, rebase(made, update))));
    expectTypeOf(form.rebase).returns.toEqualTypeOf<RebaseResult>();
    expectTypeOf(form.rebase).parameter(1).toEqualTypeOf<(conflict: RebaseConflict) => RebaseDecision>();
    const mutable: { name: string; tags: string[] } = { name: "", tags: [] };
    form.rebase(mutable, take);
    form.rebase(form.get().baseline, take);
    // @ts-expect-error A name is a string.
    form.rebase({ name: 1, tags: [] }, take);
    // @ts-expect-error The whole value is needed.
    form.rebase({ name: "" }, take);
    // @ts-expect-error There is no such decision.
    form.rebase(mutable, () => "merge");
  });

  it("fits forms with rows and timed checks", () => {
    const team = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields: { members: each({ id: field(0) }, { keyOf: ({ id }) => id }) } });
    const { form } = mountDefinition(withPlan(team, (plan, made, update) => pipe(plan, rebase(made, update, rebaseRows))));
    expectTypeOf(form.rebase).toBeCallableWith({ members: [{ id: 1 }] }, take);
    // @ts-expect-error An id is a number.
    form.rebase({ members: [{ id: "1" }] }, take);
  });

  it("types the update that features get", () => {
    mountDefinition(withPlan(
      definition,
      (plan, made, update) => {
        expectTypeOf(update).parameter(0).toEqualTypeOf<Partial<ReturnType<typeof made.get>>>();
        return plan;
      },
    ));
    const { form } = mountDefinition(definition);
    expectTypeOf(form).not.toHaveProperty("rebase");
  });
});
