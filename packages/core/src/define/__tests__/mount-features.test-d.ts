import { describe, expectTypeOf, it } from "vitest";
import { feature, type FeatureContext } from "../../features/feature.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import type { HeadlessForm, SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import type { FormFrom } from "../with-feature.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

interface Undoable {
  readonly undo: () => void;
}
const history = feature({ name: "history", setup: (_context, limit: number) => ({ undo: () => {}, limit }) });
const shortcuts = feature({
  name: "shortcuts",
  requires: ["history"],
  setup: ({ form }: FeatureContext<{ history: Undoable }>, key: string) => ({ key, press: form.history.undo }),
});

const contact = define(({ name }: { name: string }) => ({ defaultValues: { name, age: 0 }, onSubmit: async (values) => values.age }));
const props = { name: "Ada" };

describe("a form with features", () => {
  it("infers the form and each feature's API", () => {
    const { form } = mountDefinition(withPlan(contact, (plan, given) => {
      expectTypeOf(given).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
      return pipe(plan, history(given.get().values.age), shortcuts("z"));
    }), props);
    expectTypeOf(form.history).toEqualTypeOf<{ undo: () => void; limit: number }>();
    expectTypeOf(form.shortcuts.key).toEqualTypeOf<string>();
    expectTypeOf(form.field("age").get().value).toEqualTypeOf<number>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    // @ts-expect-error Nothing installed it.
    void form.autosave;
  });

  it("checks names and requirements against the form", () => {
    const journal = feature({ name: "history", setup: () => ({ undo: () => {}, entries: 0 }) });
    const { form } = mountDefinition(withPlan(contact, (plan) => pipe(plan, journal(), shortcuts("z"))), props);
    expectTypeOf(form.history.entries).toEqualTypeOf<number>();
    // @ts-expect-error history is missing.
    withPlan(contact, (plan) => pipe(plan, shortcuts("z")));
    const reset = feature({ name: "reset", setup: () => ({}) });
    // @ts-expect-error The form has its own reset.
    withPlan(contact, (plan) => pipe(plan, reset()));
  });

  it("keeps the submission's arguments", () => {
    const post = pipe(define, withSubmission<{ action: "draft" | "publish" }>())({ defaultValues: { title: "" }, onSubmit: () => 1 });
    const { form } = mountDefinition(withPlan(post, (plan) => pipe(plan, history(1))));
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: { action: "draft" | "publish" }]>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<number, { action: "draft" | "publish" }>>();
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
  });
});

describe("a form with fields and features", () => {
  const count: StandardSchemaV1<string, number> = {
    "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: Number(value) }) },
  };
  const fields = { nights: schemaField(count, "1"), guests: each({ name: field("") }) };
  const config = { fields, onSubmit: (values: { nights: number }) => values.nights };
  const timing = withTimedValidation(fieldTiming());

  it("types them beside rows and timed handles", () => {
    const booking = pipe(define, withFields, withRows, timing)(config);
    const { form } = mountDefinition(withPlan(booking, (plan, given) => {
      expectTypeOf(given).toEqualTypeOf<FormFrom<typeof booking>>();
      expectTypeOf(given).toHaveProperty("rows");
      return pipe(plan, history(1), shortcuts("z"));
    }));
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
    expectTypeOf(form.shortcuts.key).toEqualTypeOf<string>();
    expectTypeOf(form.field("nights").handleBlur).toEqualTypeOf<(this: void) => void>();
    expectTypeOf(form.rows("guests").get().items).toEqualTypeOf<readonly { name: string }[]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  });

  it("types them with either step or none", () => {
    const plain = mountDefinition(withPlan(pipe(define, withFields, withValidation)(config), (plan) => pipe(plan, history(1)))).form;
    expectTypeOf(plain.history.limit).toEqualTypeOf<number>();
    expectTypeOf(plain).not.toHaveProperty("rows");
    const tracked = mountDefinition(withPlan(pipe(define, withFields, withRows, withValidation)(config), (plan) => pipe(plan, history(1)))).form;
    expectTypeOf(tracked.history.limit).toEqualTypeOf<number>();
    expectTypeOf(tracked).toHaveProperty("rows");
    expectTypeOf(tracked).not.toHaveProperty("validate");
    const timed = mountDefinition(withPlan(pipe(define, withFields, timing)(config), (plan) => pipe(plan, history(1)))).form;
    expectTypeOf(timed.history.limit).toEqualTypeOf<number>();
    expectTypeOf(timed).toHaveProperty("validate");
  });

  it("reserves only what the form has", () => {
    const own = feature({ name: "rows", setup: () => ({ own: true }) });
    const { form } = mountDefinition(withPlan(pipe(define, withFields, withValidation)(config), (plan) => pipe(plan, own())));
    expectTypeOf(form.rows).toEqualTypeOf<{ own: boolean }>();
    const tracked = pipe(define, withFields, withRows, withValidation)(config);
    // @ts-expect-error This form has rows of its own.
    withPlan(tracked, (plan) => pipe(plan, own()));
  });

  it("keeps the submission's arguments", () => {
    const send = pipe(define, withFields, withRows, timing, withSubmission<{ notify: boolean }>())(config);
    const { form } = mountDefinition(withPlan(send, (plan) => pipe(plan, history(1))));
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: { notify: boolean }]>();
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
    expectTypeOf(form).toHaveProperty("rows");
  });
});
