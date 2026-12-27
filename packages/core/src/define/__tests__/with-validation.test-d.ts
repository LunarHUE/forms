import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { KeyedRows, RowFieldHandle } from "../../fields/keyed-rows.js";
import type { Row } from "../../fields/rows.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { validateWith } from "../../validation/dependencies.js";
import { define } from "../define.js";
import type { InputOf, OutputOf, PropsOf, ResultOf, SubmitContext } from "../definition.js";
import { configOption, type ConfigOption } from "../extension.js";
import { fieldTiming, type NestedBlur, type TimedHandle } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { type TimedDefine, type ValidatedDefine, withTimedValidation, withValidation } from "../with-validation.js";

interface Label extends ConfigOption {
  readonly label?: (values: this["~form"]["input"]) => string;
}
interface Summary extends ConfigOption {
  readonly summary?: (output: this["~form"]["output"]) => void;
}

declare const date: StandardSchemaV1<string, Date>;

describe("withValidation", () => {
  const defineChecked = withValidation(withRows(withFields(configOption<Label>("label")(define))));
  const required = validate((value: string) => (value ? undefined : { message: "Required" }));
  const tags = each({ id: field(""), weight: field(1) }, { keyOf: ({ id }) => id });
  const members = each({ id: field(""), name: field("", required), tags }, { keyOf: ({ id }) => id });

  it("keeps the types of the fields, props, options, result and rows", () => {
    const team = defineChecked((props: { title: string }) => ({
      fields: { title: field(""), members },
      defaultValues: { title: props.title },
      label: (values) => values.title,
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<InputOf<typeof team>>();
        expectTypeOf(ctx.props).toEqualTypeOf<{ title: string }>();
        return values.members.length;
      },
    }));
    type Member = { id: string; name: string; tags: { id: string; weight: number }[] };
    expectTypeOf<InputOf<typeof team>>().toEqualTypeOf<{ title: string; members: Member[] }>();
    expectTypeOf<OutputOf<typeof team>>().toEqualTypeOf<InputOf<typeof team>>();
    expectTypeOf<PropsOf<typeof team>>().toEqualTypeOf<{ title: string }>();
    expectTypeOf<ResultOf<typeof team>>().toEqualTypeOf<number>();
    const useRow = (row: Row) => {
      const { rows } = team["~mount"]({ title: "Lab" }).form;
      expectTypeOf(rows("members").field(row, "name")).toEqualTypeOf<RowFieldHandle<string>>();
      expectTypeOf(rows("members").rows(row, "tags")).toExtend<KeyedRows<{ id: string; weight: number }>>();
      // @ts-expect-error title has no rows
      rows("title");
    };
    expectTypeOf(useRow).toBeFunction();
  });

  it("gives onSubmit the output of the schemas, nested rows included, and keeps the input's types on the form", () => {
    type Input = { due: string; lines: { id: string; due: string; parts: { due: string }[] }[] };
    type Output = { due: Date; lines: { id: string; due: Date; parts: { due: Date }[] }[] };
    const defineSummed = withValidation(withRows(withFields(configOption<Summary>("summary")(define))));
    const lines = each({ id: field(""), due: schemaField(date, ""), parts: each({ due: schemaField(date, "") }) });
    const plan = defineSummed(({ due }: { due: string }) => ({
      fields: { due: schemaField(date), lines },
      defaultValues: { due },
      summary: (output) => { expectTypeOf(output).toEqualTypeOf<Output>(); },
      onSubmit: async (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Output>();
        expectTypeOf(ctx).toEqualTypeOf<SubmitContext<Input, { due: string }>>();
        return values.due.getTime();
      },
    }));
    expectTypeOf<InputOf<typeof plan>>().toEqualTypeOf<Input>();
    expectTypeOf<OutputOf<typeof plan>>().toEqualTypeOf<Output>();
    expectTypeOf<ResultOf<typeof plan>>().toEqualTypeOf<number>();
    const useRow = (row: Row) => {
      const rows = plan["~mount"]({ due: "" }).form.rows("lines");
      expectTypeOf(rows.field(row, "due")).toEqualTypeOf<RowFieldHandle<string>>();
      expectTypeOf(rows.rows(row, "parts")).toExtend<KeyedRows<{ due: string }>>();
    };
    expectTypeOf(useRow).toBeFunction();
    // @ts-expect-error onSubmit gets a date
    defineChecked({ fields: { due: schemaField(date, "") }, onSubmit: (values: { due: string }) => values });
    // @ts-expect-error the default is the schema's input
    defineChecked({ fields: { due: schemaField(date) }, defaultValues: { due: new Date() } });
  });

  it("composes in a pipe, after the fields and the rows", () => {
    expectTypeOf(pipe(define, withFields, withRows, withValidation)).toEqualTypeOf(withValidation(withRows(withFields(define))));
    expectTypeOf(defineChecked).toExtend<ValidatedDefine<Label & ConfigOption, true>>();
    // @ts-expect-error define takes no fields
    withValidation(define);
    // @ts-expect-error define takes no fields
    pipe(define, withTimedValidation(fieldTiming()));
    // @ts-expect-error the rows come first
    withRows(withValidation(withFields(define)));
    // @ts-expect-error fields is required
    defineChecked({ defaultValues: { name: "" } });
  });

  it("needs no rows, and then the form has none", () => {
    const definePlain = pipe(define, configOption<Label>("label"), withFields, withValidation);
    expectTypeOf(definePlain).toExtend<ValidatedDefine<Label & ConfigOption>>();
    const plan = definePlain({ fields: { due: schemaField(date, ""), members }, label: ({ due }) => due, onSubmit: async ({ due }) => due.getTime() });
    expectTypeOf<OutputOf<typeof plan>["due"]>().toEqualTypeOf<Date>();
    expectTypeOf<ResultOf<typeof plan>>().toEqualTypeOf<number>();
    const timed = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: { due: schemaField(date, "") } });
    const useForms = () => {
      // @ts-expect-error there was no withRows
      void plan["~mount"]().form.rows;
      expectTypeOf(timed["~mount"]().form.field("due")).toEqualTypeOf<TimedHandle<string>>();
      // @ts-expect-error there was no withRows
      void timed["~mount"]().form.rows;
    };
    expectTypeOf(useForms).toBeFunction();
  });

  it("adds the timed members of the form only with `withTimedValidation`", () => {
    const defineTimed = pipe(define, configOption<Label>("label"), withFields, withRows, withTimedValidation(fieldTiming()));
    expectTypeOf(defineTimed).toExtend<TimedDefine<Label & ConfigOption, true>>();
    const plan = defineTimed({ fields: { due: schemaField(date, ""), members }, onSubmit: ({ due }) => due.getTime() });
    expectTypeOf<OutputOf<typeof plan>["due"]>().toEqualTypeOf<Date>();
    expectTypeOf<ResultOf<typeof plan>>().toEqualTypeOf<number>();
    const useForm = (row: Row) => {
      const { form } = plan["~mount"]();
      expectTypeOf(form.field("due")).toEqualTypeOf<TimedHandle<string>>();
      expectTypeOf(form.rows("members").field(row, "name")).toEqualTypeOf<RowFieldHandle<string> & NestedBlur>();
      const result = form.validate(["due"]);
      if (!(result instanceof Promise) && result.status === "valid") expectTypeOf(result.output).toEqualTypeOf<{ due: Date }>();
      // @ts-expect-error it isn't a field
      form.field("other");
      // @ts-expect-error a form without a timing has no validate
      void defineChecked({ fields: { members } })["~mount"]().form.validate;
    };
    expectTypeOf(useForm).toBeFunction();
  });

  it("refuses a check that reads a field which isn't beside it", () => {
    const matches = validateWith(["name"], (value: string, { name }: { name: string }) => (value === name ? undefined : { message: "Different" }));
    const form = defineChecked({ fields: { rows: each({ name: field(""), again: field("", matches) }) } });
    expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<{ rows: { name: string; again: string }[] }>();
    // @ts-expect-error the row has no name
    defineChecked({ fields: { rows: each({ again: field("", matches) }) } });
  });
});
