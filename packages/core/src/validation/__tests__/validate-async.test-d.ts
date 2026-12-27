import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate, type Field } from "../../fields/field.js";
import { schemaField } from "../../fields/schema.js";
import type { FormState } from "../../internal/form-state.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { PlatformAbortSignal } from "../../value.js";
import { checkField, checkFields, type CheckFailure } from "../check.js";
import { submitWhen } from "../conditions.js";
import { createEditSelector, dependsOn } from "../dependencies.js";
import { validateFieldset, type FieldsetResult } from "../fieldset.js";
import { validateFields } from "../run.js";
import { createValidationTiming } from "../timing.js";
import { validateAsync } from "../validate-async.js";

declare const date: StandardSchemaV1<string, Date>;
declare const free: (name: string) => Promise<{ message: string } | undefined>;
declare const isOn: (token: string, values: { name: string }) => boolean;
declare const notEmpty: (rows: { due: string }[]) => Promise<{ message: string } | undefined>;
declare const form: FormState<{ name: string }>;

const name = field("", validateAsync(free));
declare const either: typeof name | Field<string, string>;

it("keeps the field's input, output and other steps", () => {
  const fields = {
    name,
    token: field("", validateAsync(free), submitWhen(["name"], isOn)),
    event: { due: field(schemaField(date, ""), validateAsync(free)) },
    rows: field(each({ due: field(schemaField(date, ""), validateAsync(free)) }), validateAsync(notEmpty)),
  };
  const values = { name: "", token: "", event: { due: "" }, rows: [{ due: "" }] };
  type Output = FieldsetResult<{ name: string; token?: string; event: { due: Date }; rows: { due: Date }[] }>;
  expectTypeOf(validateFieldset(fields, values)).toEqualTypeOf<Output | Promise<Output>>();
});

it("types the check by the field's value and gives it the signal", () => {
  field("", validateAsync((value: string, { signal }) => {
    expectTypeOf(signal).toEqualTypeOf<PlatformAbortSignal | undefined>();
    return value ? null : [{ message: "Required" }];
  }));
  // @ts-expect-error The field holds a number.
  field(0, validateAsync(free));
  // @ts-expect-error A check returns errors, not a boolean.
  validateAsync(async (value: string) => value !== "");
  // @ts-expect-error `validate` is for synchronous checks.
  validate(free);
});

it("is refused where checks can't wait", () => {
  expectTypeOf(checkField(field(""), "")).toEqualTypeOf<readonly CheckFailure[]>();
  // @ts-expect-error `checkField` would skip the asynchronous check.
  checkField(name, "");
  // @ts-expect-error One member has an asynchronous check.
  checkField(either, "");
  // @ts-expect-error `checkFields` would skip it too.
  checkFields({ name }, { name: "" });
  // @ts-expect-error So would `validateFields`.
  validateFields(form, { name });
  // @ts-expect-error So would `createValidationTiming`.
  createValidationTiming(form, { name });
});

it("still selects dependent fields", () => {
  const affected = createEditSelector({ name, slug: field("", validateAsync(free), dependsOn("name")) });
  expectTypeOf(affected(["name"])).toEqualTypeOf<readonly ("name" | "slug")[]>();
});
