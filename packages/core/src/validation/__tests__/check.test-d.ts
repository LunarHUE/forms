import { expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { field, validate, type DefaultField } from "../../fields/field.js";
import { checkField, checkFields, type CheckFailure } from "../check.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
/** Edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;
const due = field(date, validate(required));
const fields = { name: field("", validate(required)), age: field(0), due };
const values = { name: "", age: 0, due: "" };
declare const scope: readonly ["name"] | undefined;

it("checks one field's input", () => {
  expectTypeOf(checkField(fields.name, "")).toEqualTypeOf<readonly CheckFailure[]>();
  checkField(due, "2026-01-01");
  // @ts-expect-error The field holds a string.
  checkField(fields.name, 1);
  // @ts-expect-error Checks take the edited string, not the submitted date.
  checkField(due, new Date());
  // A field without a default still has an input type.
  const extension = field(validate(required));
  checkField(extension, "");
  // @ts-expect-error The check takes a string.
  checkField(extension, null);
});

it("ties keys and values to the declarations", () => {
  type Results<K> = ReadonlyMap<K, readonly CheckFailure[]>;
  expectTypeOf(checkFields(fields, values)).toEqualTypeOf<Results<"name" | "age" | "due">>();
  expectTypeOf(checkFields(fields, values, scope)).toEqualTypeOf<Results<"name" | "age" | "due">>();
  // @ts-expect-error A narrow result requires an explicit selection.
  checkFields<typeof fields, "name">(fields, values);
  expectTypeOf(checkFields(fields, values, ["name", "due"])).toEqualTypeOf<Results<"name" | "due">>();
  // @ts-expect-error There is no such field.
  checkFields(fields, values, ["email"]);
  // @ts-expect-error The due field holds a string.
  checkFields(fields, { ...values, due: new Date() });
  // @ts-expect-error The age is missing.
  checkFields(fields, { name: "", due: "" });
});

it("separates returned errors from thrown values", () => {
  const [failure] = checkField(fields.name, "");
  if (failure?.source === "returned") expectTypeOf(failure.error).toEqualTypeOf<FormError>();
  if (failure?.source === "thrown") {
    expectTypeOf(failure.cause).toEqualTypeOf<unknown>();
    // @ts-expect-error A thrown value isn't a validation error.
    void failure.error;
  }
});
