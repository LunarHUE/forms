import { expectTypeOf, it } from "vitest";
import type { RawThrownError } from "../../errors.js";
import { field, validate, type DefaultField } from "../../fields/field.js";
import type { FormState } from "../../internal/form-state.js";
import { validateFields } from "../run.js";

interface Address {
  city: string;
  lines: string[];
}
/** Edited as a string, submitted as a date. */
declare const date: DefaultField<string, Date>;
declare const address: DefaultField<Address, Address>;
const fields = {
  name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))),
  due: field(date),
  address: field(address, validate((value: Address) => (value.lines.length > 0 ? undefined : { message: "Empty" }))),
};
interface Values {
  name: string;
  due: string;
  address: Address;
}
declare const form: FormState<Values>;
declare const submittedForm: FormState<Omit<Values, "due"> & { due: Date }>;
declare const mapError: (raw: RawThrownError) => { message: string; code: number };
declare const scope: readonly ("name" | "due")[] | undefined;

it("takes a form that holds the inputs of the fields", () => {
  expectTypeOf(validateFields(form, fields)).toEqualTypeOf<boolean>();
  // The form may have more fields than were declared.
  validateFields(form, { name: fields.name });
  // @ts-expect-error The form has no such field.
  validateFields(form, { ...fields, email: field("") });
  // @ts-expect-error The form holds a string there.
  validateFields(form, { name: field(0) });
  // @ts-expect-error Checks take the edited string, not the submitted date.
  validateFields(submittedForm, fields);
});

it("takes only declared keys", () => {
  expectTypeOf(validateFields(form, fields, { keys: ["name", "address"] })).toEqualTypeOf<boolean>();
  validateFields(form, fields, { keys: scope });
  // @ts-expect-error There is no such field.
  validateFields(form, fields, { keys: ["email"] });
  // @ts-expect-error The form has this field, but its checks weren't given.
  validateFields(form, { name: fields.name }, { keys: ["due"] });
});

it("maps thrown values to the form's error type", () => {
  validateFields(form, fields, { mapError });
  validateFields(form, fields, {
    mapError: (raw) => {
      expectTypeOf(raw.source).toEqualTypeOf<"thrown">();
      expectTypeOf(raw.cause).toEqualTypeOf<unknown>();
      return { message: raw.message };
    },
  });
  // @ts-expect-error An error needs a message.
  validateFields(form, fields, { mapError: () => ({ code: 1 }) });
});
