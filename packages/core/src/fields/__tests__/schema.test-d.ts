import { describe, expectTypeOf, it } from "vitest";
import { defineForm, type InputOf } from "../../define/definition.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withValidation } from "../../define/with-validation.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { type CheckedField, field, validate, type DefaultField, type Field, type FieldInput, type FieldOutput } from "../field.js";
import { fieldset, type FieldsetInput, type FieldsetOutput } from "../fieldset.js";
import { parseField, schemaField, type DefaultSchemaField, type SchemaField } from "../schema.js";

type Role = "admin" | "user";

interface TextSchema extends StandardSchemaV1<string, Date> {
  readonly format: "date";
}
declare const date: TextSchema;
declare const roles: StandardSchemaV1<Role>;
declare const optional: StandardSchemaV1<string | undefined, string>;
declare const text: string;

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const withFallback = <S extends StandardSchemaV1>(schema: S, read: (schema: S) => StandardSchemaV1.InferInput<S>) =>
  schemaField(schema, read(schema));

describe("schemaField", () => {
  it("reads the input and output from the schema", () => {
    const due = schemaField(date, "");
    expectTypeOf(due).toEqualTypeOf<DefaultSchemaField<TextSchema>>();
    expectTypeOf(due).toExtend<DefaultField<string, Date>>();
    expectTypeOf<FieldInput<typeof due>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
    expectTypeOf(due.schema.format).toEqualTypeOf<"date">();
    expectTypeOf(schemaField(roles, "admin").defaultValue).toEqualTypeOf<Role>();
  });

  it("has a default only when given one", () => {
    const due = schemaField(date);
    expectTypeOf(due).toEqualTypeOf<SchemaField<TextSchema>>();
    // @ts-expect-error Nothing supplied a default.
    void due.defaultValue;
    expectTypeOf(schemaField(optional, undefined).defaultValue).toEqualTypeOf<string | undefined>();
  });

  it("checks the default against the input", () => {
    expectTypeOf(schemaField(date, text).defaultValue).toEqualTypeOf<string>();
    // @ts-expect-error The default is the input, not the output.
    schemaField(date, new Date());
    // @ts-expect-error Undefined is a value, and the input is a string.
    schemaField(date, undefined);
    // @ts-expect-error The role is a union.
    schemaField(roles, "guest");
    // @ts-expect-error A role isn't any string.
    schemaField(roles, text);
    // @ts-expect-error A plain value isn't a schema.
    schemaField("");
  });

  it("lets a library's helper supply the default", () => {
    expectTypeOf(withFallback(date, () => "")).toEqualTypeOf<DefaultSchemaField<TextSchema>>();
    // @ts-expect-error The helper has to return the input.
    withFallback(date, () => 1);
  });
});

it("keeps everything through field steps", () => {
  const due = field(schemaField(date, ""), limit(10), validate(required));
  expectTypeOf(due.maxLength).toEqualTypeOf<number>();
  expectTypeOf(due.schema).toEqualTypeOf<TextSchema>();
  expectTypeOf(due.defaultValue).toEqualTypeOf<string>();
  expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
  expectTypeOf(field(schemaField(date), validate(required))).toEqualTypeOf<SchemaField<TextSchema> & CheckedField>();
  // @ts-expect-error A check gets the string being edited, not the output.
  field(schemaField(date), validate((value: Date) => (value.getTime() ? undefined : { message: "Required" })));
});

it("types the parsed output and may return a promise", () => {
  const due = field(schemaField(date, ""), limit(10));
  const result = parseField(due, "");
  expectTypeOf(result).toEqualTypeOf<StandardSchemaV1.Result<Date> | Promise<StandardSchemaV1.Result<Date>>>();
  // @ts-expect-error The result may be a promise.
  void result.issues;
  if (!(result instanceof Promise) && !result.issues) expectTypeOf(result.value).toEqualTypeOf<Date>();
  // @ts-expect-error The schema takes a string.
  void parseField(due, new Date());
  // @ts-expect-error The field has no schema.
  void parseField(field(""), "");
});

it("composes with withFields and withValidation", () => {
  const define = pipe(defineForm, withFields, withValidation);
  const fields = { name: field(""), event: fieldset({ due: field(schemaField(date), limit(10)), role: schemaField(roles, "user") }) };
  interface Input {
    name: string;
    event: { due: string; role: Role };
  }
  const form = define((props: { due: string }) => ({
    fields,
    defaultValues: { event: { due: props.due } },
    onSubmit: (values) => expectTypeOf(values).toEqualTypeOf<{ name: string; event: { due: Date; role: Role } }>(),
  }));
  expectTypeOf<InputOf<typeof form>>().toEqualTypeOf<Input>();
  expectTypeOf<FieldsetInput<typeof fields>>().toEqualTypeOf<Input>();
  expectTypeOf<FieldsetOutput<typeof fields>>().toEqualTypeOf<{ name: string; event: { due: Date; role: Role } }>();
  expectTypeOf(form.resolve({ due: "" }).fields.event.due.schema).toEqualTypeOf<TextSchema>();
  // @ts-expect-error The due date has no default.
  define({ fields });
  // @ts-expect-error An override is the input, not the output.
  define({ fields, defaultValues: { event: { due: new Date() } } });
});
