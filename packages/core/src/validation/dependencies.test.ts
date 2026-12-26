import { describe, expect, it, vi } from "vitest";
import { field, validate, type Field } from "../fields/field.js";
import { fieldsetDefaults } from "../fields/fieldset.js";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import { createEditSelector, dependsOn } from "./dependencies.js";
import { validateFields } from "./run.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

describe("dependsOn", () => {
  it("keeps the default, the checks and the metadata, whatever the order of steps", () => {
    const first = field("a", dependsOn("start"), limit(40), validate(required));
    const last = field("a", limit(40), validate(required), dependsOn("start"));
    for (const target of [first, last]) {
      expect(target).toStrictEqual({
        "~field": true,
        "~dependsOn": { start: true },
        checks: [required],
        defaultValue: "a",
        maxLength: 40,
      });
    }
    expect(fieldsetDefaults({ first })).toStrictEqual({ first: "a" });
    expect(field(validate(required), dependsOn("start"))).not.toHaveProperty("defaultValue");
  });

  it("adds to earlier names without changing the field it extends", () => {
    const base = field("", dependsOn("a", "b"));
    const extended = field(base, dependsOn("b", "c"));
    expect(Object.keys(extended["~dependsOn"])).toEqual(["a", "b", "c"]);
    expect(Object.keys(base["~dependsOn"])).toEqual(["a", "b"]);
  });

  it("makes a step that fields can share", () => {
    const step = dependsOn("a");
    const b = field("", step, dependsOn("c"));
    const c = field("", step);
    expect(Object.keys(b["~dependsOn"])).toEqual(["a", "c"]);
    expect(Object.keys(c["~dependsOn"])).toEqual(["a"]);
  });
});

describe("createEditSelector", () => {
  it("selects the changed field and its direct readers", () => {
    const select = createEditSelector({
      a: field(""),
      b: field("", dependsOn("a")),
      c: field("", dependsOn("b")),
      d: field(""),
    });
    expect(select(["a"])).toEqual(["a", "b"]);
    expect(select(["b"])).toEqual(["b", "c"]);
    expect(select(["d"])).toEqual(["d"]);
    expect(select([])).toEqual([]);
  });

  it("selects each field once, in declaration order", () => {
    const select = createEditSelector({
      total: field(0, dependsOn("tax", "price")),
      price: field(0),
      label: field("", dependsOn("price")),
      tax: field(0, dependsOn("price")),
    });
    expect(select(["tax", "price", "tax"])).toEqual(["total", "price", "label", "tax"]);
    expect(select(["tax"])).toEqual(["total", "tax"]);
  });

  it("handles a field that depends on itself, and cycles", () => {
    const select = createEditSelector({
      a: field("", dependsOn("a", "c")),
      b: field("", dependsOn("a")),
      c: field("", dependsOn("b")),
    });
    expect(select(["a"])).toEqual(["a", "b"]);
    expect(select(["b"])).toEqual(["b", "c"]);
    expect(select(["c"])).toEqual(["a", "c"]);
  });

  it("treats inherited names as fields like any other", () => {
    const plain = createEditSelector({ constructor: field(""), toString: field(""), ["__proto__"]: field("") });
    expect(plain(["constructor"])).toEqual(["constructor"]);
    const select = createEditSelector({
      constructor: field(""),
      ["__proto__"]: field(""),
      a: field("", dependsOn("constructor", "__proto__")),
    });
    expect(select(["constructor"])).toEqual(["constructor", "a"]);
    expect(select(["__proto__"])).toEqual(["__proto__", "a"]);
    // @ts-expect-error Not a field.
    expect(select(["toString"])).toEqual([]);
  });

  it("selects the readers of a form field that wasn't declared", () => {
    const values = { country: "NO", zip: "" };
    const select = createEditSelector({ zip: field("", dependsOn("country")) }, values);
    expect(select(["country"])).toEqual(["zip"]);
    expect(select(["zip"])).toEqual(["zip"]);
  });

  it("keeps the selectors of different forms apart", () => {
    const a = field("");
    const b = field("", dependsOn("a"));
    const one = createEditSelector({ a, b });
    const other = createEditSelector({ b: field(""), a });
    const reversed = createEditSelector({ b, a });
    expect(one(["a"])).toEqual(["a", "b"]);
    expect(other(["a"])).toEqual(["a"]);
    expect(reversed(["a"])).toEqual(["b", "a"]);
    expect(one(["a"])).not.toBe(one(["a"]));
  });

  it("reads the declarations once, not on every change", () => {
    const fields = { a: field(""), b: field("", dependsOn("a")), c: field("") };
    const ownKeys = vi.fn<(target: typeof fields) => (string | symbol)[]>(Reflect.ownKeys);
    const get = vi.fn<(target: typeof fields, key: string | symbol) => unknown>((target, key) => Reflect.get(target, key));
    const select = createEditSelector(new Proxy(fields, { ownKeys, get }));
    expect(ownKeys).toHaveBeenCalledTimes(1);
    ownKeys.mockClear();
    get.mockClear();
    expect(select(["a"])).toEqual(["a", "b"]);
    expect(select(["c"])).toEqual(["c"]);
    expect(ownKeys).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});

it("widens an edit but not an explicit scope", () => {
  const form = createFormState({ start: 5, end: 3 }, equalValues);
  const afterStart = (end: number) => (end < form.get().values.start ? { message: "Too early" } : undefined);
  const fields = { start: field(0), end: field(0, dependsOn("start"), validate(afterStart)) };
  const select = createEditSelector(fields);

  expect(validateFields(form, fields, { keys: ["start"] })).toBe(true);
  expect(form.get().issues).toEqual({});

  expect(validateFields(form, fields, { keys: select(["start"]) })).toBe(false);
  expect(form.get().issues).toEqual({ end: [{ message: "Too early" }] });

  form.setValue("start", 1);
  expect(validateFields(form, fields, { keys: select(["start"]) })).toBe(true);
  expect(form.get().issues).toEqual({});
});
