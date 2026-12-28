import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withValidation } from "../define/with-validation.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { checkField } from "../validation/check.js";
import { field, validate, type Field } from "./field.js";
import { fieldset } from "./fieldset.js";
import { parseField, schemaField } from "./schema.js";

type Validate<Output> = StandardSchemaV1.Props<unknown, Output>["validate"];

const schema = <Input, Output>(run: Validate<Output>): StandardSchemaV1<Input, Output> => ({
  "~standard": { version: 1, vendor: "test", validate: run },
});
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });
const required = (value: string) => (value ? undefined : { message: "Required" });

/** A helper for a made-up library whose schemas expose a fallback. */
const withFallback = <S extends StandardSchemaV1 & { fallback: StandardSchemaV1.InferInput<S> }>(target: S) =>
  schemaField(target, target.fallback);

const count = schema<string, number>((value) =>
  Number.isNaN(Number(value)) ? { issues: [{ message: "Not a number" }] } : { value: Number(value) },
);
const trimmed = schema<string, string>((value) => ({ value: String(value).trim() }));

describe("defaults", () => {
  it("come only from the second argument", () => {
    const run = vi.fn<Validate<string>>(() => ({ value: "from the schema" }));
    const text = schema<string | undefined, string>(run);
    expect(schemaField(text)).toStrictEqual({ "~field": true, checks: [], schema: text });
    expect(schemaField(text, "").defaultValue).toBe("");
    expect(schemaField(text, undefined)).toHaveProperty("defaultValue", undefined);
    expect(run).not.toHaveBeenCalled();
  });

  it("can be read from the schema by a library's helper", () => {
    const quantity = withFallback({ ...count, fallback: "1" });
    expect(quantity.defaultValue).toBe("1");
    expect(quantity.schema.fallback).toBe("1");
  });
});

describe("steps", () => {
  it("keep the schema, the default and earlier metadata", () => {
    const base = schemaField(count, "1");
    const quantity = field(base, limit(3), validate(required));
    expect(quantity).toStrictEqual({ ...base, maxLength: 3, checks: [required] });
    expect(quantity.schema).toBe(count);
    expect(base.checks).toEqual([]);
    expect(field(schemaField(count), limit(3))).not.toHaveProperty("defaultValue");
  });

  it("add checks that see the input and don't run with the schema", () => {
    const quantity = field(schemaField(count, ""), validate(required));
    expect(checkField(quantity, "")).toEqual([{ source: "returned", error: { message: "Required" } }]);
    expect(parseField(quantity, "")).toEqual({ value: 0 });
  });
});

describe("parseField", () => {
  it("returns a sync schema's output without a promise", () => {
    expect(parseField(schemaField(count), "12")).toEqual({ value: 12 });
    expect(parseField(schemaField(trimmed), " a ")).toEqual({ value: "a" });
  });

  it("returns the schema's own result, issues and paths included", () => {
    const failure = {
      issues: [{ message: "Form" }, { message: "Zip", path: ["address", { key: "zip" }] }, { message: "Row", path: ["rows", 0] }],
    };
    const place = schemaField(schema<{ address: { zip: string } }, never>(() => failure));
    expect(parseField(place, { address: { zip: "" } })).toBe(failure);
  });

  it("returns an async schema's promise, for a pass and a failure", async () => {
    const taken = schemaField(
      schema<string, string>(async (value) => (value === "ada" ? { issues: [{ message: "Taken" }] } : { value: `@${String(value)}` })),
      "",
    );
    const passed = parseField(taken, "bob");
    expect(passed).toBeInstanceOf(Promise);
    expect(await passed).toEqual({ value: "@bob" });
    expect(await parseField(taken, "ada")).toEqual({ issues: [{ message: "Taken" }] });
  });

  it("stays sync per call when a schema is only sometimes async", async () => {
    const mixed = schemaField(
      schema<string, string>((value) => (value === "" ? { issues: [{ message: "Required" }] } : Promise.resolve({ value: "ok" }))),
    );
    expect(parseField(mixed, "")).toEqual({ issues: [{ message: "Required" }] });
    expect(await parseField(mixed, "a")).toEqual({ value: "ok" });
  });

  it("passes on what the schema throws or rejects with", async () => {
    const cause = new Error("Offline");
    const throws = schema<string, string>(() => {
      throw cause;
    });
    expect(() => parseField(schemaField(throws), "")).toThrow(cause);
    await expect(parseField(schemaField(schema<string, string>(() => Promise.reject(cause))), "")).rejects.toBe(cause);
  });

  it("takes a schema that is a function and keeps `this`", () => {
    const callable = Object.assign(() => undefined, {
      "~standard": {
        version: 1 as const,
        vendor: "test",
        suffix: "!",
        validate(value: unknown) {
          return { value: `${String(value)}${this.suffix}` };
        },
      },
    });
    expect(parseField(schemaField(callable, "a"), "a")).toEqual({ value: "a!" });
  });
});

describe("in a form", () => {
  const define = pipe(defineForm, withFields, withValidation);
  const fields = { name: field("Ada"), order: fieldset({ quantity: field(schemaField(count), limit(3)), note: schemaField(trimmed, " hi ") }) };

  it("takes defaults from the field and from outside, untransformed", () => {
    const form = define(({ quantity }: { quantity: string }) => ({ fields, defaultValues: { order: { quantity } } }));
    const resolved = form.resolve({ quantity: "2" });
    expect(resolved.defaultValues).toStrictEqual({ name: "Ada", order: { quantity: "2", note: " hi " } });
    expect(form.resolve({ quantity: "3" }).defaultValues.order.quantity).toBe("3");
    const { quantity } = resolved.fields.order;
    expect(quantity.maxLength).toBe(3);
    expect(parseField(quantity, resolved.defaultValues.order.quantity)).toEqual({ value: 2 });
  });

  it("names a schema field that has no default", () => {
    // @ts-expect-error The quantity has no default.
    const form = define({ fields });
    expect(() => form.resolve()).toThrow('"order.quantity" has no default.');
  });
});
