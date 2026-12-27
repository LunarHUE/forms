import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate, type DefaultField, type Field } from "../../fields/field.js";
import type { Fieldset, FieldsetInput } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { PlatformAbortSignal } from "../../value.js";
import { validateWith } from "../dependencies.js";
import { validateFieldset, type CheckSiblings, type FieldsetResult } from "../fieldset.js";

declare const date: StandardSchemaV1<string, Date>;
declare const tags: DefaultField<string[], string[]>;
declare const signal: PlatformAbortSignal;

const fields = {
  name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))),
  event: { due: schemaField(date, ""), tags },
};
const values = { name: "", event: { due: "", tags: ["a"] } };
interface Output {
  name: string;
  event: { due: Date; tags: string[] };
}

it("types the transformed output, which may be a promise", async () => {
  const result = validateFieldset(fields, values, { signal });
  expectTypeOf(result).toEqualTypeOf<FieldsetResult<Output> | Promise<FieldsetResult<Output>>>();
  // @ts-expect-error The result may be a promise.
  void result.status;
  expectTypeOf(await result).toEqualTypeOf<FieldsetResult<Output>>();
});

it("has an output only when valid, and failures only when failed", async () => {
  const result = await validateFieldset(fields, values);
  // @ts-expect-error The status hasn't been checked.
  void result.output;
  if (result.status === "valid") {
    expectTypeOf(result.output).toEqualTypeOf<Output>();
    // @ts-expect-error A valid result has no issues.
    void result.issues;
  } else if (result.status === "failed") {
    expectTypeOf(result.failures[0]?.cause).toEqualTypeOf<unknown>();
  } else if (result.status === "invalid") {
    // @ts-expect-error A refused value isn't a failure to run.
    void result.failures;
    for (const issue of result.issues) {
      expectTypeOf(issue.path).toEqualTypeOf<readonly PropertyKey[]>();
      if (issue.source === "schema") expectTypeOf(issue.issue).toEqualTypeOf<StandardSchemaV1.Issue>();
      // @ts-expect-error Only a schema's entry has an issue.
      else void issue.issue;
    }
  }
});

it("takes the edited values of every declared field", () => {
  expectTypeOf(validateFieldset<typeof fields>).parameter(1).toEqualTypeOf<{ name: string; event: { due: string; tags: string[] } }>();
  // @ts-expect-error The schema takes a string, not its output.
  void validateFieldset(fields, { name: "", event: { due: new Date(), tags: [] } });
  // @ts-expect-error The nested tags are missing.
  void validateFieldset(fields, { name: "", event: { due: "" } });
  // @ts-expect-error The name is a string.
  void validateFieldset(fields, { ...values, name: 1 });
  // @ts-expect-error A plain value isn't a field.
  void validateFieldset({ name: "" }, { name: "" });
  // @ts-expect-error That isn't a signal.
  void validateFieldset(fields, values, { signal: true });
});

declare const afterStart: (end: number, values: { start: number }) => { message: string } | undefined;
declare const fewerThan: (rows: readonly unknown[], values: { max: number }) => { message: string } | undefined;
declare const hasTags: (value: string, values: { tags: string[] }) => { message: string } | undefined;
declare const on: boolean;
/** Makes a type that a union with `end` keeps apart. */
declare const addMax: <F extends Field<number>>(target: F) => F & { max: number };
declare const loose: Fieldset;
declare const looseRow: { rows: ReturnType<typeof each> };
declare const looseValues: Record<string, never>;

const end = field(0, validateWith(["start"], afterStart));
const range = { start: field(0), end };
const span = { start: 0, end: 1 };
const addRow = <F extends Field<string>>(target: F) => ({ ...target, row: { end } });
const run = <T extends Fieldset>(fieldset: T & CheckSiblings<T>, input: FieldsetInput<T>) => validateFieldset<T>(fieldset, input);

it("types the output of rows, nested too", async () => {
  const lines = each({ due: schemaField(date, ""), parts: each({ due: schemaField(date, "") }) });
  const result = await validateFieldset({ lines }, { lines: [{ due: "", parts: [{ due: "" }] }] });
  if (result.status === "valid") {
    expectTypeOf(result.output).toEqualTypeOf<{ lines: { due: Date; parts: { due: Date }[] }[] }>();
  }
  // @ts-expect-error A row is edited as a string.
  void validateFieldset({ lines }, { lines: [{ due: new Date(), parts: [] }] });
});

it("takes checks that find what they read beside their field", () => {
  const fieldset = { ...range, group: range, rows: each({ ...range, inner: each(range) }) };
  expectTypeOf(validateFieldset<typeof fieldset>).toBeCallableWith(fieldset, { ...span, group: span, rows: [{ ...span, inner: [span] }] });
  void validateFieldset({ max: field(1), rows: field(each(range), validateWith(["max"], fewerThan)) }, { max: 1, rows: [span] });
  void validateFieldset({ tags, note: field("", validateWith(["tags"], hasTags)) }, { tags: [], note: "" });
});

it("refuses a name that is missing or has another type", () => {
  expectTypeOf<{ end: typeof end }>().not.toExtend<CheckSiblings<{ end: typeof end }>>();
  // @ts-expect-error There is no "start".
  void validateFieldset({ end }, { end: 1 });
  // @ts-expect-error "start" is a string.
  void validateFieldset({ start: field(""), end }, { start: "", end: 1 });
  // @ts-expect-error "start" is outside the group.
  void validateFieldset({ start: field(0), group: { end } }, { start: 0, group: { end: 1 } });
  // @ts-expect-error "start" is outside the row.
  void validateFieldset({ start: field(0), rows: each({ end }) }, { start: 0, rows: [{ end: 1 }] });
  // @ts-expect-error A nested row lacks "start".
  void validateFieldset({ rows: each({ ...range, inner: each({ end }) }) }, { rows: [{ ...span, inner: [{ end: 1 }] }] });
  // @ts-expect-error The array's check reads "max".
  void validateFieldset({ rows: field(each(range), validateWith(["max"], fewerThan)) }, { rows: [span] });
  // @ts-expect-error One of the two fields reads "start".
  void validateFieldset({ end: on ? end : field(0, addMax) }, { end: 1 });
});

it("takes fieldsets without known names, and generic ones that carry the check", () => {
  expectTypeOf(validateFieldset).toBeCallableWith(loose, looseValues);
  void validateFieldset(looseRow, { rows: [] });
  void run(range, span);
  // @ts-expect-error There is no "start".
  void run({ end }, { end: 1 });
});

it("doesn't take metadata named `row` for rows", () => {
  const fieldset = { note: field("", addRow) };
  expectTypeOf(validateFieldset<typeof fieldset>).toBeCallableWith(fieldset, { note: "" });
});
