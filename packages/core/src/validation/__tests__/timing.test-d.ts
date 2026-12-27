import { expectTypeOf, it } from "vitest";
import type { RawThrownError } from "../../errors.js";
import { field, validate, type DefaultField } from "../../fields/field.js";
import type { FormState } from "../../internal/form-state.js";
import { createEditSelector, validateWith, type EditSelector } from "../dependencies.js";
import { createValidationTiming, type ValidationTiming } from "../timing.js";

interface Values {
  start: number;
  end: number;
  due: string;
  /** Has no declaration. */
  note?: string;
}
type Result = { message: string } | undefined;
declare const form: FormState<Values>;
declare const values: Values;
declare const endForm: FormState<{ end: number }>;
declare const textForm: FormState<{ start: string; end: number; due: string }>;
/** Edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;
declare const isNumber: (value: number) => Result;
declare const afterStart: (end: number, values: { start: number }) => Result;
declare const mapError: (raw: RawThrownError) => { message: string; code: number };
declare const declaredOnly: EditSelector<"start" | "end" | "due", "start" | "end" | "due">;
declare const step: readonly ("start" | "end")[];
declare const save: () => Promise<number>;

const fields = {
  start: field(0, validate(isNumber)),
  end: field(0, validateWith(["start"], afterStart)),
  due: field(date),
};
declare const timing: ValidationTiming<Values, typeof fields>;

it("takes a form that holds the inputs and what the checks read", () => {
  expectTypeOf(createValidationTiming(form, fields)).toEqualTypeOf<ValidationTiming<Values, typeof fields>>();
  createValidationTiming(form, { end: fields.end });
  // @ts-expect-error The form has no "start".
  createValidationTiming(endForm, { end: fields.end });
  // @ts-expect-error The form holds a string there.
  createValidationTiming(textForm, fields);
});

it("checks its options", () => {
  expectTypeOf(createValidationTiming(form, fields, { on: "submit", mapError, affected: createEditSelector(fields, values) })).toEqualTypeOf(timing);
  // @ts-expect-error There is no such timing.
  createValidationTiming(form, fields, { on: "change" });
  // @ts-expect-error The form also has "note", which this selector doesn't take.
  createValidationTiming(form, fields, { affected: declaredOnly });
  // @ts-expect-error It selects "end", which has no declaration here.
  createValidationTiming(form, { start: fields.start }, { affected: createEditSelector(fields, values) });
});

it("types each edit by its field's input", () => {
  expectTypeOf(timing.edit("start", 1)).toEqualTypeOf<void>();
  timing.edit("due", "2026-01-01", { edited: false });
  timing.edit("note", "Any form field");
  // @ts-expect-error The field holds a number.
  timing.edit("start", "1");
  // @ts-expect-error The field is edited as a string.
  timing.edit("due", new Date());
  // @ts-expect-error There is no such field.
  timing.edit("begin", 1);
  timing.blur("note");
  // @ts-expect-error There is no such field.
  timing.blur("begin");
});

it("validates only declared fields", () => {
  expectTypeOf(timing.validate()).toEqualTypeOf<boolean>();
  timing.validate(step);
  // @ts-expect-error The form has this field, but it has no checks.
  timing.validate(["note"]);
});

it("resets to the form's values and returns what run was given", async () => {
  timing.reset({ values });
  // @ts-expect-error The form holds a number there.
  timing.reset({ values: { ...values, start: "" } });
  expectTypeOf(timing.run(() => 1)).toEqualTypeOf<number>();
  const pending = timing.run(save);
  expectTypeOf(pending).toEqualTypeOf<Promise<number>>();
  await pending;
});
