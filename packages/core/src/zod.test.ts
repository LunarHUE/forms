import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import * as mini from "zod/mini";
import { mount } from "./__tests__/contracts/fixtures/mount.js";
import { define, field, fieldTiming, pipe, validate, withFields, withSubmission, withTimedValidation, withValidation, type InputOf, type OutputOf } from "./index.js";
import { withZod } from "./zod.js";

const checked = pipe(define, withFields, withValidation);
const defineForm = pipe(checked, withZod());
const text = (schema: z.ZodString) => (schema instanceof z.ZodString ? { value: "" } : undefined);
const defineText = pipe(checked, withZod({ defaultOf: text }));

describe("a Zod object for the form", () => {
  it("starts from declared defaults, asks for the others and submits the output", async () => {
    const definition = defineForm({
      schema: z.object({ email: z.string(), role: z.enum(["admin", "user"]).default("user"), seats: z.string().default("2").transform(Number) }),
      defaultValues: { email: "a@b.c" },
      onSubmit: (values) => values,
    });
    expectTypeOf<InputOf<typeof definition>>().toEqualTypeOf<{ email: string; role: "admin" | "user" | undefined; seats: string | undefined }>();
    expectTypeOf<OutputOf<typeof definition>>().toEqualTypeOf<{ email: string; role: "admin" | "user"; seats: number }>();
    expect(definition.resolve().defaultValues).toStrictEqual({ email: "a@b.c", role: "user", seats: "2" });
    expect(await mount(definition).submit()).toMatchObject({ status: "succeeded", result: { email: "a@b.c", role: "user", seats: 2 } });
  });

  it("needs no defaultValues when every key has a default, through refinements, transforms and readonly", () => {
    const schema = z.object({ a: z.string().default("x"), at: z.object({ city: z.string().default("Oslo") }) });
    const expected = { a: "x", at: { city: "Oslo" } };
    expect(defineForm({ schema }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ schema: schema.refine(({ a }) => a !== "") }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ schema: schema.transform(({ a }) => ({ a })) }).resolve().defaultValues).toStrictEqual(expected);
    expect(defineForm({ schema: schema.readonly() }).resolve().defaultValues).toStrictEqual(expected);
  });

  it("lets the form and its fields override a declared default", () => {
    const schema = z.object({ a: z.string().default("a"), b: z.string().default("b"), c: z.string().default("c") });
    expect(defineForm({ schema, fields: { b: field<string | undefined>("field") }, defaultValues: { c: undefined } }).resolve().defaultValues).toStrictEqual({ a: "a", b: "field", c: undefined });
  });

  it("asks for a whole nested object when one of its keys has no default", () => {
    const schema = z.object({ at: z.object({ city: z.string().default("Oslo"), street: z.string() }) });
    // @ts-expect-error at has none
    const missing = defineForm({ schema });
    expect(() => missing.resolve()).toThrow("Pass defaultValues");
    expect(defineForm({ schema, defaultValues: { at: { city: "Bergen", street: "" } } }).resolve().defaultValues).toStrictEqual({ at: { city: "Bergen", street: "" } });
  });

  it("takes props, timed validation and submission", async () => {
    const definition = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })), withZod(), withSubmission<{ action: string }>())((props: { name: string }) => ({
      schema: z.object({ name: z.string().min(1, "Required"), role: z.string().default("user") }),
      defaultValues: { name: props.name },
      submitDefaults: { action: "save" },
      onSubmit: (values, { intent }) => `${values.name} ${values.role} ${intent.action}`,
    }));
    const { form } = definition["~mount"]({ name: "Ada" });
    form.field("name").setValue("");
    expect(form.field("name").get().errors).toMatchObject([{ message: "Required" }]);
    form.field("name").setValue("Grace");
    expect(await form.submit()).toMatchObject({ result: "Grace user save" });
  });
});

describe("Zod schemas as fields", () => {
  it("reads each schema, and an object with a default in every entry", () => {
    const definition = defineForm({
      fields: { a: z.string().default("x"), at: z.object({ city: z.string().default("Oslo") }), own: field("", z.string()), plain: field("p", validate((value: string) => (value ? undefined : { message: "Required" }))), needed: z.number() },
      defaultValues: { needed: 1 },
    });
    expect(definition.resolve().defaultValues).toStrictEqual({ a: "x", at: { city: "Oslo" }, own: "", plain: "p", needed: 1 });
  });

  it("throws for an object with a missing default instead of starting from a part of it", () => {
    // @ts-expect-error street has none
    const definition = defineForm({ fields: { at: z.object({ city: z.string().default("Oslo"), street: z.string() }) } });
    expect(() => definition.resolve()).toThrow('"at" has no default');
  });

  it("reads a default through wrappers", () => {
    const base = z.string().default("x");
    const fields = { a: base.optional(), b: base.nullable(), c: base.readonly(), d: base.catch("c"), e: z.nonoptional(base), f: base.pipe(z.string()), g: base.transform(Number) };
    const values = defineForm({ fields }).resolve().defaultValues;
    expect(values).toStrictEqual({ a: "x", b: "x", c: "x", d: "x", e: "x", f: "x", g: "x" });
    // Each is what the schema itself makes of a missing value, before a transform. Only `nonoptional` wants the key.
    expect(z.object(fields).omit({ g: true }).parse({ e: undefined })).toStrictEqual({ a: "x", b: "x", c: "x", d: "x", e: "x", f: "x" });
  });

  it("makes a new value for every instance", () => {
    const definition = defineForm({ fields: { tags: z.array(z.string()).default(["a"]), at: z.date().default(() => new Date(0)) } });
    const [one, two] = [definition.resolve().defaultValues, definition.resolve().defaultValues];
    expect(one).toStrictEqual({ tags: ["a"], at: new Date(0) });
    expect(one.tags).not.toBe(two.tags);
    expect(one.at).not.toBe(two.at);
  });

  it("takes zod/mini schemas", () => {
    // oxlint-disable-next-line no-underscore-dangle
    const schema = mini.object({ a: mini._default(mini.string(), "x"), b: mini.prefault(mini.pipe(mini.string(), mini.transform(Number)), "1") });
    expect(defineForm({ schema }).resolve().defaultValues).toStrictEqual({ a: "x", b: "1" });
  });
});

describe("schemas without an input default", () => {
  it("makes up no value", () => {
    for (const schema of [z.string(), z.boolean(), z.array(z.string()), z.literal("a"), z.enum(["a"]), z.string().optional(), z.string().nullable(), z.string().catch("c"), z.object({ a: z.string().default("x") }).optional(), z.lazy(() => z.string().default("x"))]) {
      const untyped: z.ZodType = schema;
      // @ts-expect-error nothing is known of its default
      const definition = defineForm({ fields: { a: untyped } });
      expect(() => definition.resolve()).toThrow('"a" has no default');
    }
  });

  it("refuses the output that default() gives a transform, also when both are strings", () => {
    const loud = z.string().transform((value) => `${value}!`);
    // @ts-expect-error it is an output
    const direct = defineForm({ fields: { a: loud.default("x") } });
    expect(() => direct.resolve()).toThrow('"a" has no default');
    // @ts-expect-error one deeper
    const nested = defineForm({ fields: { a: z.array(z.object({ b: loud })).default([]) } });
    expect(() => nested.resolve()).toThrow('"a" has no default');
    expect(defineForm({ fields: { a: loud.prefault("x") } }).resolve().defaultValues).toStrictEqual({ a: "x" });
  });

  it("takes the default of a recursive schema", () => {
    const node = z.object({ name: z.string(), get children() { return z.array(node); } });
    expect(defineForm({ fields: { tree: node.default({ name: "root", children: [] }) } }).resolve().defaultValues).toStrictEqual({ tree: { name: "root", children: [] } });
  });
});

describe("defaultOf", () => {
  it("fills in for schemas that declare none, inside objects and pipes too", () => {
    const schema = z.object({ a: z.string(), b: z.string().default("b"), at: z.object({ city: z.string() }), n: z.string().transform(Number), age: z.number() });
    // @ts-expect-error age still has none
    defineText({ schema });
    const definition = defineText({ schema, defaultValues: { age: 1 }, extraFields: { note: z.string() } });
    expect(definition.resolve().defaultValues).toStrictEqual({ a: "", b: "b", at: { city: "" }, n: "", age: 1, note: "" });
  });

  it("isn't asked for the schema of the whole form", () => {
    const seen: unknown[] = [];
    const schema = z.object({ a: z.string() });
    const defaultOf = (given: z.ZodString) => { seen.push(given); return { value: "" }; };
    pipe(checked, withZod({ defaultOf }))({ schema }).resolve();
    expect(seen).toEqual([schema.shape.a]);
  });
});

// Only compiled.
const invalid = () => {
  // @ts-expect-error withValidation is missing
  pipe(define, withFields, withZod());
  // @ts-expect-error withFields is missing
  pipe(define, withZod());
  // @ts-expect-error a and b have no default
  defineForm({ schema: z.object({ a: z.string(), b: z.string().optional(), c: z.string().default("") }) });
  // @ts-expect-error the default is the input
  defineForm({ schema: z.object({ a: z.string().transform(Number) }), defaultValues: { a: 1 } });
  // @ts-expect-error no such key
  defineForm({ schema: z.object({ a: z.string().default("") }), defaultValues: { b: 1 } });
  // @ts-expect-error a union has no fixed fields
  defineForm({ schema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) });
};

it("refuses what doesn't fit at compile time", () => {
  expect(invalid).toBeTypeOf("function");
});
