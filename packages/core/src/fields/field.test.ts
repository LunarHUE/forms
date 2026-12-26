import { describe, expect, it } from "vitest";
import { field, validate, type Field, type FieldInput } from "./field.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const domain = (value: string) => (value.endsWith("@example.com") ? undefined : { message: "Wrong domain" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

/** Runs every check on `value`, as a form would. */
const messages = <F extends Field<unknown>>(target: F, value: FieldInput<F>) =>
  target.checks.flatMap((check) => {
    // Each check takes the field's input, which `checks` can't say.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return check(value as never) ?? [];
  });

describe("defaults", () => {
  it("keeps falsy and undefined defaults", () => {
    expect(field("").defaultValue).toBe("");
    expect(field(false).defaultValue).toBe(false);
    expect(field(null).defaultValue).toBe(null);
    expect(field(undefined)).toHaveProperty("defaultValue", undefined);
  });

  it("leaves the key out when a schema owns the default", () => {
    const extension = field(validate((value: string) => required(value)), limit(40));
    expect(extension).not.toHaveProperty("defaultValue");
    expect(extension.maxLength).toBe(40);
    expect(messages(extension, "")).toEqual([{ message: "Required" }]);
    expect(messages(extension, "a")).toEqual([]);
  });

  it("shares an object default by reference", () => {
    const value = { city: "" };
    const address = field(value);
    expect(address.defaultValue).toBe(value);
    expect(field(address, validate(() => undefined)).defaultValue).toBe(value);
  });
});

describe("steps", () => {
  it("runs each step once, left to right", () => {
    const calls: string[] = [];
    const log = (name: string) => <F extends Field<unknown>>(target: F) => {
      calls.push(name);
      return { ...target, last: name };
    };
    expect(field(log("a"), log("b"), log("c")).last).toBe("c");
    expect(field("", log("d"), log("e")).last).toBe("e");
    expect(calls).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("adds checks in order and doesn't run them", () => {
    const calls: string[] = [];
    const record = (name: string) => () => {
      calls.push(name);
      return { message: name };
    };
    const both = field("", validate(record("first")), validate(record("second")));
    expect(calls).toEqual([]);
    expect(messages(both, "")).toEqual([{ message: "first" }, { message: "second" }]);
  });

  it("keeps a custom step's metadata through later steps", () => {
    const name = field("", limit(40), validate(required));
    expect(name).toMatchObject({ defaultValue: "", maxLength: 40, checks: [required] });
  });

  it("refuses a step that doesn't return a field", () => {
    // @ts-expect-error The step returns a string.
    expect(() => field("", () => "")).toThrow("A field step must return a field.");
    // @ts-expect-error A function default would be taken for a step.
    expect(() => field(() => "")).toThrow("A field step must return a field.");
  });
});

it("extends a field without changing it", () => {
  const email = field("", validate(required));
  const work = field(email, validate(domain), limit(40));
  const short = field(email, limit(10));
  expect(messages(work, "")).toEqual([{ message: "Required" }, { message: "Wrong domain" }]);
  expect(work.maxLength).toBe(40);
  expect(short.maxLength).toBe(10);
  expect(short.checks).toEqual([required]);
  expect(email).toEqual({ "~field": true, defaultValue: "", checks: [required] });
});
