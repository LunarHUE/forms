import { describe, expect, it, vi } from "vitest";
import { field, validate, type Field } from "../../fields/field.js";
import { fieldsetDefaults } from "../../fields/fieldset.js";
import { equalValues } from "../../internal/equality.js";
import { createFormState } from "../../internal/form-state.js";
import { checkField } from "../check.js";
import { createEditSelector, dependsOn, validateWith } from "../dependencies.js";
import { validateFields } from "../run.js";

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
const affected = createEditSelector(account);

function makeAccount() {
  const form = createFormState({ password: "a", confirm: "a", name: "" }, equalValues);
  const listener = vi.fn<() => void>();
  form.subscribe(listener);
  const edit = (key: "password" | "confirm", value: string) =>
    form.run(() => {
      form.setValue(key, value);
      return validateFields(form, account, { keys: affected([key]) });
    });
  return { form, listener, edit };
}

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
    expect(checkField(target, "", { password: "b" })).toEqual([
      { source: "returned", error: error("Passwords differ") },
      { source: "returned", error: error("Required") },
    ]);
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
    const form = createFormState({ password: "p", reader: "r", plain: "x" }, equalValues);
    validateFields(form, fields);
    // An ordinary check gets one argument, or its optional second one would be filled.
    expect(check.mock.calls).toEqual([["r", form.get().values], ["x"]]);
    expect(Object.keys(check)).not.toContain("~reads");
  });
});

describe("an edit", () => {
  it("rechecks a password confirmation in the same commit", () => {
    const { form, listener, edit } = makeAccount();
    expect(edit("password", "b")).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(form.get().values.password).toBe("b");
    // `name` is invalid too, but doesn't depend on the password.
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });

    expect(edit("confirm", "b")).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(form.get().issues).toEqual({});
  });

  it("keeps the user errors of the fields it rechecks", () => {
    const { form, edit } = makeAccount();
    form.setErrors("confirm", [error("From the server")]);
    form.setErrors("name", [error("Taken")]);
    edit("password", "b");
    expect(form.get().errors).toEqual({
      confirm: [error("Passwords differ"), error("From the server")],
      name: [error("Taken")],
    });
    edit("password", "a");
    expect(form.get().errors).toEqual({ confirm: [error("From the server")], name: [error("Taken")] });
  });

  it("rolls back with the checks it caused", () => {
    const { form, listener } = makeAccount();
    const before = form.get();
    expect(() =>
      form.run(() => {
        form.setValue("password", "b");
        validateFields(form, account, { keys: affected(["password"]) });
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("rechecks both ends of a range that read each other", () => {
    const fields = {
      start: field(0, validateWith(["end"], (start: number, { end }: { end: number }) => (start > end ? error("After the end") : undefined))),
      end: field(0, validateWith(["start"], (end: number, { start }: { start: number }) => (end < start ? error("Before the start") : undefined))),
    };
    const form = createFormState({ start: 1, end: 5 }, equalValues);
    const select = createEditSelector(fields);
    const edit = (key: "start" | "end", value: number) =>
      form.run(() => {
        form.setValue(key, value);
        return validateFields(form, fields, { keys: select([key]) });
      });
    expect(edit("start", 7)).toBe(false);
    expect(form.get().issues).toEqual({ start: [error("After the end")], end: [error("Before the start")] });
    expect(edit("end", 8)).toBe(true);
    expect(form.get().issues).toEqual({});
  });
});

describe("validateFields", () => {
  it("checks exactly an explicit scope, with the values of fields outside it", () => {
    const { form } = makeAccount();
    form.setValue("password", "b");
    expect(validateFields(form, account, { keys: ["password"] })).toBe(true);
    expect(form.get().issues).toEqual({});
    expect(validateFields(form, account, { keys: ["confirm"] })).toBe(false);
    expect(form.get().issues).toEqual({ confirm: [error("Passwords differ")] });
  });

  it("gives every check the values from before the first one ran", () => {
    const seen: unknown[] = [];
    const form = createFormState({ a: "old", b: "" }, equalValues);
    const fields = {
      a: field("", validate(() => {
        form.setValue("a", "new");
      })),
      b: field("", validateWith(["a"], (b: string, { a }: { a: string }) => {
        seen.push(b + a);
      })),
    };
    const { values } = form.get();
    validateFields(form, fields);
    expect(seen).toEqual(["old"]);
    expect(values.a).toBe("old");
    expect(form.get().values.a).toBe("new");
  });

  it("reads a form field that wasn't declared", () => {
    const form = createFormState({ country: "NO", zip: "123" }, equalValues);
    const fields = {
      zip: field("", validateWith(["country"], (zip: string, { country }: { country: string }) =>
        country === "NO" && zip.length !== 4 ? error("Four digits") : undefined)),
    };
    const select = createEditSelector(fields, form.get().values);
    expect(validateFields(form, fields, { keys: select(["country"]) })).toBe(false);
    form.setValue("country", "IS");
    expect(validateFields(form, fields, { keys: select(["country"]) })).toBe(true);
  });

  it("maps what a reading check throws and runs the ones after it", () => {
    const cause = new Error("boom");
    const throws: (b: string, values: { a: string }) => undefined = () => {
      throw cause;
    };
    const fields = { a: field(""), b: field("", validateWith(["a"], throws), validate(required)) };
    const form = createFormState({ a: "", b: "" }, equalValues);
    expect(validateFields(form, fields)).toBe(false);
    expect(form.get().issues).toEqual({ b: [error("boom"), error("Required")] });
  });
});
