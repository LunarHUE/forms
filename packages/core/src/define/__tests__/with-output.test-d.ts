import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate, type Field } from "../../fields/field.js";
import type { Fieldset } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import { validateWith } from "../../validation/dependencies.js";
import type { CheckSiblings } from "../../validation/fieldset.js";
import { defineForm, type InputOf, type OutputOf, type PropsOf, type ResultOf, type SubmitContext } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { mountForm } from "../headless.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput, type OutputDefinition } from "../with-output.js";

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

declare const afterStart: (end: number, values: { start: number }) => { message: string } | undefined;
declare const fewerThan: (rows: readonly unknown[], values: { max: number }) => { message: string } | undefined;
declare const numeric: StandardSchemaV1<string, number>;
declare const formTypes: ConfigOption["~form"];
const mountAny = <F extends Fieldset>(definition: OutputDefinition<ConfigOption, F, undefined, undefined>) => mountFields({ definition, engine });

describe("rows and sibling checks", () => {
  const end = field(0, validateWith(["start"], afterStart));
  const range = { start: field(0), end };
  const limited = field(each(range), validateWith(["max"], fewerThan));

  it("types nested rows with their output", () => {
    const lines = each({ due: schemaField(date, ""), parts: each({ ...range, due: schemaField(date, "") }) });
    const form = define({
      fields: { lines },
      onSubmit: (values) => {
        expectTypeOf(values).toEqualTypeOf<{ lines: { due: Date; parts: { start: number; end: number; due: Date }[] }[] }>();
        return values.lines.length;
      },
    });
    const mounted = mountFields({ definition: form, engine });
    expectTypeOf(mounted.form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    mounted.form.field("lines").setValue([{ due: "", parts: [{ start: 0, end: 1, due: "" }] }]);
    // @ts-expect-error A row is edited as a string.
    mounted.form.field("lines").setValue([{ due: new Date(), parts: [] }]);
  });

  it("takes checks that find what they read beside their field", () => {
    const form = define((props: { max: number }) => ({
      fields: { ...range, max: field(props.max), group: range, rows: limited },
      onSubmit: (values) => values.rows.map((row) => row.end),
    }));
    expectTypeOf(mountFields({ definition: form, engine }, { max: 1 }).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number[]>>>();
  });

  it("refuses a name that is missing or has another type", () => {
    expectTypeOf<{ end: typeof end }>().not.toExtend<CheckSiblings<{ end: typeof end }>>();
    // @ts-expect-error There is no "start".
    define({ fields: { end } });
    // @ts-expect-error Nor is there one in a callback's config.
    define(() => ({ fields: { end } }));
    // @ts-expect-error "start" is a string.
    define({ fields: { start: field(""), end } });
    // @ts-expect-error The check reads the edited string, not the schema's output.
    define({ fields: { start: schemaField(numeric, ""), end } });
    // @ts-expect-error "start" is outside the group.
    define({ fields: { start: field(0), group: { end } } });
    // @ts-expect-error "start" is outside the row.
    define({ fields: { start: field(0), rows: each({ end }) } });
    // @ts-expect-error A nested row lacks "start".
    define({ fields: { rows: each({ ...range, inner: each({ end }) }) } });
    // @ts-expect-error The array's check reads "max".
    define({ fields: { rows: limited } });
  });

  it("keeps the requirement at the mount, for a definition made some other way", () => {
    type Fields = { end: typeof end };
    expectTypeOf<ReturnType<OutputDefinition<ConfigOption, Fields, undefined, undefined>["resolve"]>["fields"]>().toEqualTypeOf<
      Fields & CheckSiblings<Fields>
    >();
    // @ts-expect-error There is no "start".
    mountFields({ definition: { resolve: () => ({ defaultValues: { end: 0 }, props: undefined, fields: { end }, "~form": formTypes }) }, engine });
    mountFields({ definition: { resolve: () => ({ defaultValues: { start: 0, end: 0 }, props: undefined, fields: range, "~form": formTypes }) }, engine });
  });

  it("lets a generic caller pass a definition on", () => {
    expectTypeOf(mountAny(define({ fields: range })).form.field("end").get().value).toEqualTypeOf<number>();
  });
});
