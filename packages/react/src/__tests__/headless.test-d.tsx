import { expectTypeOf, test } from "vitest";
import {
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
  useFieldState,
  useForm,
  useRows,
  useSubmitStatus,
  useTextRef,
  useWebSubmit,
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
  const form = useForm(contact, { name: "Ada" });
  expectTypeOf(useFieldState(form.field("name")).value).toEqualTypeOf<string>();
  expectTypeOf(useFieldState(form.field("age")).value).toEqualTypeOf<number>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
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
  useTextRef(form.field("age"));
  // @ts-expect-error A submit of this form takes nothing.
  void form.submit({});
  return null;
}

function Saved() {
  expectTypeOf(useSubmitStatus(useForm(saved))).toEqualTypeOf<SubmitStatus<number>>();
  return null;
}

function Plain() {
  useForm(plain);
  // @ts-expect-error The definition needs its props.
  useForm(contact);
  // @ts-expect-error The name is a string.
  useForm(contact, { name: 1 });
  // @ts-expect-error The definition takes no props.
  useForm(plain, { name: "Ada" });
  return null;
}

function Team() {
  const form = useForm(team, { title: "Team" });
  const rows = form.rows("members");
  expectTypeOf(rows).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(useRows(rows)).toEqualTypeOf<readonly Row[]>();
  expectTypeOf(useFieldState(form.field("members"))).toEqualTypeOf<FieldState<Member[]>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error The title has no rows.
  form.rows("title");
  // @ts-expect-error The email is missing.
  rows.insert(0, { id: 1 });
  const without = useForm(unkeyed, { title: "Team" });
  expectTypeOf(without.field("title").get().value).toEqualTypeOf<string>();
  // @ts-expect-error The define function has no `withRows`.
  void without.rows;
  // @ts-expect-error The definition needs its props.
  useForm(team);
  return null;
}

function Signup() {
  const form = useForm(signup, { name: "Ada" });
  expectTypeOf(form.field("age")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(useFieldState(form.field("age"))).toEqualTypeOf<FieldState<string, FieldsetError>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  // @ts-expect-error There is no such field.
  void form.validate(["agee"]);
  // @ts-expect-error The age is edited as a string.
  form.field("age").setValue(1);
  // @ts-expect-error The define function has no `withRows`.
  void form.rows;
  const rowed = useForm(both, { name: "Ada" });
  expectTypeOf(rowed.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(rowed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(rowed.validate(["name"])).toEqualTypeOf<Validated<{ name: string }>>();
  const untimed = useForm(unkeyed, { title: "Team" });
  expectTypeOf(untimed).not.toHaveProperty("validate");
  expectTypeOf(untimed.field("title")).not.toHaveProperty("handleBlur");
  // @ts-expect-error The definition needs its props.
  useForm(signup);
  return null;
}

function Featured() {
  const limited = withFeature(contact, "limit", (form) => ({ count: form.get().values.age }));
  const form = useForm(withFeature(limited, "socket", (given, onConnect) => {
    expectTypeOf(given.limit).toEqualTypeOf<{ count: number }>();
    onConnect(() => () => {});
    return { url: "/" };
  }), { name: "Ada" });
  expectTypeOf(form.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(useFieldState(form.field("age")).value).toEqualTypeOf<number>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error Nothing installed it.
  void form.history;
  // @ts-expect-error The definition still needs its props.
  useForm(limited);
  // @ts-expect-error The form has a status of its own.
  withFeature(contact, "status", () => 1);
  return null;
}

function FeaturedFields() {
  const form = useForm(withFeature(both, "socket", (given, onConnect) => {
    expectTypeOf(given.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
    expectTypeOf(given.field("age")).toEqualTypeOf<TimedHandle<string>>();
    onConnect(() => () => {});
    return { url: "/" };
  }), { name: "Ada" });
  expectTypeOf(form.socket).toEqualTypeOf<{ url: string }>();
  expectTypeOf(form.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(form.validate(["age"])).toEqualTypeOf<Validated<{ age: number }>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  const timed = useForm(withFeature(signup, "limit", () => ({ count: 1 })), { name: "Ada" });
  expectTypeOf(timed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(timed.field("name")).toEqualTypeOf<TimedHandle<string>>();
  expectTypeOf(timed).not.toHaveProperty("rows");
  const keyed = useForm(withFeature(team, "limit", () => ({ count: 1 })), { title: "Team" });
  expectTypeOf(keyed.limit).toEqualTypeOf<{ count: number }>();
  expectTypeOf(keyed.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(keyed).not.toHaveProperty("validate");
  return null;
}

function Intents() {
  const form = useForm(post, { action: "draft" });
  expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<SaveArguments, number>>>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number, SaveArguments>>();
  expectTypeOf(form.rows("members")).toEqualTypeOf<KeyedRows<Member>>();
  expectTypeOf(form.field("title")).toEqualTypeOf<TimedHandle<string>>();
  const web = useWebSubmit(form);
  expectTypeOf(web.submitProps).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
  web.submitProps({ action: "publish" });
  // @ts-expect-error The action is one of two literals.
  web.submitProps({ action: "delete" });

  const whole = useForm(strict);
  expectTypeOf(useSubmitStatus(whole)).toEqualTypeOf<SubmitStatus<SaveArguments["action"], SaveArguments>>();
  useWebSubmit(whole, { fallback: { action: "draft", notify: false } }).submitProps({ action: "publish", notify: true });
  // @ts-expect-error Enter may come without a button, and there are no defaults.
  useWebSubmit(whole);
  // @ts-expect-error `notify` is missing.
  void whole.submit({ action: "draft" });

  const refused = useForm(rejecting);
  expectTypeOf(useSubmitStatus(refused)).toEqualTypeOf<SubmitStatus<number>>();
  expectTypeOf(useWebSubmit(refused).submitProps).parameters.toEqualTypeOf<[]>();
  return null;
}

test("components keep a definition's types and props", () => {
  for (const component of [Contact, Saved, Plain, Team, Signup, Featured, FeaturedFields, Intents]) expectTypeOf(component).toBeFunction();
});
