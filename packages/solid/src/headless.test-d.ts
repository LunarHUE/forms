import type { Accessor } from "solid-js";
import { expectTypeOf, it } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { fieldRows } from "../../core/src/define/field-rows.js";
import { fieldTiming, type TimedHandle } from "../../core/src/define/field-timing.js";
import type { SubmitStatus } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { type FieldsetError, withOutput } from "../../core/src/define/with-output.js";
import type { ArrayRows } from "../../core/src/fields/array-rows.js";
import { each } from "../../core/src/fields/each.js";
import { field } from "../../core/src/fields/field.js";
import { schemaField } from "../../core/src/fields/schema.js";
import type { FieldState } from "../../core/src/internal/field-handle.js";
import type { StandardSchemaV1 } from "../../core/src/standard-schema.js";
import { createSubmissionEngine, type Settlement } from "../../core/src/submission/engine.js";
import type { FieldsetResult } from "../../core/src/validation/fieldset.js";
import { createFieldsForm, createHeadlessForm, createRowsSource, createSource, type RowsState } from "./tests/headless-form.js";

const engine = createSubmissionEngine;

const contact = defineForm(({ name }: { name: string }) => ({
  defaultValues: { name, age: 36 },
  onSubmit: async (values) => values.name.length,
}));

const define = pipe(defineForm, withFields, withOutput);
const fields = { title: field(""), members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) };
const team = define(({ title }: { readonly title: string }) => ({
  fields,
  defaultValues: { title },
  onSubmit: (values) => Promise.resolve(values.members.length),
}));
declare const toNumber: StandardSchemaV1<string, number>;
const signup = define(({ name }: { readonly name: string }) => ({
  fields: { name: field(""), age: schemaField(toNumber, ""), members: fields.members },
  defaultValues: { name },
  onSubmit: (values) => Promise.resolve(values.age),
}));
type Validated<Output> = FieldsetResult<Output> | Promise<FieldsetResult<Output>>;
interface Member {
  id: number;
  email: string;
}

it("infers the fields, status and result from the definition", () => {
  const form = createHeadlessForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(createSource(form.field("name"))).toEqualTypeOf<Accessor<FieldState<string>>>();
  expectTypeOf(createSource(form.field("age"))().value).toEqualTypeOf<number>();
  expectTypeOf(form.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
  form.reset({ values: { name: "", age: 1 } });
  // @ts-expect-error No such field.
  form.field("nmae");
  // @ts-expect-error The age is a number.
  form.field("age").setValue("37");
  // @ts-expect-error The age is missing.
  form.reset({ values: { name: "" } });
});

it("takes the definition's props", () => {
  expectTypeOf(createHeadlessForm({ definition: contact, engine }, { name: "Ada" }).get().values.name).toEqualTypeOf<string>();
  // @ts-expect-error The props are required.
  createHeadlessForm({ definition: contact, engine });
  // @ts-expect-error The name is a string.
  createHeadlessForm({ definition: contact, engine }, { name: 1 });
});

it("infers the rows, errors and result of a fields form", () => {
  const form = createFieldsForm({ definition: team, engine, rows: fieldRows() }, { title: "Team" });
  const rows = form.rows("members");
  expectTypeOf(rows).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(createRowsSource(form.field("members"), rows)).toEqualTypeOf<Accessor<RowsState<Member, FieldsetError>>>();
  expectTypeOf(createSource(form.field("title"))).toEqualTypeOf<Accessor<FieldState<string, FieldsetError>>>();
  expectTypeOf(form.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  // @ts-expect-error The title has no rows.
  form.rows("title");
  // @ts-expect-error The email is missing.
  rows.insert(0, { id: 1 });
  const unkeyed = createFieldsForm({ definition: team, engine }, { title: "Team" });
  expectTypeOf(unkeyed.field("title").get().value).toEqualTypeOf<string>();
  // @ts-expect-error The form was mounted without rows.
  void unkeyed.rows;
  // @ts-expect-error The definition needs its props.
  createFieldsForm({ definition: team, engine, rows: fieldRows() });
});

it("infers the handles, scoped output and result of a timed form", () => {
  const form = createFieldsForm({ definition: signup, engine, timing: fieldTiming() }, { name: "Ada" });
  expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(createSource(form.field("age"))).toEqualTypeOf<Accessor<FieldState<string, FieldsetError>>>();
  expectTypeOf(createSource(form.field("age").pending)).toEqualTypeOf<Accessor<boolean>>();
  expectTypeOf(form.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  // @ts-expect-error There is no such field.
  void form.validate(["agee"]);
  // @ts-expect-error The age is edited as a string.
  form.field("age").setValue(1);
  // @ts-expect-error The form was mounted without rows.
  void form.rows;
  const both = createFieldsForm({ definition: signup, engine, rows: fieldRows(), timing: fieldTiming() }, { name: "Ada" });
  expectTypeOf(both.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(both.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(both.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
  const untimed = createFieldsForm({ definition: signup, engine }, { name: "Ada" });
  expectTypeOf(untimed).not.toHaveProperty("validate");
  expectTypeOf(untimed.field("name")).not.toHaveProperty("handleBlur");
  // @ts-expect-error The definition needs its props.
  createFieldsForm({ definition: signup, engine, timing: fieldTiming() });
});
