import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate, type Field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import { validateWith } from "../../validation/dependencies.js";
import type { CheckSiblings } from "../../validation/fieldset.js";
import { define as publicDefine } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf, SubmitContext } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import type { FieldsetError } from "../with-output.js";
import { withValidation } from "../with-validation.js";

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

declare const date: StandardSchemaV1<string, Date>;
declare const save: (values: Output) => Promise<{ id: number }>;
declare const required: (value: string) => { message: string } | undefined;

const event = fieldset({ due: schemaField(date) });
const define = pipe(publicDefine, withFields, withValidation);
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
    void (() => pipe(publicDefine, withValidation));
  });

  it("types the options from earlier steps with the output", () => {
    const summarized = pipe(publicDefine, configOption<Summary>("summary"), withFields, withValidation);
    summarized({
      fields: { due: schemaField(date, "") },
      summary: (input, output) => {
        expectTypeOf(input).toEqualTypeOf<{ due: string }>();
        expectTypeOf(output).toEqualTypeOf<{ due: Date }>();
      },
    });
    // @ts-expect-error An option after withValidation would lose the output's type.
    void (() => pipe(publicDefine, withFields, withValidation, configOption<Summary>("summary")));
  });
});

describe("a mounted form", () => {
  it("infers the form from the definition", () => {
    const { form, dispose } = mountDefinition(booking, { due: "" });
    expectTypeOf(form.field("event").get().value).toEqualTypeOf<{ readonly due: string }>();
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, { id: number }>>>();
    expectTypeOf(form.field("name").get().errors).toEqualTypeOf<readonly FieldsetError[]>();
    expectTypeOf(form).not.toHaveProperty("update");
    expectTypeOf(dispose).toEqualTypeOf<(this: void) => void>();
    form.field("name").setErrors({ message: "Taken" });
    // @ts-expect-error The form holds the input, not the date.
    form.field("event").setValue({ due: new Date() });
  });

  it("needs the props", () => {
    expectTypeOf(mountDefinition(booking, { due: "" }).form.get().values.name).toEqualTypeOf<string>();
    // @ts-expect-error The props are required.
    mountDefinition(booking);
    // @ts-expect-error The due date is a string.
    mountDefinition(booking, { due: 1 });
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
    const mounted = mountDefinition(form);
    expectTypeOf(mounted.form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
    mounted.form.field("lines").setValue([{ due: "", parts: [{ start: 0, end: 1, due: "" }] }]);
    // @ts-expect-error A row is edited as a string.
    mounted.form.field("lines").setValue([{ due: new Date(), parts: [] }]);
  });

  it("takes checks that find what they read beside their field", () => {
    const form = define((props: { max: number }) => ({
      fields: { ...range, max: field(props.max), group: fieldset(range), rows: limited },
      onSubmit: (values) => values.rows.map((row) => row.end),
    }));
    expectTypeOf(mountDefinition(form, { max: 1 }).form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number[]>>>();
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
    define({ fields: { start: field(0), group: fieldset({ end }) } });
    // @ts-expect-error "start" is outside the row.
    define({ fields: { start: field(0), rows: each({ end }) } });
    // @ts-expect-error A nested row lacks "start".
    define({ fields: { rows: each({ ...range, inner: each({ end }) }) } });
    // @ts-expect-error The array's check reads "max".
    define({ fields: { rows: limited } });
  });
});
