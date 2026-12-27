import { expectTypeOf, test } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows } from "../../../core/src/define/field-rows.js";
import { fieldTiming, type TimedHandle } from "../../../core/src/define/field-timing.js";
import type { HeadlessForm, SubmitStatus } from "../../../core/src/define/headless.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { type FieldsetError, withOutput } from "../../../core/src/define/with-output.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import { type Connection, connection } from "../../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../../core/src/features/feature.js";
import { each } from "../../../core/src/fields/each.js";
import { field } from "../../../core/src/fields/field.js";
import { schemaField } from "../../../core/src/fields/schema.js";
import type { Row, RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import type { StandardSchemaV1 } from "../../../core/src/standard-schema.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import type { FieldsetResult } from "../../../core/src/validation/fieldset.js";
import type { AsyncChecks } from "../../../core/src/validation/async.js";
import { useCheckedRows, useFieldsForm, useFieldState, useHeadlessForm, useRows, useSubmitStatus } from "./headless.js";

const engine = createSubmissionEngine;
const contact = defineForm(({ name }: { readonly name: string }) => ({
  defaultValues: { name, age: 1 },
  onSubmit: (values) => Promise.resolve(values.age),
}));
// `fetch` takes the signal as it is where the DOM's types are loaded.
const saved = defineForm({
  defaultValues: { name: "" },
  onSubmit: async (values, { signal }) => {
    const response = await fetch("/contact", { method: "POST", body: values.name, signal });
    return response.status;
  },
});
const plain = defineForm({ defaultValues: { name: "" } });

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

function TextField({ handle }: { readonly handle: StateHandle<string> }) {
  return <p>{useFieldState(handle).value}</p>;
}

function Contact() {
  const form = useHeadlessForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(useFieldState(form.field("name")).value).toEqualTypeOf<string>();
  expectTypeOf(useFieldState(form.field("age")).value).toEqualTypeOf<number>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error The form has no such field.
  form.field("missing");
  // @ts-expect-error The field holds a number.
  form.field("age").setValue("2");
  // @ts-expect-error A text field needs a string field.
  return <TextField handle={form.field("age")} />;
}

function Saved() {
  const form = useHeadlessForm({ definition: saved, engine });
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  return null;
}

function Plain() {
  useHeadlessForm({ definition: plain, engine });
  // @ts-expect-error The definition needs its props.
  useHeadlessForm({ definition: contact, engine });
  // @ts-expect-error The definition takes no props.
  useHeadlessForm({ definition: plain, engine }, { name: "Ada" });
  return null;
}

function Team() {
  const form = useFieldsForm({ definition: team, engine, rows: fieldRows() }, { title: "Team" });
  const rows = form.rows("members");
  expectTypeOf(rows).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(useRows(form.field("members"), rows)).toEqualTypeOf<RowList<Member>>();
  expectTypeOf(useFieldState(form.field("members"))).toEqualTypeOf<FieldState<Member[], FieldsetError>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error The title has no rows.
  form.rows("title");
  // @ts-expect-error The email is missing.
  rows.insert(0, { id: 1 });
  const unkeyed = useFieldsForm({ definition: team, engine }, { title: "Team" });
  expectTypeOf(unkeyed.field("title").get().value).toEqualTypeOf<string>();
  // @ts-expect-error The form was mounted without rows.
  void unkeyed.rows;
  // @ts-expect-error The definition needs its props.
  useFieldsForm({ definition: team, engine, rows: fieldRows() });
  return null;
}

function Signup() {
  const form = useFieldsForm({ definition: signup, engine, timing: fieldTiming() }, { name: "Ada" });
  expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(useFieldState(form.field("age"))).toEqualTypeOf<FieldState<string, FieldsetError>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  // @ts-expect-error There is no such field.
  void form.validate(["agee"]);
  // @ts-expect-error The age is edited as a string.
  form.field("age").setValue(1);
  // @ts-expect-error The form was mounted without rows.
  void form.rows;
  const both = useFieldsForm({ definition: signup, engine, rows: fieldRows(), timing: fieldTiming() }, { name: "Ada" });
  expectTypeOf(both.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(both.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(both.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
  const untimed = useFieldsForm({ definition: signup, engine }, { name: "Ada" });
  expectTypeOf(untimed).not.toHaveProperty("validate");
  expectTypeOf(untimed.field("name")).not.toHaveProperty("handleBlur");
  // @ts-expect-error The definition needs its props.
  useFieldsForm({ definition: signup, engine, timing: fieldTiming() });
  return null;
}

function CheckedTeam() {
  const { form, checks } = useCheckedRows({ definition: team, engine }, { title: "Team" });
  expectTypeOf(form.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(checks).toEqualTypeOf<AsyncChecks<Row>>();
  // @ts-expect-error The hook makes the rows itself.
  useCheckedRows({ definition: team, engine, rows: fieldRows() }, { title: "Team" });
  // @ts-expect-error The definition needs its props.
  useCheckedRows({ definition: team, engine });
  return null;
}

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

function Featured() {
  const form = useHeadlessForm({
    definition: contact,
    engine,
    features: (plan, given) => {
      expectTypeOf(given).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
      return pipe(plan, limit(given.get().values.age), connection(), socket("/"));
    },
  }, { name: "Ada" });
  expectTypeOf(form.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(form.connection).toEqualTypeOf<Connection>();
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(useFieldState(form.field("age")).value).toEqualTypeOf<number>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error Nothing installed it.
  void form.history;

  const unfeatured = useHeadlessForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(unfeatured).toEqualTypeOf<HeadlessForm<{ name: string; age: number }, number>>();
  // @ts-expect-error The connection is missing.
  useHeadlessForm({ definition: plain, engine, features: (plan) => pipe(plan, socket("/")) });
  // @ts-expect-error The adapter can't turn this connection on and off.
  useHeadlessForm({ definition: plain, engine, features: (plan) => pipe(plan, unrelated()) });
  return null;
}

function FeaturedFields() {
  const props = { name: "Ada" };
  const both = useFieldsForm({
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
  const timed = useFieldsForm({ definition: signup, engine, timing: fieldTiming(), features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(timed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(timed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(timed).not.toHaveProperty("rows");
  const keyed = useFieldsForm({ definition: signup, engine, rows: fieldRows(), features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(keyed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(keyed.rows("members")).toEqualTypeOf<ArrayRows<Member>>();
  expectTypeOf(keyed).not.toHaveProperty("validate");
  const untimed = useFieldsForm({ definition: signup, engine, features: (plan) => pipe(plan, limit(1)) }, props);
  expectTypeOf(untimed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(untimed).not.toHaveProperty("rows");
  // @ts-expect-error The adapter can't turn this connection on and off.
  useFieldsForm({ definition: signup, engine, features: (plan) => pipe(plan, unrelated()) }, props);
  return null;
}

test("components keep a definition's types and props", () => {
  expectTypeOf(Contact).toBeFunction();
  expectTypeOf(Saved).toBeFunction();
  expectTypeOf(Plain).toBeFunction();
  expectTypeOf(Team).toBeFunction();
  expectTypeOf(Signup).toBeFunction();
  expectTypeOf(CheckedTeam).toBeFunction();
  expectTypeOf(Featured).toBeFunction();
  expectTypeOf(FeaturedFields).toBeFunction();
});
