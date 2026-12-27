import { expectTypeOf, test } from "vitest";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  createWebSubmit,
  define,
  each,
  field,
  type FieldsetError,
  type FieldsetResult,
  type FieldState,
  fieldTiming,
  type KeyedRows,
  pipe,
  type Row,
  schemaField,
  type Settlement,
  type StandardSchemaV1,
  type SubmitStatus,
  type TimedHandle,
  withFeature,
  withFields,
  withReject,
  withRows,
  withSubmission,
  withTimedValidation,
  withValidation,
} from "../index.js";

const contact = define(({ name }: { readonly name: string }) => ({
  defaultValues: { name, age: 1 },
  onSubmit: (values) => Promise.resolve(values.age),
}));
// `fetch` takes the signal as it is where the DOM's types are loaded.
const saved = define({
  defaultValues: { name: "" },
  onSubmit: async (values, { signal }) => {
    const response = await fetch("/contact", { method: "POST", body: values.name, signal });
    return response.status;
  },
});
const plain = define({ defaultValues: { name: "" } });

const fields = { title: field(""), members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) };
const teamConfig = ({ title }: { readonly title: string }) => ({
  fields,
  defaultValues: { title },
  onSubmit: (values: { members: Member[] }) => Promise.resolve(values.members.length),
});
const team = pipe(define, withFields, withRows)(teamConfig);
const unkeyed = pipe(define, withFields, withValidation)(teamConfig);
declare const toNumber: StandardSchemaV1<string, number>;
const signupConfig = ({ name }: { readonly name: string }) => ({
  fields: { name: field(""), age: schemaField(toNumber, ""), members: fields.members },
  defaultValues: { name },
  onSubmit: (values: { age: number }) => Promise.resolve(values.age),
});
const signup = pipe(define, withFields, withTimedValidation(fieldTiming()))(signupConfig);
const both = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))(signupConfig);
type Validated<Output> = FieldsetResult<Output> | Promise<FieldsetResult<Output>>;
interface Member {
  id: number;
  email: string;
}

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
const post = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), withSubmission<SaveArguments>())(
  ({ action }: { readonly action: SaveArguments["action"] }) => ({
    fields: { title: field(""), age: schemaField(toNumber, ""), members: fields.members },
    submitDefaults: { action, notify: false },
    onSubmit: async (values, { intent, reject }) => {
      expectTypeOf(values.age).toEqualTypeOf<number>();
      expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
      reject({ title: { message: "Taken" } });
      return values.age;
    },
  }),
);
const strict = pipe(define, withSubmission<SaveArguments>())({ defaultValues: { title: "" }, onSubmit: (_values, { intent }) => intent.action });
const rejecting = pipe(define, withReject)({
  defaultValues: { title: "" },
  onSubmit: (_values, { reject }) => {
    // @ts-expect-error There is no such field.
    reject({ titel: { message: "Taken" } });
    return 1;
  },
});

function Contact() {
  const form = createForm(contact, { name: "Ada" });
  expectTypeOf(createFieldState(form.field("name"))().value).toEqualTypeOf<string>();
  expectTypeOf(createFieldState(form.field("age"))().value).toEqualTypeOf<number>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
  form.reset({ values: { name: "", age: 1 } });
  // @ts-expect-error The age is missing.
  form.reset({ values: { name: "" } });
  // @ts-expect-error The form has no such field.
  form.field("missing");
  // @ts-expect-error The field holds a number.
  form.field("age").setValue("2");
  // @ts-expect-error A text field needs a string field.
  createTextRef(form.field("age"));
  // @ts-expect-error A submit of this form takes nothing.
  void form.submit({});
  return null;
}

function Saved() {
  expectTypeOf(createForm(saved).status()).toEqualTypeOf<SubmitStatus<number>>();
  return null;
}

function Plain() {
  createForm(plain);
  // @ts-expect-error The definition needs its props.
  createForm(contact);
  // @ts-expect-error The name is a string.
  createForm(contact, { name: 1 });
  // @ts-expect-error The definition takes no props.
  createForm(plain, { name: "Ada" });
  return null;
}

function Team() {
  const form = createForm(team, { title: "Team" });
  const rows = form.rows("members");
  expectTypeOf(rows).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(createRows(rows)()).toEqualTypeOf<readonly Row[]>();
  expectTypeOf(createFieldState(form.field("members"))()).toEqualTypeOf<FieldState<Member[]>>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error The title has no rows.
  form.rows("title");
  // @ts-expect-error The email is missing.
  rows.insert(0, { id: 1 });
  const without = createForm(unkeyed, { title: "Team" });
  expectTypeOf(without.field("title").get().value).toEqualTypeOf<string>();
  // @ts-expect-error The define function has no `withRows`.
  void without.rows;
  // @ts-expect-error The definition needs its props.
  createForm(team);
  return null;
}

function Signup() {
  const form = createForm(signup, { name: "Ada" });
  expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(createFieldState(form.field("age"))()).toEqualTypeOf<FieldState<string, FieldsetError>>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  // @ts-expect-error There is no such field.
  void form.validate(["agee"]);
  // @ts-expect-error The age is edited as a string.
  form.field("age").setValue(1);
  // @ts-expect-error The define function has no `withRows`.
  void form.rows;
  const rowed = createForm(both, { name: "Ada" });
  expectTypeOf(rowed.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(rowed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(rowed.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
  const untimed = createForm(unkeyed, { title: "Team" });
  expectTypeOf(untimed).not.toHaveProperty("validate");
  expectTypeOf(untimed.field("title")).not.toHaveProperty("handleBlur");
  // @ts-expect-error The definition needs its props.
  createForm(signup);
  return null;
}

function Featured() {
  const limited = withFeature(contact, "limit", (form) => ({ count: form.get().values.age }));
  const form = createForm(withFeature(limited, "socket", (given, onConnect) => {
    expectTypeOf(given.limit).toEqualTypeOf<{ count: number }>();
    onConnect(() => () => {});
    return { url: "/" };
  }), { name: "Ada" });
  expectTypeOf(form.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(createFieldState(form.field("age"))().value).toEqualTypeOf<number>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error Nothing installed it.
  void form.history;
  // @ts-expect-error The definition still needs its props.
  createForm(limited);
  // @ts-expect-error The form has a status of its own.
  withFeature(contact, "status", () => 1);
  return null;
}

function FeaturedFields() {
  const form = createForm(withFeature(both, "socket", (given, onConnect) => {
    expectTypeOf(given.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
    expectTypeOf(given.field("age")).toEqualTypeOf<TimedHandle<string>>();
    onConnect(() => () => {});
    return { url: "/" };
  }), { name: "Ada" });
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(form.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number>>();
  const timed = createForm(withFeature(signup, "limit", () => ({ count: 1 })), { name: "Ada" });
  expectTypeOf(timed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(timed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(timed).not.toHaveProperty("rows");
  const keyed = createForm(withFeature(team, "limit", () => ({ count: 1 })), { title: "Team" });
  expectTypeOf(keyed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(keyed.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(keyed).not.toHaveProperty("validate");
  return null;
}

function Intents() {
  const form = createForm(post, { action: "draft" });
  expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  expectTypeOf(form.status()).toEqualTypeOf<SubmitStatus<number, SaveArguments>>();
  expectTypeOf(form.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(form.field("title")).toEqualTypeOf<TimedHandle<string>>();
  const web = createWebSubmit(form);
  expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
  web.submitProps({ action: "publish" });
  // @ts-expect-error The action is one of two literals.
  web.submitProps({ action: "delete" });

  const whole = createForm(strict);
  expectTypeOf(whole.status()).toEqualTypeOf<SubmitStatus<SaveArguments["action"], SaveArguments>>();
  createWebSubmit(whole, { fallback: { action: "draft", notify: false } }).submitProps({ action: "publish", notify: true });
  // @ts-expect-error Enter may come without a button, and there are no defaults.
  createWebSubmit(whole);
  // @ts-expect-error `notify` is missing.
  void whole.submit({ action: "draft" });

  const refused = createForm(rejecting);
  expectTypeOf(refused.status()).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(createWebSubmit(refused).submitProps).parameters.toEqualTypeOf<[]>();
  return null;
}

test("components keep a definition's types and props", () => {
  for (const component of [Contact, Saved, Plain, Team, Signup, Featured, FeaturedFields, Intents]) expectTypeOf(component).toBeFunction();
});

test("reads either a required or an optional string field", () => {
  const form = createForm(define({ defaultValues: { title: "", note: undefined as string | undefined } }));
  const handle = Math.random() ? form.field("title") : form.field("note");
  expectTypeOf(createFieldState(handle)().value).toEqualTypeOf<string | undefined>();
});
