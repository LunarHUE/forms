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
import { baselineOnSubmit } from "../baseline-on-submit.js";
import { type History, history } from "../history.js";
import { journal } from "../journal.js";

const definition = define({ defaultValues: { title: "", tags: ["a"] }, onSubmit: ({ title }) => title.length });
const other = (_change: { values?: { count: number } }) => {};

describe("baselineOnSubmit", () => {
  it("takes forms with and without fields, and needs no other feature", () => {
    const { form } = mountDefinition(withPlan(definition, (plan, made, update) => pipe(plan, baselineOnSubmit(made, update))));
    expectTypeOf(form.baselineOnSubmit).toEqualTypeOf<void>();
    expectTypeOf(form.get().baseline.title).toEqualTypeOf<string>();
    const fields = mountDefinition(withPlan(
      pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields: { title: field(""), rows: each({ id: field(0) }) }, onSubmit: () => {} }),
      (plan, made, update) => pipe(plan, journal(), baselineOnSubmit(made, update), history(made)),
    ));
    expectTypeOf(fields.form.history).toEqualTypeOf<History>();
  });

  it("refuses another form's update, and to be added twice", () => {
    expectTypeOf(baselineOnSubmit).parameter(1).toBeFunction();
    // @ts-expect-error It writes other values.
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, baselineOnSubmit(made, other))));
    // @ts-expect-error The name is taken.
    mountDefinition(withPlan(definition, (plan, made, update) => pipe(plan, baselineOnSubmit(made, update), baselineOnSubmit(made, update))));
  });
});
