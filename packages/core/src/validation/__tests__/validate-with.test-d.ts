import { describe, expectTypeOf, it } from "vitest";
import { field, validate, type DefaultField, type Field, type FieldInput, type FieldOutput } from "../../fields/field.js";
import type { FormState } from "../../internal/form-state.js";
import { checkField, checkFields, type CheckFailure, type FieldReads } from "../check.js";
import { createEditSelector, dependsOn, validateWith, type DependencyName, type EditSelector } from "../dependencies.js";
import { validateFields } from "../run.js";

type Result = { message: string } | undefined;
declare const afterStart: (end: number, values: { start: number }) => Result;
declare const isNumber: (value: number) => Result;
declare const beforeEnd: (start: number, values: { end: number }) => Result;
declare const textStart: (end: number, values: { start: string }) => Result;
declare const inRange: (value: number, values: { start: number; end: number }) => Result;
declare const hasTags: (value: string, values: { tags: string[] }) => Result;
declare const withNote: (value: string, values: { note?: string }) => Result;
declare const noteOrUndefined: (value: string, values: { note: string | undefined }) => Result;
declare const loose: (value: string, values: Record<string, string>) => Result;
declare const anyValues: (value: string, values: any) => Result;
declare const eitherValues: (value: string, values: { a: string } | { a: string; b: string }) => Result;
declare const asyncCheck: (value: number, values: { start: number }) => Promise<Result>;
declare const limit: (max: number) => <F extends Field<unknown>>(target: F) => F & { maxLength: number };
/** Edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;
declare const on: boolean;

interface Values {
  start: number;
  end: number;
  tags: string[];
  text: string;
  note?: string;
}
declare const form: FormState<Values>;
declare const datedForm: FormState<{ start: Date; end: number }>;
declare const endForm: FormState<{ end: number }>;

const start = field(0);
const end = field(0, validateWith(["start"], afterStart));

describe("validateWith", () => {
  it("keeps the field's types and metadata", () => {
    const due = field(date, limit(4), validateWith(["start"], (value: string, { start: from }: { start: number }) => {
      expectTypeOf(value).toEqualTypeOf<string>();
      expectTypeOf(from).toEqualTypeOf<number>();
      return undefined;
    }));
    expectTypeOf<FieldInput<typeof due>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof due>>().toEqualTypeOf<Date>();
    expectTypeOf(due.defaultValue).toEqualTypeOf<string>();
    expectTypeOf(due.maxLength).toEqualTypeOf<number>();
    expectTypeOf<DependencyName<typeof due>>().toEqualTypeOf<"start">();
    expectTypeOf<FieldReads<typeof due>>().toEqualTypeOf<{ start: number }>();
    const extension = field(validateWith(["start"], afterStart));
    expectTypeOf<FieldInput<typeof extension>>().toEqualTypeOf<number>();
    // @ts-expect-error The schema owns the default.
    void extension.defaultValue;
  });

  it("adds up the names and reads of every step", () => {
    const both = field(end, validateWith(["start", "end"], inRange), dependsOn("text"), validate(isNumber));
    expectTypeOf<DependencyName<typeof both>>().toEqualTypeOf<"start" | "end" | "text">();
    expectTypeOf<FieldReads<typeof both>>().toExtend<{ start: number; end: number }>();
    expectTypeOf<FieldReads<typeof start>>().toEqualTypeOf<unknown>();
    expectTypeOf<FieldReads<Field<unknown>>>().toEqualTypeOf<unknown>();
  });

  it("refuses names that don't match what the check reads", () => {
    expectTypeOf(validateWith(["start", "end"], inRange)).toBeFunction();
    // @ts-expect-error The check reads "end" too.
    validateWith(["start"], inRange);
    // @ts-expect-error The check doesn't read "begin".
    validateWith(["start", "begin"], afterStart);
    // @ts-expect-error It needs a name.
    validateWith([], afterStart);
    // @ts-expect-error Any name could be read.
    validateWith(["start"], loose);
    // @ts-expect-error The values aren't typed.
    validateWith(["start"], anyValues);
    // @ts-expect-error One of the two reads "b".
    validateWith(["a"], eitherValues);
    // @ts-expect-error A check can't be async.
    validateWith(["start"], asyncCheck);
    // @ts-expect-error The check takes a number.
    field("", validateWith(["start"], afterStart));
  });
});

describe("createEditSelector", () => {
  it("takes fields that hold what the checks read", () => {
    expectTypeOf(createEditSelector({ start, end })).toEqualTypeOf<EditSelector<"start" | "end", "start" | "end">>();
    createEditSelector({ start: field(0, validateWith(["end"], beforeEnd)), end });
    createEditSelector({ end }, form.get().values);
    // The snapshot is readonly, but the check may take a plain array.
    createEditSelector({ text: field("", validateWith(["tags"], hasTags)) }, form.get().values);
    createEditSelector({ text: field("", validateWith(["note"], withNote)) }, form.get().values);
  });

  it("refuses a missing name or another type", () => {
    expectTypeOf<FieldReads<typeof end>>().toEqualTypeOf<{ start: number }>();
    // @ts-expect-error There is no field "start".
    createEditSelector({ end });
    // @ts-expect-error "start" holds a string.
    createEditSelector({ start: field(""), end });
    // @ts-expect-error "start" is edited as a string, not a number.
    createEditSelector({ start: date, end });
    // @ts-expect-error The form holds a date there.
    createEditSelector({ end }, datedForm.get().values);
    // @ts-expect-error The form may have no note.
    createEditSelector({ text: field("", validateWith(["note"], noteOrUndefined)) }, form.get().values);
    // @ts-expect-error One of the two fields reads "start" as a number.
    createEditSelector({ start: field(""), end: on ? end : field(0, limit(4)) });
    const conflict = field(end, validateWith(["start"], textStart));
    // @ts-expect-error No value is a number and a string.
    createEditSelector({ start, end: conflict });
  });
});

describe("validateFields", () => {
  it("takes a form that holds what the checks read", () => {
    expectTypeOf(validateFields(form, { start, end })).toEqualTypeOf<boolean>();
    validateFields(form, { end }, { keys: ["end"] });
    validateFields(form, { text: field("", validateWith(["tags"], hasTags)) });
    // @ts-expect-error The form has no "start".
    validateFields(endForm, { end });
    // @ts-expect-error The form holds a date there.
    validateFields(datedForm, { end });
    // @ts-expect-error A narrower scope still reads "start".
    validateFields(endForm, { end }, { keys: ["end"] });
  });

  it("needs the values for a direct check", () => {
    expectTypeOf(checkField(end, 1, { start: 0 })).toEqualTypeOf<readonly CheckFailure[]>();
    checkField(start, 1);
    checkFields({ start, end }, { start: 0, end: 1 });
    // @ts-expect-error The check reads "start".
    checkField(end, 1);
    // @ts-expect-error "start" is a number.
    checkField(end, 1, { start: "" });
    // @ts-expect-error The check reads "start".
    checkFields({ end }, { end: 1 });
  });
});
