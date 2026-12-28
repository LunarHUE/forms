import * as v from "valibot";
import { describe, expect, expectTypeOf, it } from "vitest";
import { mount } from "./__tests__/contracts/fixtures/mount.js";
import { define, field, pipe, withFields, withValidation, type InputOf, type OutputOf } from "./index.js";
import { valibotReader } from "./valibot.js";
import { merge } from "./define/merge.js";
import { withSchema } from "./define/with-schema.js";

const checked = pipe(define, withFields, withValidation);
const defineForm = pipe(checked, withSchema(valibotReader));
const text = (schema: v.StringSchema<undefined>) => (schema.type === "string" ? { value: "" } : undefined);
const defineText = pipe(checked, withSchema(valibotReader, { defaultOf: text }));

describe("a Valibot object for the form", () => {
  it("starts from declared defaults, asks for the others and submits the output", async () => {
    const definition = defineForm({
      fields: merge(v.object({ email: v.string(), role: v.optional(v.picklist(["admin", "user"]), "user"), seats: v.pipe(v.optional(v.string(), "2"), v.transform(Number)) })),
      defaultValues: { email: "a@b.c" },
      onSubmit: (values) => values,
    });
    expectTypeOf<InputOf<typeof definition>>().toEqualTypeOf<{ email: string; role: "admin" | "user" | undefined; seats: string | undefined }>();
    expectTypeOf<OutputOf<typeof definition>>().toEqualTypeOf<{ email: string; role: "admin" | "user"; seats: number }>();
    expect(definition.resolve().defaultValues).toStrictEqual({ email: "a@b.c", role: "user", seats: "2" });
    expect(await mount(definition).submit()).toMatchObject({ status: "succeeded", result: { email: "a@b.c", role: "user", seats: 2 } });
  });

  it("needs no defaultValues when every key has a default, for each kind of object and in a pipe", () => {
    const entries = { a: v.optional(v.string(), "x"), at: v.object({ city: v.optional(v.string(), "Oslo") }) };
    const expected = { a: "x", at: { city: "Oslo" } };
    expect(defineForm({ fields: merge(v.object(entries)) }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ fields: merge(v.strictObject(entries)) }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ fields: merge(v.pipe(v.object(entries), v.check(({ a }) => a !== ""))) }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ fields: merge(v.pipeAsync(v.objectAsync(entries), v.checkAsync(async ({ a }) => a !== ""))) }).resolve().defaultValues).toStrictEqual(expected);
  });

  it("asks for a whole nested object when one of its keys has no default", () => {
    const schema = v.object({ at: v.object({ city: v.optional(v.string(), "Oslo"), street: v.string() }) });
    // @ts-expect-error at has none
    const missing = defineForm({ fields: merge(schema) });
    expect(() => missing.resolve()).toThrow("Pass defaultValues");
    expect(defineForm({ fields: merge(schema), defaultValues: { at: { city: "", street: "" } } }).resolve().defaultValues).toStrictEqual({ at: { city: "", street: "" } });
  });
});

describe("Valibot schemas as fields", () => {
  it("reads the default of every wrapper, null and the input of a transform included", () => {
    const definition = defineForm({
      fields: {
        a: v.optional(v.pipe(v.string(), v.transform(Number)), "1"),
        b: v.nullable(v.string(), "b"),
        c: v.nullish(v.string(), null),
        d: v.undefinedable(v.string(), "d"),
        e: v.exactOptional(v.string(), "e"),
        f: v.optional(v.date(), () => new Date(0)),
        g: v.optionalAsync(v.string(), "g"),
        h: field("h", v.string()),
        needed: v.string(),
      },
      defaultValues: { needed: "n" },
    });
    expect(definition.resolve().defaultValues).toStrictEqual({ a: "1", b: "b", c: null, d: "d", e: "e", f: new Date(0), g: "g", h: "h", needed: "n" });
    expect(definition.resolve().defaultValues.f).not.toBe(definition.resolve().defaultValues.f);
  });

  it("makes up no value", () => {
    for (const schema of [v.string(), v.boolean(), v.array(v.string()), v.literal("a"), v.optional(v.string()), v.nullable(v.string()), v.fallback(v.string(), "f"), v.optional(v.optional(v.string(), "x")), v.object({ a: v.string() })]) {
      const untyped: v.GenericSchema = schema;
      // @ts-expect-error nothing is known of its default
      const definition = defineForm({ fields: { a: untyped } });
      expect(() => definition.resolve()).toThrow('"a" has no default');
    }
  });

  it("doesn't take a promise for a default", () => {
    // @ts-expect-error the default comes later
    const definition = defineForm({ fields: { a: v.optionalAsync(v.string(), async () => "x") } });
    expect(() => definition.resolve()).toThrow('"a" has no default');
  });
});

describe("defaultOf", () => {
  it("fills in for schemas that declare none, inside objects too", () => {
    const schema = v.object({ a: v.string(), b: v.optional(v.string(), "b"), at: v.object({ city: v.string() }), age: v.number() });
    // @ts-expect-error age still has none
    defineText({ fields: merge(schema) });
    const definition = defineText({ fields: merge(schema, { note: v.string() }), defaultValues: { age: 1 },});
    expect(definition.resolve().defaultValues).toStrictEqual({ a: "", b: "b", at: { city: "" }, age: 1, note: "" });
  });
});

// Only compiled.
const invalid = () => {
  // @ts-expect-error withValidation is missing
  pipe(define, withFields, withSchema(valibotReader));
  // @ts-expect-error withFields is missing
  pipe(define, withSchema(valibotReader));
  // @ts-expect-error a and b have no default
  defineForm({ fields: merge(v.object({ a: v.string(), b: v.optional(v.string()), c: v.optional(v.string(), "") })) });
  // @ts-expect-error the default is the input
  defineForm({ fields: merge(v.object({ a: v.pipe(v.string(), v.transform(Number)) })), defaultValues: { a: 1 } });
};

it("refuses what doesn't fit at compile time", () => {
  expect(invalid).toBeTypeOf("function");
});
