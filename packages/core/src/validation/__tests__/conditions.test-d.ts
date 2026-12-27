import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, type Field, type FieldInput, type FieldOutput } from "../../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { submitWhen, validateWhen } from "../conditions.js";
import type { DependencyName } from "../dependencies.js";
import { validateFieldset } from "../fieldset.js";

declare const date: StandardSchemaV1<string, Date>;
declare const custom: (value: unknown, values: { source: string }) => boolean;
declare const isText: (value: string, values: { source: string }) => boolean;
declare const asyncTest: (value: string, values: { source: string }) => Promise<boolean>;
declare const twoReads: (value: string, values: { source: string; max: number }) => boolean;
declare const limit: <F extends Field<string>>(target: F) => F & { maxLength: number };
/** Makes a type that a union with `due` keeps apart. */
declare const addHint: <F extends Field<string>>(target: F) => F & { hint: string };
declare const on: boolean;

const source = field("");
const due = field(schemaField(date, ""), limit, submitWhen(["source"], custom), validateWhen(["source"], custom));
const provider = { source, due };
interface Output {
  source: string;
  due?: Date;
}

it("keeps the field's types, metadata and dependencies", () => {
  expectTypeOf<FieldInput<typeof due>>().toEqualTypeOf<string>();
  expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
  expectTypeOf(due.defaultValue).toEqualTypeOf<string>();
  expectTypeOf(due.maxLength).toEqualTypeOf<number>();
  expectTypeOf<DependencyName<typeof due>>().toEqualTypeOf<"source">();
});

it("makes only the output key optional, in groups and rows too", async () => {
  const fieldset = { group: provider, rows: field(each({ ...provider, inner: each(provider) }), submitWhen(["group"], (
    _rows: unknown,
    _values: { group: { source: string } },
  ) => on)) };
  expectTypeOf<FieldsetInput<typeof provider>>().toEqualTypeOf<{ source: string; due: string }>();
  expectTypeOf<FieldsetOutput<typeof provider>>().toEqualTypeOf<Output>();
  expectTypeOf<FieldsetOutput<typeof fieldset>>().toEqualTypeOf<{
    group: Output;
    rows?: { source: string; due?: Date; inner: Output[] }[];
  }>();
  const result = await validateFieldset(provider, { source: "", due: "" });
  if (result.status === "valid") {
    expectTypeOf(result.output).toEqualTypeOf<Output>();
    // @ts-expect-error The date may have been left out.
    void result.output.due.getTime();
  }
});

it("keeps the key required without `submitWhen`, and optional when one member of a union has it", () => {
  const always = { source, due: field(schemaField(date), validateWhen(["source"], custom)) };
  expectTypeOf<FieldsetOutput<typeof always>>().toEqualTypeOf<{ source: string; due: Date }>();
  const either = { source, due: on ? due : field(schemaField(date, ""), addHint) };
  expectTypeOf<FieldsetOutput<typeof either>>().toEqualTypeOf<Output>();
  expectTypeOf<FieldsetOutput<Fieldset>[string]>().toBeUnknown();
});

it("refuses conditions that don't fit", () => {
  const text = field("", submitWhen(["source"], isText));
  expectTypeOf<DependencyName<typeof text>>().toEqualTypeOf<"source">();
  // @ts-expect-error The field is a number.
  field(0, submitWhen(["source"], isText));
  // @ts-expect-error A condition can't be async.
  submitWhen(["source"], asyncTest);
  // @ts-expect-error The condition also reads "max".
  validateWhen(["source"], twoReads);
  // @ts-expect-error There is no "source".
  void validateFieldset({ due }, { due: "" });
  // @ts-expect-error "source" is outside the row.
  void validateFieldset({ source, rows: each({ due }) }, { source: "", rows: [{ due: "" }] });
  // @ts-expect-error "source" is a number.
  void validateFieldset({ source: field(0), due }, { source: 0, due: "" });
});
