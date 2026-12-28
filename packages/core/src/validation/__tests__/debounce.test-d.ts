import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate, type DefaultField } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { checkField, type CheckFailure } from "../check.js";
import { submitWhen } from "../conditions.js";
import { debounce } from "../debounce.js";
import { validateFieldset, type FieldsetResult } from "../fieldset.js";
import { validateAsync, type AsyncField } from "../validate-async.js";

declare const date: StandardSchemaV1<string, Date>;
declare const free: (name: string) => Promise<{ message: string } | undefined>;
declare const isOn: (token: string, values: { name: string }) => boolean;
declare const notEmpty: (rows: { due: string }[]) => Promise<{ message: string } | undefined>;

it("keeps the step's type, before and after other steps", () => {
  const ask = validateAsync(free);
  expectTypeOf(debounce(300, ask)).toEqualTypeOf<typeof ask>();
  expectTypeOf(field("", debounce(300, ask))).toEqualTypeOf<DefaultField<string, string> & AsyncField>();
  expectTypeOf(debounce(300, debounce(100, ask))).toEqualTypeOf<typeof ask>();
  const fields = {
    name: field("", debounce(300, validateAsync(free)), validateAsync(free)),
    token: field("", debounce(300, validateAsync(free)), submitWhen(["name"], isOn)),
    rows: field(each({ due: field(schemaField(date, ""), debounce(300, validateAsync(free))) }), debounce(300, validateAsync(notEmpty))),
  };
  type Output = FieldsetResult<{ name: string; token?: string; rows: { due: Date }[] }>;
  expectTypeOf(validateFieldset(fields, { name: "", token: "", rows: [{ due: "" }] })).toEqualTypeOf<Output | Promise<Output>>();
});

it("takes only a step that adds an asynchronous check, for a field of its type", () => {
  const inline = field("", debounce(300, validateAsync((name: string, { signal }) => (signal ? free(name) : undefined))));
  expectTypeOf(inline).toEqualTypeOf<DefaultField<string, string> & AsyncField>();
  // @ts-expect-error There is nothing to delay.
  debounce(300);
  // @ts-expect-error A synchronous check never waits.
  debounce(300, validate((name: string) => (name ? undefined : { message: "Required" })));
  // @ts-expect-error It takes the step and not the check.
  debounce(300, free);
  // @ts-expect-error The check takes a string.
  field(1, debounce(300, validateAsync(free)));
  // @ts-expect-error The delay is a number of milliseconds.
  debounce("300", validateAsync(free));
});

it("stays refused where checks can't wait", () => {
  expectTypeOf(checkField(field(""), "")).toEqualTypeOf<readonly CheckFailure[]>();
  // @ts-expect-error `checkField` would skip the asynchronous check.
  checkField(field("", debounce(300, validateAsync(free))), "");
});
