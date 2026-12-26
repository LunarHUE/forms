import { describe, expectTypeOf, it } from "vitest";
import { field, validate, type Field } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { Settlement, SubmissionEngine } from "../submission/engine.js";
import { defineForm, type InputOf, type OutputOf, type PropsOf, type ResultOf, type SubmitContext } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { mountForm } from "./headless.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { mountFields, withOutput } from "./with-output.js";

interface Summary extends ConfigOption {
  readonly summary?: (input: this["~form"]["input"], output: this["~form"]["output"]) => void;
}
interface Input {
  name: string;
  event: { due: string };
}
interface Output {
  name: string;
  event: { due: Date };
}

declare const engine: SubmissionEngine;
declare const date: StandardSchemaV1<string, Date>;
declare const save: (values: Output) => Promise<{ id: number }>;
declare const required: (value: string) => { message: string } | undefined;

const event = { due: schemaField(date) };
const define = pipe(defineForm, withFields, withOutput);
const booking = define(({ due }: { due: string }) => ({
  fields: { name: field("", validate(required)), event },
  defaultValues: { event: { due } },
  onSubmit: (values, ctx) => {
    expectTypeOf(values).toEqualTypeOf<Output>();
    expectTypeOf(ctx).toEqualTypeOf<SubmitContext<Input, { due: string }>>();
    return save(values);
  },
}));

describe("a definition", () => {
  it("keeps the input, output, props and result apart", () => {
    expectTypeOf<InputOf<typeof booking>>().toEqualTypeOf<Input>();
    expectTypeOf<OutputOf<typeof booking>>().toEqualTypeOf<Output>();
    expectTypeOf<PropsOf<typeof booking>>().toEqualTypeOf<{ due: string }>();
    expectTypeOf<ResultOf<typeof booking>>().toEqualTypeOf<{ id: number }>();
    expectTypeOf(booking.resolve({ due: "" }).defaultValues).toEqualTypeOf<Input>();
  });

  it("infers from a static config too", () => {
    const form = define({ fields: { due: schemaField(date, "") }, onSubmit: (values) => values.due.getTime() });
    expectTypeOf<ResultOf<typeof form>>().toEqualTypeOf<number>();
    expectTypeOf(form.resolve).parameters.toEqualTypeOf<[]>();
  });

  it("refuses wrong configs", () => {
    expectTypeOf(define).parameter(0).not.toBeAny();
    // @ts-expect-error The due date has no default.
    define({ fields: { event } });
    // @ts-expect-error The default is the schema's input.
    define({ fields: { event }, defaultValues: { event: { due: new Date() } } });
    // @ts-expect-error onSubmit gets a date.
    define({ fields: { due: schemaField(date, "") }, onSubmit: (values: { due: string }) => values });
    // @ts-expect-error There is no output without fields.
    define({ defaultValues: { name: "" } });
    // @ts-expect-error withFields comes first.
    void (() => pipe(defineForm, withOutput));
  });

  it("types the options from earlier steps with the output", () => {
    const summarized = pipe(defineForm, configOption<Summary>("summary"), withFields, withOutput);
    summarized({
      fields: { due: schemaField(date, "") },
      summary: (input, output) => {
        expectTypeOf(input).toEqualTypeOf<{ due: string }>();
        expectTypeOf(output).toEqualTypeOf<{ due: Date }>();
      },
    });
    // @ts-expect-error An option after withOutput would lose the output's type.
    void (() => pipe(defineForm, withFields, withOutput, configOption<Summary>("summary")));
  });
});

describe("mountFields", () => {
  it("infers the form from the definition", () => {
    const { form, dispose } = mountFields({ definition: booking, engine }, { due: "" });
    expectTypeOf(form.field("event").get().value).toEqualTypeOf<{ readonly due: string }>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, { id: number }>>>();
    expectTypeOf(form.field("name").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
    expectTypeOf(form).not.toHaveProperty("update");
    expectTypeOf(dispose).toEqualTypeOf<() => void>();
    form.field("name").setErrors({ message: "Taken" });
    // @ts-expect-error The form holds the input, not the date.
    form.field("event").setValue({ due: new Date() });
  });

  it("needs the props, the engine and a definition with fields", () => {
    expectTypeOf(mountFields).parameter(0).not.toBeAny();
    // @ts-expect-error The props are required.
    mountFields({ definition: booking, engine });
    // @ts-expect-error The due date is a string.
    mountFields({ definition: booking, engine }, { due: 1 });
    // @ts-expect-error There is no default engine.
    mountFields({ definition: booking }, { due: "" });
    // @ts-expect-error This definition has no fields.
    mountFields({ definition: defineForm({ defaultValues: { name: "" } }), engine });
    // @ts-expect-error Its onSubmit takes the input, so nothing said it wants the output.
    mountFields({ definition: pipe(defineForm, withFields)({ fields: { due: schemaField(date, "") }, onSubmit: (values) => values.due.length }), engine });
  });

  it("is the only way to mount it, even when nothing transforms", () => {
    // @ts-expect-error mountForm wouldn't make the output.
    mountForm({ definition: booking, engine }, { due: "" });
    const plain = define({ fields: { name: field("", validate(required)) }, onSubmit: (values) => values.name });
    expectTypeOf(mountFields({ definition: plain, engine }).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, string>>>();
    // @ts-expect-error mountForm wouldn't run the checks.
    mountForm({ definition: plain, engine });
  });

  it("leaves the output of a field without a default or schema unknown", () => {
    const loose: Field<string> = field(validate(required));
    define({
      fields: { loose },
      defaultValues: { loose: "" },
      onSubmit: (values) => {
        expectTypeOf(values.loose).toEqualTypeOf<unknown>();
      },
    });
  });
});
