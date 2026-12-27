import { describe, expectTypeOf, it } from "vitest";
import { feature, type FeatureContext } from "../../features/feature.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine, type Settlement } from "../../submission/engine.js";
import { defineForm, type Definition } from "../definition.js";
import { fieldRows, type RowsForm } from "../field-rows.js";
import { fieldTiming, type Timed } from "../field-timing.js";
import { mountForm, type HeadlessForm, type MountedForm, type SubmitStatus } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";
import { withSubmission } from "../with-submission.js";

const engine = createSubmissionEngine;

interface Undoable {
  readonly undo: () => void;
}
const history = feature({ name: "history", setup: (_context, limit: number) => ({ undo: () => {}, limit }) });
const shortcuts = feature({
  name: "shortcuts",
  requires: ["history"],
  setup: ({ form }: FeatureContext<{ history: Undoable }>, key: string) => ({ key, press: form.history.undo }),
});

const contact = defineForm(({ name }: { name: string }) => ({ defaultValues: { name, age: 0 }, onSubmit: async (values) => values.age }));
const props = { name: "Ada" };

describe("mountForm with features", () => {
  it("infers the form and each feature's API", () => {
    const { form, dispose } = mountForm({
      definition: contact,
      engine,
      features: (plan, given) => {
        expectTypeOf(given).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
        return pipe(plan, history(given.get().values.age), shortcuts("z"));
      },
    }, props);
    expectTypeOf(form.history).toEqualTypeOf<{ undo: () => void; limit: number }>();
    expectTypeOf(form.shortcuts.key).toEqualTypeOf<string>();
    expectTypeOf(form.field("age").get().value).toEqualTypeOf<number>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    expectTypeOf(dispose).toEqualTypeOf<(this: void) => void>();
    // @ts-expect-error Nothing installed it.
    void form.autosave;
    // @ts-expect-error An installed API can't be replaced.
    form.history = { undo: () => {}, limit: 1 };
  });

  it("leaves a form without features as it is", () => {
    const plain = mountForm({ definition: contact, engine }, props);
    expectTypeOf(plain).toEqualTypeOf<MountedForm<{ name: string; age: number }, Promise<number>>>();
    const unset = mountForm({ definition: contact, engine, features: undefined }, props);
    expectTypeOf(unset).toEqualTypeOf<typeof plain>();
    const empty = mountForm({ definition: contact, engine, features: (plan) => plan }, props);
    expectTypeOf(empty).toEqualTypeOf<typeof plain>();
  });

  it("checks names and requirements against the form", () => {
    const journal = feature({ name: "history", setup: () => ({ undo: () => {}, entries: 0 }) });
    const { form } = mountForm({ definition: contact, engine, features: (plan) => pipe(plan, journal(), shortcuts("z")) }, props);
    expectTypeOf(form.history.entries).toEqualTypeOf<number>();
    // @ts-expect-error history is missing.
    mountForm({ definition: contact, engine, features: (plan) => pipe(plan, shortcuts("z")) }, props);
    const reset = feature({ name: "reset", setup: () => ({}) });
    // @ts-expect-error The form has its own reset.
    mountForm({ definition: contact, engine, features: (plan) => pipe(plan, reset()) }, props);
  });

  it("keeps the submission's arguments and a transformed output", () => {
    const post = pipe(defineForm, withSubmission<{ action: "draft" | "publish" }>())({ defaultValues: { title: "" }, onSubmit: () => 1 });
    const { form } = mountForm({ definition: post, engine, features: (plan) => pipe(plan, history(1)) });
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: { action: "draft" | "publish" }]>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<number, { action: "draft" | "publish" }>>();
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();

    const numeric: Definition<{ age: string }, { age: number }, undefined, boolean> = {
      resolve: () => ({ defaultValues: { age: "" }, props: undefined, onSubmit: ({ age }) => age > 1 }),
    };
    const transformed = mountForm({
      definition: numeric,
      engine,
      validate: (_form, { input }) => ({ input, output: { age: Number(input.age) } }),
      features: (plan) => pipe(plan, history(1)),
    });
    expectTypeOf(transformed.form.submit()).toEqualTypeOf<Promise<Settlement<undefined, boolean>>>();
    expectTypeOf(transformed.form.history.limit).toEqualTypeOf<number>();
    // @ts-expect-error Features don't make the output, so the check is still required.
    mountForm({ definition: numeric, engine, features: (plan) => pipe(plan, history(1)) });
  });
});

describe("mountFields with features", () => {
  const count: StandardSchemaV1<string, number> = {
    "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: Number(value) }) },
  };
  const fields = { nights: schemaField(count, "1"), guests: each({ name: field("") }) };
  const define = pipe(defineForm, withFields, withOutput);
  const booking = define({ fields, onSubmit: (values) => values.nights });
  const rows = fieldRows();
  const timing = fieldTiming();

  it("types them beside rows and timed handles", () => {
    const { form } = mountFields({
      definition: booking,
      engine,
      rows,
      timing,
      features: (plan, given) => {
        expectTypeOf(given).toEqualTypeOf<Timed<typeof fields, RowsForm<typeof fields, number>>["form"]>();
        return pipe(plan, history(1), shortcuts("z"));
      },
    });
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
    expectTypeOf(form.shortcuts.key).toEqualTypeOf<string>();
    expectTypeOf(form.field("nights").handleBlur).toEqualTypeOf<(this: void) => void>();
    expectTypeOf(form.rows("guests").get().items).toEqualTypeOf<readonly { name: string }[]>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  });

  it("types them with either option or none", () => {
    const features = { definition: booking, engine };
    const plain = mountFields({ ...features, features: (plan) => pipe(plan, history(1)) }).form;
    expectTypeOf(plain.history.limit).toEqualTypeOf<number>();
    expectTypeOf(plain).not.toHaveProperty("rows");
    const tracked = mountFields({ ...features, rows, features: (plan) => pipe(plan, history(1)) }).form;
    expectTypeOf(tracked.history.limit).toEqualTypeOf<number>();
    expectTypeOf(tracked).toHaveProperty("rows");
    expectTypeOf(tracked).not.toHaveProperty("validate");
    const timed = mountFields({ ...features, timing, features: (plan) => pipe(plan, history(1)) }).form;
    expectTypeOf(timed.history.limit).toEqualTypeOf<number>();
    expectTypeOf(timed).toHaveProperty("validate");
  });

  it("reserves only what the form has", () => {
    const own = feature({ name: "rows", setup: () => ({ own: true }) });
    const { form } = mountFields({ definition: booking, engine, features: (plan) => pipe(plan, own()) });
    expectTypeOf(form.rows).toEqualTypeOf<{ own: boolean }>();
    // @ts-expect-error This form has rows of its own.
    mountFields({ definition: booking, engine, rows, features: (plan) => pipe(plan, own()) });
  });

  it("keeps the submission's arguments", () => {
    const send = pipe(defineForm, withFields, withOutput, withSubmission<{ notify: boolean }>())({ fields, onSubmit: (values) => values.nights });
    const { form } = mountFields({ definition: send, engine, rows, timing, features: (plan) => pipe(plan, history(1)) });
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: { notify: boolean }]>();
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
    expectTypeOf(form).toHaveProperty("rows");
  });
});
