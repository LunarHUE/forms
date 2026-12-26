import { beforeEach, describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { submitWhen, validateWhen } from "./conditions.js";
import { createEditSelector, validateWith } from "./dependencies.js";
import { validateFieldset } from "./fieldset.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

const custom = (_value: unknown, { source }: { source: string }) => source === "custom";
const submitted = submitWhen(["source"], custom);
const validated = validateWhen(["source"], custom);

const check = vi.fn<(value: string) => { message: string } | undefined>((value) =>
  value === "draft" ? { message: "Required" } : undefined,
);
const parse = vi.fn<(value: unknown) => StandardSchemaV1.Result<number>>((value) =>
  Number.isNaN(Number(value)) ? { issues: [{ message: "Not a number" }] } : { value: Number(value) },
);
const count: StandardSchemaV1<string, number> = { "~standard": { version: 1, vendor: "test", validate: parse } };

beforeEach(() => {
  check.mockClear();
  parse.mockClear();
});

describe("submitWhen with validateWhen", () => {
  const provider = { source: field("default"), token: field("draft", submitted, validated, validate(check)) };

  it("leaves out the key and runs nothing until both are true, and keeps the input", () => {
    const values = Object.freeze({ source: "default", token: "draft" });
    expect(validateFieldset(provider, values)).toStrictEqual({ status: "valid", output: { source: "default" } });
    expect(check).not.toHaveBeenCalled();
    expect(values.token).toBe("draft");
    expect(validateFieldset(provider, { ...values, source: "custom" })).toMatchObject({
      status: "invalid",
      issues: [{ path: ["token"], error: { message: "Required" } }],
    });
    expect(validateFieldset(provider, { source: "custom", token: "saved" })).toStrictEqual({
      status: "valid",
      output: { source: "custom", token: "saved" },
    });
  });

  it("doesn't run the schema", () => {
    const fields = { source: field(""), n: field(schemaField(count), submitted, validated) };
    expect(validateFieldset(fields, { source: "", n: "x" })).toStrictEqual({ status: "valid", output: { source: "" } });
    expect(parse).not.toHaveBeenCalled();
    expect(validateFieldset(fields, { source: "custom", n: "2" })).toMatchObject({ output: { n: 2 } });
  });

  it("reads each group's and each row's own values", () => {
    const fields = { source: field(""), group: provider, rows: each({ ...provider, inner: each(provider) }) };
    const off = { source: "default", token: "draft" };
    const on = { source: "custom", token: "draft" };
    const saved = { source: "custom", token: "saved" };
    const values = { source: "custom", group: off, rows: [{ ...off, inner: [saved, off] }, { ...saved, inner: [] }] };
    expect(validateFieldset(fields, values)).toStrictEqual({
      status: "valid",
      output: {
        source: "custom",
        group: { source: "default" },
        rows: [{ source: "default", inner: [saved, { source: "default" }] }, { ...saved, inner: [] }],
      },
    });
    expect(validateFieldset(fields, { ...values, rows: [{ ...off, inner: [off, on] }] })).toMatchObject({
      status: "invalid",
      issues: [{ path: ["rows", 0, "inner", 1, "token"] }],
    });
  });

  it("covers a whole array, even one of the wrong shape", () => {
    const rows = field(each({ a: field("", validate(check)) }), submitted, validated);
    const values = { source: "", rows: [{ a: "draft" }] };
    Object.assign(values, { rows: undefined });
    expect(validateFieldset({ source: field(""), rows }, values)).toStrictEqual({ status: "valid", output: { source: "" } });
  });
});

describe("submitWhen alone", () => {
  it("still validates the field it leaves out", () => {
    const fields = { source: field(""), n: field(schemaField(count), submitted, validate(check)) };
    expect(validateFieldset(fields, { source: "", n: "draft" })).toMatchObject({
      status: "invalid",
      issues: [{ source: "returned", path: ["n"] }, { source: "schema", path: ["n"] }],
    });
    expect(validateFieldset(fields, { source: "", n: "1" })).toStrictEqual({ status: "valid", output: { source: "" } });
  });

  it("needs every step to be true", () => {
    const filled = submitWhen(["source"], (value: string, _values: { source: string }) => value !== "");
    const fields = { source: field(""), token: field("", submitted, filled) };
    const run = (source: string, token: string) => validateFieldset(fields, { source, token });
    expect(run("custom", "")).toStrictEqual({ status: "valid", output: { source: "custom" } });
    expect(run("", "a")).toStrictEqual({ status: "valid", output: { source: "" } });
    expect(run("custom", "a")).toStrictEqual({ status: "valid", output: { source: "custom", token: "a" } });
  });
});

describe("validateWhen alone", () => {
  const fields = { source: field(""), n: field(schemaField(count), validated, validate(check)) };

  it("skips the checks and still submits the schema's output", () => {
    expect(validateFieldset(fields, { source: "", n: "2" })).toStrictEqual({ status: "valid", output: { source: "", n: 2 } });
    expect(check).not.toHaveBeenCalled();
  });

  it("never submits a value that the schema refused", () => {
    expect(validateFieldset(fields, { source: "", n: "draft" })).toEqual({
      status: "invalid",
      issues: [{ source: "schema", path: ["n"], issue: { message: "Not a number" } }],
    });
    expect(check).not.toHaveBeenCalled();
  });

  it("waits for an async schema", async () => {
    const slow: StandardSchemaV1<string, number> = {
      "~standard": { version: 1, vendor: "test", validate: async (value) => ({ value: Number(value) }) },
    };
    const result = validateFieldset({ source: field(""), n: field(schemaField(slow), validated) }, { source: "", n: "2" });
    expect(result).toBeInstanceOf(Promise);
    expect(await result).toStrictEqual({ status: "valid", output: { source: "", n: 2 } });
  });

  it("skips the array's checks and the ones in its rows, but not their schemas", () => {
    const wholeArray = vi.fn<(rows: readonly unknown[]) => undefined>();
    const row = { a: field("", validate(check)), n: field(schemaField(count), validate(check)) };
    const lists = { source: field(""), rows: field(each({ ...row, inner: each(row) }), validated, validate(wholeArray)) };
    const line = { a: "draft", n: "3" };
    expect(validateFieldset(lists, { source: "", rows: [{ ...line, inner: [line] }] })).toStrictEqual({
      status: "valid",
      output: { source: "", rows: [{ a: "draft", n: 3, inner: [{ a: "draft", n: 3 }] }] },
    });
    expect(wholeArray).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });
});

describe("conditions", () => {
  it("fail the field when they throw, and run nothing else of it", () => {
    const cause = new Error("Broken");
    const broken = submitWhen(["source"], (_value: string, _values: { source: string }) => {
      throw cause;
    });
    const fields = { source: field(""), n: field(schemaField(count), broken, validate(check)), after: field("", validate(check)) };
    expect(validateFieldset(fields, { source: "", n: "1", after: "draft" })).toEqual({
      status: "failed",
      failures: [{ path: ["n"], cause }],
      issues: [{ source: "returned", path: ["after"], error: { message: "Required" } }],
    });
    expect(parse).not.toHaveBeenCalled();
    expect(check.mock.calls).toEqual([["draft"]]);
  });

  it("stop the run when they abort", () => {
    const controller = new AbortController();
    const abort = validateWhen(["source"], (_value: string, _values: { source: string }) => {
      controller.abort();
      return true;
    });
    const fields = { source: field(""), n: field(schemaField(count), abort, validate(check)) };
    const { signal } = controller;
    expect(validateFieldset(fields, { source: "", n: "1" }, { signal })).toEqual({ status: "cancelled" });
    expect(check).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });

  it("add their names to the field's dependencies and leave the base field alone", () => {
    const base = field("", validateWith(["max"], (_value: string, _values: { max: number }) => undefined));
    const token = field(base, submitted, validated);
    expect(base).not.toHaveProperty(["~submitWhen"]);
    expect(createEditSelector({ source: field(""), max: field(1), token })(["source"])).toEqual(["source", "token"]);
    expect(createEditSelector({ source: field(""), max: field(1), token })(["max"])).toEqual(["max", "token"]);
  });
});
