// `merge` as an app calls it, with real Zod and Valibot schemas.
import * as v from "valibot";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { mount } from "./__tests__/contracts/fixtures/mount.js";
import { debounce, define, field, merge, pipe, validate, validateAsync, withFields, withSchema, withValidation, type InputOf, type OutputOf, type StandardSchemaV1 } from "./index.js";
import { valibotReader } from "./valibot.js";
import { zodReader } from "./zod.js";

const accepted = (value: boolean) => (value ? undefined : { message: "Accept the terms" });
const taken = new Set(["root"]);
const available = () => vi.fn<(name: string) => Promise<{ message: string } | undefined>>(async (name) => (taken.has(name) ? { message: "Taken" } : undefined));

// Strict, so that a field which the form adds would be refused if the schema got it.
const userSchema = z
  .strictObject({
    username: z.string().min(3, "Too short").default("guest"),
    email: z.email("Not an email"),
    password: z.string().min(1, "Required"),
    again: z.string(),
    seats: z.string().transform(Number),
  })
  .refine(({ password, again }) => password === again, { path: ["again"], message: "Different" })
  .transform(({ again: _again, ...user }) => user);

const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));

describe("merge with zodReader", () => {
  type Check = (name: string) => Promise<{ message: string } | undefined>;
  const fieldsOf = (checkAvailable: Check) =>
    merge(userSchema, {
      username: field(debounce(300, validateAsync(checkAvailable))),
      email: field(""),
      acceptTerms: field(false, validate(accepted)),
    });
  const signupOf = (checkAvailable: Check) =>
    defineForm((props: { seats: string }) => ({
      fields: fieldsOf(checkAvailable),
      defaultValues: { password: "", again: "", seats: props.seats },
      onSubmit: (values) => values,
    }));

  it("infers the input from the schema and the fields, and the output from the schema's transform", () => {
    const signup = signupOf(available());
    expectTypeOf<InputOf<typeof signup>>().toEqualTypeOf<{ username: string; email: string; password: string; again: string; seats: string; acceptTerms: boolean }>();
    expectTypeOf<OutputOf<typeof signup>>().toEqualTypeOf<{ username: string; email: string; password: string; seats: number; acceptTerms: boolean }>();
  });

  it("keeps the schema's default on a field of steps alone, a field's own default, and each instance's values", () => {
    const signup = signupOf(available());
    expect(signup.resolve({ seats: "2" }).defaultValues).toStrictEqual({ username: "guest", email: "", password: "", again: "", seats: "2", acceptTerms: false });
    expect(signup.resolve({ seats: "5" }).defaultValues.seats).toBe("5");
    const given = defineForm({
      fields: merge(userSchema, { username: field(validate((name: string) => (name === "admin" ? { message: "Reserved" } : undefined))), email: field("") }),
      defaultValues: { username: "ada", email: "a@b.co", password: "", again: "", seats: "1" },
    });
    expect(given.resolve().defaultValues).toStrictEqual({ username: "ada", email: "a@b.co", password: "", again: "", seats: "1" });
  });

  it("runs the schema first, with its refinement, then the checks of the fields it accepted", async () => {
    const checkAvailable = available();
    const form = mount(defineForm({ fields: fieldsOf(checkAvailable), defaultValues: { password: "", again: "", seats: "2" }, onSubmit: (values) => values }));
    form.field("username").setValue("ro");
    form.field("password").setValue("a");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toMatchObject({
      username: [{ message: "Too short" }],
      email: [{ message: "Not an email" }],
      again: [{ message: "Different" }],
      acceptTerms: [{ message: "Accept the terms" }],
    });
    // The schema refused the name, so nobody asked whether it is free.
    expect(checkAvailable).not.toHaveBeenCalled();
    form.field("username").setValue("root");
    form.field("email").setValue("a@b.co");
    form.field("again").setValue("a");
    form.field("acceptTerms").setValue(true);
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toMatchObject({ username: [{ message: "Taken" }] });
    expect(checkAvailable).toHaveBeenCalledWith("root", expect.anything());
    form.field("username").setValue("ada");
    // The strict schema would refuse `acceptTerms`, and its transform drops `again`.
    expect(await form.submit()).toEqual({ status: "succeeded", result: { username: "ada", email: "a@b.co", password: "a", seats: 2, acceptTerms: true } });
  });

  it("takes an asynchronous refinement of the whole schema", async () => {
    const free = z.object({ name: z.string().default("root") }).refine(async ({ name }) => !taken.has(name), { path: ["name"], message: "Taken" });
    const form = mount(defineForm({ fields: merge(free, { terms: field(true) }), onSubmit: (values) => values }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("name").get().errors).toMatchObject([{ message: "Taken" }]);
    form.field("name").setValue("ada");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { name: "ada", terms: true } });
  });

  it("reads defaults of its own beside the reader's", () => {
    const defineText = pipe(define, withFields, withValidation, withSchema(zodReader, {
      defaultOf: (schema: z.ZodString | z.ZodEmail) => (schema instanceof z.ZodString || schema instanceof z.ZodEmail ? { value: "" } : undefined),
    }));
    const plain = z.object({ name: z.string(), email: z.email(), role: z.enum(["admin", "user"]).default("user") });
    const form = defineText({ fields: merge(plain, { name: field(validate((name: string) => (name ? undefined : { message: "Required" }))), terms: field(false) }) });
    expect(form.resolve().defaultValues).toStrictEqual({ name: "", email: "", role: "user", terms: false });
    // @ts-expect-error without it, a string has no default
    const missing = defineForm({ fields: merge(plain) });
    // Nothing gave the name a default, so the form has no such field.
    expect(() => mount(missing).field("name")).toThrow('The form has no field "name"');
    // @ts-expect-error a number still has none
    defineText({ fields: merge(z.object({ count: z.number() })) });
    // @ts-expect-error the reader's defaultOf takes Zod schemas
    withSchema(zodReader, { defaultOf: (_schema: v.StringSchema<undefined>) => ({ value: "" }) });
  });

  it("refuses what doesn't fit", () => {
    // @ts-expect-error the schema validates the email already
    merge(userSchema, { email: field("", z.email()) });
    // @ts-expect-error a name is text
    merge(userSchema, { username: field(1) });
    // @ts-expect-error the output has this key
    merge(z.object({ a: z.string() }).transform(() => ({ b: 1 })), { b: field("") });
    // @ts-expect-error a union has no fixed fields
    merge(z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]));
    // @ts-expect-error the password and the others have no default
    defineForm({ fields: merge(userSchema, { email: field("") }) });
    // @ts-expect-error fields go in merge, not beside it
    const beside = defineForm({ fields: { ...merge(z.object({ a: z.string().default("") })), b: field("") } });
    expect(() => beside.resolve()).toThrow("Add fields in merge(schema, fields), not beside it.");
  });
});

describe("merge with valibotReader", () => {
  const pipedUser = v.pipe(
    v.strictObject({
      username: v.optional(v.pipe(v.string(), v.minLength(3, "Too short")), "guest"),
      email: v.pipe(v.string(), v.email("Not an email")),
      seats: v.pipe(v.string(), v.transform(Number)),
    }),
    v.check(({ username, email }) => !email.startsWith(username), "The name is in the email"),
  );
  const defineValibot = pipe(define, withFields, withValidation, withSchema(valibotReader));

  it("does the same", async () => {
    const checkAvailable = available();
    const signup = defineValibot({
      fields: merge(pipedUser, {
        username: field(debounce(300, validateAsync(checkAvailable))),
        email: field(""),
        acceptTerms: field(false, validate(accepted)),
      }),
      defaultValues: { seats: "2" },
      onSubmit: (values) => values,
    });
    expectTypeOf<InputOf<typeof signup>>().toEqualTypeOf<{ username: string; email: string; seats: string; acceptTerms: boolean }>();
    expectTypeOf<OutputOf<typeof signup>>().toEqualTypeOf<{ username: string; email: string; seats: number; acceptTerms: boolean }>();
    expect(signup.resolve().defaultValues).toStrictEqual({ username: "guest", email: "", seats: "2", acceptTerms: false });
    const form = mount(signup);
    form.field("email").setValue("guest@b.co");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("").get().errors).toMatchObject([{ message: "The name is in the email" }]);
    expect(form.field("acceptTerms").get().errors).toMatchObject([{ message: "Accept the terms" }]);
    form.field("email").setValue("a@b.co");
    form.field("acceptTerms").setValue(true);
    expect(await form.submit()).toEqual({ status: "succeeded", result: { username: "guest", email: "a@b.co", seats: 2, acceptTerms: true } });
    expect(checkAvailable).toHaveBeenLastCalledWith("guest", expect.anything());
  });

  it("reads defaults of its own beside the reader's", () => {
    const defineText = pipe(define, withFields, withValidation, withSchema(valibotReader, {
      defaultOf: (schema: v.StringSchema<undefined>) => (schema.type === "string" ? { value: "" } : undefined),
    }));
    expect(defineText({ fields: merge(v.object({ name: v.string(), role: v.optional(v.string(), "user") })) }).resolve().defaultValues).toStrictEqual({ name: "", role: "user" });
    // @ts-expect-error without it, a string has no default
    defineValibot({ fields: merge(v.object({ name: v.string() })) });
  });
});

describe("without a reader", () => {
  const defineBare = pipe(define, withFields, withValidation, withSchema());

  it("takes schemas as fields, and field(default, schema) reads nothing from the schema", async () => {
    const form = mount(defineBare({
      fields: { code: field("x", z.string().min(2, "Too short").default("from the schema")), email: z.email(), plain: field("p") },
      defaultValues: { email: "a@b.co" },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ code: "x", email: "a@b.co", plain: "p" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    form.field("code").setValue("xy");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { code: "xy", email: "a@b.co", plain: "p" } });
    // The same field under a reader keeps its own default.
    expect(defineForm({ fields: { code: field("x", z.string().default("from the schema")) } }).resolve().defaultValues).toStrictEqual({ code: "x" });
    // @ts-expect-error nothing reads the email's default
    defineBare({ fields: { email: z.email().default("a@b.co") } });
  });

  it("takes a schema for the form, but adds no field to it", async () => {
    const form = mount(defineBare({ fields: merge(userSchema, { email: field("a@b.co") }), defaultValues: { username: "ada", password: "", again: "", seats: "1" }, onSubmit: (values) => values }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("password").get().errors).toMatchObject([{ message: "Required" }]);
    // @ts-expect-error only a reader with keysOf tells that the schema lacks it
    defineBare({ fields: merge(userSchema, { acceptTerms: field(false) }), defaultValues: { username: "ada", email: "", password: "", again: "", seats: "1" } });
  });

  it("takes a reader of your own", () => {
    interface Listed extends StandardSchemaV1<{ name: string }, { name: string }> {
      readonly keys: readonly string[];
    }
    const listed: Listed = { keys: ["name"], "~standard": { version: 1, vendor: "test", validate: () => ({ value: { name: "checked" } }) } };
    const defineOwn = pipe(define, withFields, withValidation, withSchema({ keysOf: (schema: StandardSchemaV1 & { readonly keys?: readonly string[] }) => schema.keys, defaultOf: (_schema: Listed) => ({ value: { name: "read" } }) }));
    expect(defineOwn({ fields: merge(listed, { terms: field(false) }) }).resolve().defaultValues).toStrictEqual({ name: "read", terms: false });
  });
});

describe("a schema whose keys the reader has to find", () => {
  const defineValibot = pipe(define, withFields, withValidation, withSchema(valibotReader));
  const cannotList = "The reader can't list the keys of the form's schema";
  const name = z.object({ name: z.string() });
  const vName = v.object({ name: v.string() });
  type Named = StandardSchemaV1<{ name: string }, { name: string }>;

  // Each of these drops a key that it doesn't know, so its output would lack the terms without a word.
  it.each<[string, Named]>([
    ["a readonly object", name.readonly()],
    ["an intersection", name.and(z.object({ name: z.string() }))],
    ["a lazy object", z.lazy(() => name)],
    ["an object with a catch", name.catch({ name: "caught" })],
    ["a nonoptional object", name.optional().nonoptional()],
    ["a refined pipe", name.transform((value) => value).refine(() => true)],
    ["a codec", z.codec(name, name, { decode: (value) => value, encode: (value) => value })],
  ])("adds a field to %s of Zod", async (_name, schema) => {
    const definition = defineForm({ fields: merge(schema, { name: field("Ada"), terms: field(true) }), onSubmit: (values) => values });
    expect(await mount(definition).submit()).toEqual({ status: "succeeded", result: { name: "Ada", terms: true } });
  });

  it.each<[string, Named]>([
    ["an intersection", v.intersect([vName, v.object({ name: v.string() })])],
    ["a nonoptional object", v.nonOptional(v.optional(vName))],
    ["a pipe", v.pipe(vName, v.transform((value) => value))],
    ["an async object", v.objectAsync({ name: v.string() })],
  ])("adds a field to %s of Valibot", async (_name, schema) => {
    const definition = defineValibot({ fields: merge(schema, { name: field("Ada"), terms: field(true) }), onSubmit: (values) => values });
    expect(await mount(definition).submit()).toEqual({ status: "succeeded", result: { name: "Ada", terms: true } });
  });

  it("throws before a submit for one that it can't list, but only when merge names a field", async () => {
    const opaque = z.custom<{ name: string }>((value) => typeof value === "object");
    const refused = defineForm({ fields: merge(opaque, { terms: field(true) }), defaultValues: { name: "Ada" } });
    expect(() => refused.resolve()).toThrow(`${cannotList}, so merge can't tell which of "terms" it adds. Pass keysOf to withSchema.`);
    expect(() => refused["~mount"]()).toThrow(cannotList);
    // It could be one that the schema has or lacks.
    expect(() => defineForm({ fields: merge(opaque, { name: field("Ada") }) }).resolve()).toThrow(cannotList);
    // A lazy Valibot schema depends on the value.
    expect(() => defineValibot({ fields: merge(v.lazy(() => vName), { terms: field(true) }), defaultValues: { name: "Ada" } }).resolve()).toThrow(cannotList);
    // A schema of another library.
    expect(() => defineForm({ fields: merge(vName, { terms: field(true) }), defaultValues: { name: "Ada" } }).resolve()).toThrow(cannotList);
    const alone = defineForm({ fields: merge(opaque), defaultValues: { name: "Ada" }, onSubmit: (values) => values });
    expect(await mount(alone).submit()).toEqual({ status: "succeeded", result: { name: "Ada" } });
  });

  it("looks behind a transform of the input, unless a name isn't there", async () => {
    const trimmed = z.preprocess((value) => value, z.object({ name: z.string(), age: z.string().transform(Number) }));
    const all = defineForm({ fields: merge(trimmed, { name: field("Ada"), age: field("3") }), onSubmit: (values) => values });
    expect(await mount(all).submit()).toEqual({ status: "succeeded", result: { name: "Ada", age: 3 } });
    const piped = v.pipe(v.unknown(), v.transform((value) => value), v.object({ name: v.string() }));
    const one = defineValibot({ fields: merge(piped, { name: field("Ada") }), onSubmit: (values) => values });
    expect(await mount(one).submit()).toEqual({ status: "succeeded", result: { name: "Ada" } });
    // The transform may read or rename it, or the object drops it. Only the author knows.
    expect(() => defineForm({ fields: merge(trimmed, { name: field("Ada"), age: field("3"), terms: field(true) }) }).resolve()).toThrow('which of "name", "age", "terms" it adds');
    expect(() => defineValibot({ fields: merge(piped, { name: field("Ada"), terms: field(true) }) }).resolve()).toThrow(cannotList);
  });

  it("takes a keysOf beside the reader, which goes first and leaves the others to it", async () => {
    const renamed = z.preprocess((value: { first: string }) => ({ name: value.first }), name);
    const opaque = z.custom<{ name: string }>((value) => typeof value === "object").transform(({ name: given }) => ({ name: given }));
    const keysOf = vi.fn<(schema: StandardSchemaV1, names: readonly string[]) => readonly string[] | undefined>((schema) =>
      schema === renamed ? ["first"] : schema === opaque ? ["name"] : undefined);
    const defineListed = pipe(define, withFields, withValidation, withSchema(zodReader, { keysOf }));
    const first = defineListed({ fields: merge(renamed, { first: field("Ada") }), onSubmit: (values) => values });
    expect(await mount(first).submit()).toEqual({ status: "succeeded", result: { name: "Ada" } });
    const second = defineListed({ fields: merge(opaque, { name: field("Ada"), terms: field(true) }), onSubmit: (values) => values });
    expect(await mount(second).submit()).toEqual({ status: "succeeded", result: { name: "Ada", terms: true } });
    expect(keysOf).toHaveBeenLastCalledWith(opaque, ["name", "terms"]);
    const third = defineListed({ fields: merge(name, { name: field("Ada"), terms: field(true) }), onSubmit: (values) => values });
    expect(await mount(third).submit()).toEqual({ status: "succeeded", result: { name: "Ada", terms: true } });
  });

  it("keeps the keys that a transform drops or renames, without an error", async () => {
    const schema = z.object({ name: z.string(), again: z.string() }).transform(({ name: given }) => ({ label: given }));
    const form = mount(defineForm({ fields: merge(schema, { again: field("x"), terms: field(true) }), defaultValues: { name: "Ada" }, onSubmit: (values, { input }) => ({ values, input }) }));
    expect(await form.submit()).toEqual({ status: "succeeded", result: { values: { label: "Ada", terms: true }, input: { name: "Ada", again: "x", terms: true } } });
  });
});
