import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { checkField, type CheckFailure } from "../check.js";
import { submitWhen } from "../conditions.js";
import { debounceAsync } from "../debounce-async.js";
import { validateFieldset, type FieldsetResult } from "../fieldset.js";
import { validateAsync } from "../validate-async.js";

declare const date: StandardSchemaV1<string, Date>;
declare const free: (name: string) => Promise<{ message: string } | undefined>;
declare const isOn: (token: string, values: { name: string }) => boolean;
declare const notEmpty: (rows: { due: string }[]) => Promise<{ message: string } | undefined>;

it("keeps the field's type, before and after other steps", () => {
  const asked = field("", validateAsync(free));
  expectTypeOf(debounceAsync(300)(asked)).toEqualTypeOf<typeof asked>();
  const fields = {
    name: field("", validateAsync(free), debounceAsync(300), validateAsync(free)),
    token: field("", validateAsync(free), debounceAsync(300), submitWhen(["name"], isOn)),
    rows: field(each({ due: field(schemaField(date, ""), validateAsync(free), debounceAsync(300)) }), validateAsync(notEmpty), debounceAsync(300)),
  };
  type Output = FieldsetResult<{ name: string; token?: string; rows: { due: Date }[] }>;
  expectTypeOf(validateFieldset(fields, { name: "", token: "", rows: [{ due: "" }] })).toEqualTypeOf<Output | Promise<Output>>();
});

it("takes only a field that has an asynchronous check", () => {
  expectTypeOf(debounceAsync).parameters.toEqualTypeOf<[ms: number]>();
  // @ts-expect-error There is nothing to delay.
  field("", debounceAsync(300));
  // @ts-expect-error A synchronous check never waits.
  field("", validate((name: string) => (name ? undefined : { message: "Required" })), debounceAsync(300));
  // @ts-expect-error The check has to come first.
  field("", debounceAsync(300), validateAsync(free));
  // @ts-expect-error The delay is a number of milliseconds.
  debounceAsync("300");
});

it("stays refused where checks can't wait", () => {
  expectTypeOf(checkField(field(""), "")).toEqualTypeOf<readonly CheckFailure[]>();
  // @ts-expect-error `checkField` would skip the asynchronous check.
  checkField(field("", validateAsync(free), debounceAsync(300)), "");
});
