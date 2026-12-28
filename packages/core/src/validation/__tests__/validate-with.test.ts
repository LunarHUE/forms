import { describe, expect, it, vi } from "vitest";
import { mountDefinition } from "../../fixtures/mount.js";
import { field, validate, type Field } from "../../fields/field.js";
import { fieldsetDefaults } from "../../fields/fieldset.js";
import { checkField } from "../check.js";
import { dependsOn, validateWith } from "../dependencies.js";
import { define, fieldTiming, pipe, withFields, withTimedValidation } from "../../index.js";
import { validateFieldset } from "../fieldset.js";

const error = (message: string) => ({ message });
const required = (value: string) => (value ? undefined : error("Required"));
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const matches = (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : error("Passwords differ");

const account = {
  password: field("", validate(required)),
  confirm: field("", validateWith(["password"], matches)),
  name: field("", validate(required)),
};
describe("validateWith", () => {
  it("keeps the default, the earlier steps and the order of checks", () => {
    const own = vi.fn<(value: string) => undefined>();
    const base = field("a", limit(40), dependsOn("name"), validate(own));
    const target = field(base, validateWith(["password"], matches), validate(required));
    expect(target).toMatchObject({ defaultValue: "a", maxLength: 40, "~dependsOn": { name: true, password: true } });
    expect(fieldsetDefaults({ target })).toStrictEqual({ target: "a" });
    expect(target.checks).toHaveLength(3);
    expect(target.checks[0]).toBe(own);
    expect(target.checks[2]).toBe(required);
    expect(base.checks).toHaveLength(1);
    expect(Object.keys(base["~dependsOn"])).toEqual(["name"]);
    expect(checkField(target, "", { password: "b" })).toEqual([{ source: "returned", error: error("Passwords differ") }]);
    expect(checkField(target, "", { password: "" })).toEqual([{ source: "returned", error: error("Required") }]);
  });

  it("starts a field without a default", () => {
    const extension = field(validateWith(["password"], matches));
    expect(extension).not.toHaveProperty("defaultValue");
    expect(checkField(extension, "a", { password: "a" })).toEqual([]);
  });

  it("doesn't change the caller's check, which other fields may use alone", () => {
    const check = vi.fn<(...args: readonly unknown[]) => undefined>();
    const reading: (value: string, values: { password: string }) => undefined = check;
    const plain: (value: string) => undefined = check;
    const fields = {
      password: field("p"),
      reader: field("r", validateWith(["password"], reading)),
      plain: field("x", validate(plain)),
    };
    const values = { password: "p", reader: "r", plain: "x" };
    expect(validateFieldset(fields, values)).toMatchObject({ status: "valid" });
    // An ordinary check gets one argument, or its optional second one would be filled.
    expect(check.mock.calls).toEqual([["r", values], ["x"]]);
    expect(Object.keys(check)).not.toContain("~reads");
  });
});

it("rechecks a dependent field in the same commit and rolls back its issues", () => {
  const definition = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: account });
  const { form } = mountDefinition(definition);
  const confirm = form.field("confirm");
  const password = form.field("password");
  confirm.setValue("secret");
  confirm.handleBlur();
  expect(confirm.get().errors).toMatchObject([error("Passwords differ")]);
  const heard = vi.fn<() => void>();
  confirm.subscribe(heard);
  expect(() => form.run(() => {
    password.setValue("secret");
    expect(confirm.get().errors).toEqual([]);
    throw new Error("undo");
  })).toThrow("undo");
  expect(heard).not.toHaveBeenCalled();
  expect(confirm.get().errors).toMatchObject([error("Passwords differ")]);
  password.setValue("secret");
  expect(heard).toHaveBeenCalledTimes(1);
  expect(confirm.get().errors).toEqual([]);
});
