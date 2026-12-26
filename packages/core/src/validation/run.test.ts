import { describe, expect, it, vi } from "vitest";
import type { RawThrownError } from "../errors.js";
import { field, validate } from "../fields/field.js";
import { equalValues } from "../internal/equality.js";
import { createFieldHandles } from "../internal/field-handle.js";
import { createFormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { validateFields } from "./run.js";

const error = (message: string) => ({ message });
const required = (value: string) => (value ? undefined : error("Required"));
const throws = (cause: unknown) => (): undefined => {
  throw cause;
};
const fields = {
  name: field("", validate(required)),
  email: field("", validate(required)),
  note: field(""),
};

function make() {
  const form = createFormState({ name: "", email: "", note: "" }, equalValues);
  const listener = vi.fn<() => void>();
  form.subscribe(listener);
  return { form, listener };
}

describe("scope", () => {
  it("checks every field in one commit and says whether they passed", () => {
    const { form, listener } = make();
    expect(validateFields(form, fields)).toBe(false);
    expect(form.get().issues).toEqual({ name: [error("Required")], email: [error("Required")] });
    expect(listener).toHaveBeenCalledTimes(1);

    form.setValue("name", "Ada");
    form.setValue("email", "a@b.c");
    listener.mockClear();
    expect(validateFields(form, fields)).toBe(true);
    expect(Object.keys(form.get().issues)).toEqual([]);
    expect(Object.keys(form.get().errors)).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("leaves the issues of other fields alone and reports only on its own", () => {
    const { form } = make();
    validateFields(form, fields);
    const { email } = form.get().issues;
    form.setValue("name", "Ada");
    form.setValue("email", "a@b.c");
    expect(validateFields(form, fields, { keys: ["name"] })).toBe(true);
    // The email is valid now, but wasn't checked again.
    expect(Object.keys(form.get().issues)).toEqual(["email"]);
    expect(form.get().issues.email).toBe(email);
  });

  it("clears stale issues of a field without checks", () => {
    const { form } = make();
    setIssues(form, "note", [error("old")]);
    expect(validateFields(form, fields, { keys: ["note"] })).toBe(true);
    expect(Object.keys(form.get().issues)).toEqual([]);
  });

  it("passes and changes nothing for an empty selection", () => {
    const { form, listener } = make();
    validateFields(form, fields);
    const before = form.get();
    listener.mockClear();
    expect(validateFields(form, fields, { keys: [] })).toBe(true);
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("leaves form fields without a declaration alone", () => {
    const { form } = make();
    setIssues(form, "email", [error("schema")]);
    validateFields(form, { name: fields.name });
    expect(form.get().issues).toEqual({ name: [error("Required")], email: [error("schema")] });
  });
});

describe("user errors", () => {
  it("stay after the issues and don't fail the validation", () => {
    const { form } = make();
    form.setErrors("name", [error("taken")]);
    expect(validateFields(form, fields)).toBe(false);
    expect(form.get().errors.name).toEqual([error("Required"), error("taken")]);
    form.setValue("name", "Ada", { edited: false });
    expect(validateFields(form, fields, { keys: ["name"] })).toBe(true);
    expect(form.get().errors.name).toEqual([error("taken")]);
  });
});

describe("thrown causes", () => {
  it("become errors in check order with the raw message, as in 0.2", () => {
    const { form } = make();
    const name = field("", validate(required), validate(throws(new Error("broken"))), validate(throws("text")), validate(throws(undefined)));
    expect(validateFields(form, { name })).toBe(false);
    expect(form.get().issues.name).toEqual(["Required", "broken", "text", "undefined"].map(error));
  });

  it("go through mapError with the field and the untouched cause, and returned errors don't", () => {
    const { form } = make();
    const cause = new Error("broken");
    const mapError = vi.fn<(raw: RawThrownError) => { message: string; code: number }>(() => ({ message: "Try again", code: 1 }));
    validateFields(form, { name: field("", validate(required), validate(throws(cause))) }, { mapError });
    expect(mapError.mock.calls).toEqual([[{ source: "thrown", message: "broken", path: ["name"], cause }]]);
    expect(mapError.mock.calls[0]?.[0].cause).toBe(cause);
    expect(form.get().issues.name).toEqual([error("Required"), { message: "Try again", code: 1 }]);
  });
});

describe("transaction", () => {
  it("restores the identical state when mapError throws after some fields were written", () => {
    const { form, listener } = make();
    form.setErrors("name", [error("taken")]);
    const before = form.get();
    listener.mockClear();
    const failure = new Error("mapError");
    const mapError = vi.fn<() => never>(() => {
      expect(form.get().issues.name).toEqual([error("Required")]);
      throw failure;
    });
    expect(() => validateFields(form, { ...fields, email: field("", validate(throws("broken"))) }, { mapError })).toThrow(failure);
    expect(mapError).toHaveBeenCalledTimes(1);
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("joins an outer run, reads its writes and rolls back with it", () => {
    const { form, listener } = make();
    const before = form.get();
    expect(() =>
      form.run(() => {
        form.setValue("name", "Ada");
        expect(validateFields(form, fields, { keys: ["name"] })).toBe(true);
        expect(validateFields(form, fields)).toBe(false);
        expect(listener).not.toHaveBeenCalled();
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("gives every check the same values even when one writes", () => {
    const { form, listener } = make();
    const seen: string[] = [];
    const writing = {
      name: field("", validate((value: string) => {
        form.setValue("email", "changed");
        return required(value);
      })),
      email: field("", validate((value: string) => {
        seen.push(value);
        return required(value);
      })),
    };
    expect(validateFields(form, writing)).toBe(false);
    expect(seen).toEqual([""]);
    expect(form.get().values.email).toBe("changed");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the results when a listener throws", () => {
    const { form } = make();
    form.subscribe(throws(new Error("listener")));
    expect(() => validateFields(form, fields)).toThrow("listener");
    expect(Object.keys(form.get().issues)).toEqual(["name", "email"]);
  });
});

describe("subscriptions", () => {
  it("wake nobody when the checks find the same errors again", () => {
    const { form, listener } = make();
    // One shared object, since error lists are compared by their entries.
    const same = error("Required");
    const stable = { name: field("", validate(() => same)) };
    validateFields(form, stable);
    const before = form.get();
    listener.mockClear();
    expect(validateFields(form, stable)).toBe(false);
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("wake a field once, after all results are in, and only when its errors change", () => {
    const { form } = make();
    const handles = createFieldHandles(form);
    const name = vi.fn<() => void>(() => {
      expect(handles("email").get().errors).toEqual([error("Required")]);
    });
    const note = vi.fn<() => void>();
    handles("name").subscribe(name);
    handles("note").subscribe(note);
    validateFields(form, fields);
    expect(name).toHaveBeenCalledTimes(1);
    expect(note).not.toHaveBeenCalled();
  });
});

it("keeps forms that share declarations independent, even when one validates inside the other", () => {
  const { form: inner } = make();
  const { form: outer, listener } = make();
  inner.setValue("name", "Ada");
  const nesting = {
    name: field(fields.name, validate(() => {
      expect(validateFields(inner, fields, { keys: ["name"] })).toBe(true);
      return undefined;
    })),
  };
  expect(validateFields(outer, nesting)).toBe(false);
  expect(outer.get().issues).toEqual({ name: [error("Required")] });
  expect(Object.keys(inner.get().issues)).toEqual([]);
  expect(listener).toHaveBeenCalledTimes(1);
});
