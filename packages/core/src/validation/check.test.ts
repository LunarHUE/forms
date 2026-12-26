import { describe, expect, it, vi } from "vitest";
import type { FormError } from "../errors.js";
import { field, validate } from "../fields/field.js";
import { createFormsCore } from "../index.js";
import type { ValidatorResult } from "../validator.js";
import { checkField, checkFields } from "./check.js";

const returned = (message: string) => ({ source: "returned", error: { message } });
const required = (value: string) => (value ? undefined : { message: "Required" });
const fails = (message: string) => () => ({ message });
const throws = (cause: unknown) => (): undefined => {
  throw cause;
};

/** Four fields, three of which log when their check runs. */
const setup = () => {
  const calls: string[] = [];
  const log = (name: string) => (value: string) => {
    calls.push(name);
    return required(value);
  };
  const fields = {
    first: field("", validate(log("first"))),
    last: field("", validate(log("last"))),
    email: field("", validate(log("email"))),
    note: field(""),
  };
  return { calls, fields };
};

describe("checkField", () => {
  it.each<[string, ValidatorResult<FormError>, string[]]>([
    ["undefined", undefined, []],
    ["null", null, []],
    ["an empty list", [], []],
    ["one error", { message: "a" }, ["a"]],
    ["a list", [{ message: "a" }, { message: "b" }], ["a", "b"]],
  ])("reads %s", (_, result, messages) => {
    expect(checkField(field("", validate(() => result)), "")).toEqual(messages.map(returned));
  });

  it("passes the value by reference and keeps the error object", () => {
    const value = { city: "" };
    const error = { message: "a", code: 7 };
    const check = vi.fn<(address: typeof value) => typeof error>(() => error);
    const [failure] = checkField(field(value, validate(check)), value);
    expect(check.mock.calls[0]?.[0]).toBe(value);
    expect(failure).toHaveProperty("error", error);
    expect(failure?.source === "returned" && failure.error).toBe(error);
  });

  it("keeps thrown values apart, in order, and runs the later checks", () => {
    const cause = new Error("broken");
    const target = field("", validate(fails("first")), validate(throws(cause)), validate(throws(undefined)), validate(fails("last")));
    const failures = checkField(target, "");
    expect(failures).toEqual([returned("first"), { source: "thrown", cause }, { source: "thrown", cause: undefined }, returned("last")]);
    expect(failures[1]).toHaveProperty("cause", cause);
  });

  it("doesn't share results between runs or with the check", () => {
    const errors = [{ message: "a" }];
    const target = field("", validate(() => errors));
    const first = checkField(target, "");
    errors.push({ message: "b" });
    expect(first).toEqual([returned("a")]);
    expect(checkField(target, "")).toEqual([returned("a"), returned("b")]);
    expect(checkField(field(""), "")).not.toBe(checkField(field(""), ""));
  });
});

describe("checkFields", () => {
  const empty = { first: "", last: "", email: "", note: "" };

  it("checks every field for submit, in declaration order", () => {
    const { calls, fields } = setup();
    expect([...checkFields(fields, { ...empty, last: "b" })]).toEqual([
      ["first", [returned("Required")]],
      ["last", []],
      ["email", [returned("Required")]],
      ["note", []],
    ]);
    expect(calls).toEqual(["first", "last", "email"]);
  });

  it("runs only the selected fields, once each, in declaration order", () => {
    const { calls, fields } = setup();
    const results = checkFields(fields, empty, ["email", "first", "email"]);
    expect([...results.keys()]).toEqual(["first", "email"]);
    expect(calls).toEqual(["first", "email"]);
  });

  it("checks nothing for an empty selection", () => {
    const { calls, fields } = setup();
    expect(checkFields(fields, empty, []).size).toBe(0);
    expect(calls).toEqual([]);
  });

  it("reports a field that passes now as cleared and leaves out the rest", () => {
    const { fields } = setup();
    expect(checkFields(fields, empty, ["first"]).get("first")).toEqual([returned("Required")]);
    const fixed = checkFields(fields, { ...empty, first: "a" }, ["first"]);
    expect(fixed.get("first")).toEqual([]);
    expect(fixed.size).toBe(1);
  });

  it("keeps a throw on its own field", () => {
    const cause = new Error("broken");
    const fields = { a: field("", validate(throws(cause))), b: field("", validate(required)) };
    expect([...checkFields(fields, { a: "", b: "" })]).toEqual([
      ["a", [{ source: "thrown", cause }]],
      ["b", [returned("Required")]],
    ]);
  });

  it("keeps forms that share a declaration independent, even when one runs inside the other", () => {
    const name = field("", validate(required));
    const inner = { name };
    let nested: unknown;
    const outer = {
      name,
      other: field("", validate(() => {
        nested = [...checkFields(inner, { name: "a" })];
        return { message: "other" };
      })),
    };
    expect([...checkFields(outer, { name: "", other: "" })]).toEqual([
      ["name", [returned("Required")]],
      ["other", [returned("other")]],
    ]);
    expect(nested).toEqual([["name", []]]);
    expect(name.checks).toEqual([required]);
  });
});

it("finds the same errors in the same order as 0.2", async () => {
  const checks = [fails("one"), throws(new Error("broken")), () => null, () => [], () => [{ message: "two" }, { message: "three" }], throws("text")];
  const store = createFormsCore().define({ defaultValues: { a: "" } }).createStore();
  for (const check of checks) store.root.at("a").registerValidator(check);
  expect(await store.root.at("a").validate()).toBe(false);

  const target = checks.reduce((built, check) => field(built, validate(check)), field(""));
  const messages = checkField(target, "").map((failure) => {
    if (failure.source === "returned") return failure.error.message;
    return failure.cause instanceof Error ? failure.cause.message : String(failure.cause);
  });
  expect(messages).toEqual(["one", "broken", "two", "three", "text"]);
  expect(store.root.at("a").peek().errors.map((error) => error.message)).toEqual(messages);
});
