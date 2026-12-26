import type { Accessor } from "solid-js";
import { expectTypeOf, it } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { fieldRows } from "../../core/src/define/field-rows.js";
import { fieldTiming, type TimedHandle } from "../../core/src/define/field-timing.js";
import type { HeadlessForm, SubmitStatus } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { type FieldsetError, withOutput } from "../../core/src/define/with-output.js";
import { type Connection, connection } from "../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../core/src/features/feature.js";
import type { ArrayRows } from "../../core/src/fields/array-rows.js";
import { each } from "../../core/src/fields/each.js";
import { field } from "../../core/src/fields/field.js";
import { schemaField } from "../../core/src/fields/schema.js";
import type { FieldState } from "../../core/src/internal/field-handle.js";
import type { StandardSchemaV1 } from "../../core/src/standard-schema.js";
import { createSubmissionEngine, type Settlement } from "../../core/src/submission/engine.js";
import type { FieldsetResult } from "../../core/src/validation/fieldset.js";
import { createFieldsForm, createHeadlessForm, createRowsSource, createSource, type RowsState, type SolidForm } from "./tests/headless-form.js";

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

const limit = feature({ name: "limit", setup: (_context, count: number) => ({ count }) });
const socket = feature({
  name: "socket",
  requires: ["connection"],
  setup: ({ form, onCleanup }: FeatureContext<{ connection: Connection }>, url: string) => {
    onCleanup(form.connection.add(() => () => {}));
    return { url };
  },
});
const unrelated = feature({ name: "connection", setup: () => ({ online: true }) });
const switchable = feature({ name: "connection", setup: () => ({ connect: () => {}, disconnect: () => {}, online: true }) });

it("adds each feature's API to the form", () => {
  const props = { name: "Ada" };
  const form = createHeadlessForm({
    definition: contact,
    engine,
    features: (plan, given) => {
      expectTypeOf(given).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
      return pipe(plan, limit(given.get().values.age), connection(), socket("/"));
    },
  }, props);
  expectTypeOf(form.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(form.connection).toEqualTypeOf<Connection>();
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(form.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  expectTypeOf(createSource(form.field("age"))().value).toEqualTypeOf<number>();
  // @ts-expect-error Nothing installed it.
  void form.history;
  const plain = createHeadlessForm({ definition: contact, engine }, props);
  expectTypeOf(plain).toEqualTypeOf<SolidForm<{ name: string; age: number }, number>>();
  const switched = createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, switchable()) }, props);
  expectTypeOf(switched.connection.online).toEqualTypeOf<boolean>();
});

it("refuses a connection it can't turn on and off, and one that is missing", () => {
  const props = { name: "Ada" };
  const form = createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(form).not.toHaveProperty("connection");
  // @ts-expect-error The connection is missing.
  createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, socket("/")) }, props);
  // @ts-expect-error The adapter can't turn this connection on and off.
  createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, unrelated()) }, props);
  // @ts-expect-error The adapter can't turn this connection on and off.
  createFieldsForm({ definition: signup, engine, features: (plan) => pipe(plan, unrelated()) }, props);
  // @ts-expect-error The form has a status of its own.
  createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, feature({ name: "status", setup: () => 1 })()) }, props);
});

it("adds features to a form with rows and timed handles", () => {
  const props = { name: "Ada" };
  const both = createFieldsForm({
    definition: signup,
    engine,
    rows: fieldRows(),
    timing: fieldTiming(),
    features: (plan, given) => {
      expectTypeOf(given.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
      expectTypeOf(given.field("age")).toEqualTypeOf<TimedHandle<string>>();
      return pipe(plan, connection(), socket("/"));
    },
  }, props);
  expectTypeOf(both.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(both.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(both.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  expectTypeOf(both.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  const timed = createFieldsForm({ definition: signup, engine, timing: fieldTiming(), features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(timed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(timed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(timed).not.toHaveProperty("rows");
  const keyed = createFieldsForm({ definition: signup, engine, rows: fieldRows(), features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(keyed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(keyed.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(keyed).not.toHaveProperty("validate");
  const untimed = createFieldsForm({ definition: signup, engine, features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(untimed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(untimed).not.toHaveProperty("rows");
});
