import { describe, expectTypeOf, it } from "vitest";
import { defineForm } from "../../define/definition.js";
import { fieldRows } from "../../define/field-rows.js";
import { fieldTiming } from "../../define/field-timing.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { baselineOnSubmit } from "../baseline-on-submit.js";
import { type History, history } from "../history.js";
import { journal } from "../journal.js";

const engine = createSubmissionEngine;
const definition = defineForm({ defaultValues: { title: "", tags: ["a"] }, onSubmit: ({ title }) => title.length });
const other = (_change: { values?: { count: number } }) => {};

describe("baselineOnSubmit", () => {
  it("takes the forms of both mount functions, and needs no other feature", () => {
    const { form } = mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)) });
    expectTypeOf(form.baselineOnSubmit).toEqualTypeOf<void>();
    expectTypeOf(form.get().baseline.title).toEqualTypeOf<string>();
    const fields = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({ fields: { title: field(""), rows: each({ id: field(0) }) }, onSubmit: () => {} }),
      engine,
      rows: fieldRows(),
      timing: fieldTiming(),
      features: (plan, made, update) => pipe(plan, journal(), baselineOnSubmit(made, update), history(made)),
    });
    expectTypeOf(fields.form.history).toEqualTypeOf<History>();
  });

  it("refuses another form's update, and to be added twice", () => {
    expectTypeOf(baselineOnSubmit).parameter(1).toBeFunction();
    // @ts-expect-error It writes other values.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, baselineOnSubmit(made, other)) });
    // @ts-expect-error The name is taken.
    mountForm({ definition, engine, features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update), baselineOnSubmit(made, update)) });
  });
});
