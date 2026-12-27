// `withSchema` with real Zod schemas, from core's public entries. `withZod` is
// what a project writes to read defaults. It isn't an API of this package.
import { define, each, field, pipe, withFields, withRows, type DefinedForm, type HeadlessForm } from "@lunarhue/forms-core";
import { fieldTiming, validate, withSchema, withTimedValidation, withValidation } from "@lunarhue/forms-core/plugins";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { zod, type ZodSchema } from "./zod.js";

const withZod = () => withSchema({ defaultOf: (schema: ZodSchema) => ({ value: zod().schema.defaultValue(schema) }) });
const defineForm = pipe(define, withFields, withValidation, withZod());
const required = validate((value: string) => (value ? undefined : { message: "Missing" }));

/** Mounts as the adapters do. */
function mount<Input, Output, Result, Members extends object>(
  definition: DefinedForm<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Members } },
): Members & Omit<HeadlessForm<Input, Awaited<Result>>, keyof Members> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Members & HeadlessForm<Input, Awaited<Result>>;
}

const user = z.object({
  name: z.string().min(1, "Required"),
  age: z.string().regex(/^\d+$/, "Digits only").transform(Number),
  nick: z.string().optional(),
  tags: z.array(z.object({ id: z.string(), text: z.string().min(1, "Empty") })).default(() => []),
  password: z.string(),
  again: z.string(),
});
const matching = user.refine(({ password, again }) => password === again, { path: ["again"], message: "Different" });

describe("a map of Zod schemas", () => {
  it("spreads a shape with an override and an extra field", async () => {
    const definition = defineForm({
      fields: { ...user.shape, name: field("Custom Override", user.shape.name), invite: field("", required) },
      onSubmit: (values) => values,
    });
    expect(definition.resolve().defaultValues).toStrictEqual({ name: "Custom Override", age: "", nick: undefined, tags: [], password: "", again: "", invite: "" });
    expect(definition.resolve().defaultValues.tags).not.toBe(definition.resolve().defaultValues.tags);
    const form = mount(definition);
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ age: [{ message: "Digits only", path: ["age"] }], invite: [{ message: "Missing", path: ["invite"] }] });
    form.field("age").setValue("36");
    form.field("invite").setValue("x");
    const settled = await form.submit();
    expect(settled).toMatchObject({ status: "succeeded", result: { name: "Custom Override", age: 36, invite: "x" } });
    if (settled.status === "succeeded") expectTypeOf(settled.result.age).toEqualTypeOf<number>();
  });
});

describe("a Zod object for the form", () => {
  it("keeps its refinements and transforms, and reads its defaults", async () => {
    const definition = defineForm({
      schema: matching.transform(({ name, age, tags }) => ({ label: `${name} ${age}`, next: age + 1, tags: tags.length })),
      fields: { name: field("Ada") },
      extraFields: { terms: field(false), code: z.string().trim() },
      defaultValues: { age: "36", again: "y", code: " a " },
      onSubmit: (values) => {
        expectTypeOf(values).toEqualTypeOf<{ label: string; next: number; tags: number; terms: boolean; code: string }>();
        return values;
      },
    });
    const form = mount(definition);
    expect(form.get().values).toStrictEqual({ name: "Ada", age: "36", nick: undefined, tags: [], password: "", again: "y", terms: false, code: " a " });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ again: [{ message: "Different", path: ["again"] }] });
    form.field("again").setValue("");
    expect(await form.submit()).toMatchObject({ result: { label: "Ada 36", next: 37, tags: 0, terms: false, code: "a" } });
  });

  it("doesn't give a strict object the extra fields, and takes defaultValues without defaultOf", async () => {
    const strict = z.strictObject({ name: z.string() }).refine(({ name }) => name !== "root", "Reserved");
    const form = mount(pipe(define, withFields, withValidation, withSchema())({
      schema: strict,
      extraFields: { note: field("n") },
      defaultValues: { name: "root" },
      onSubmit: (values) => values,
    }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("").get().errors).toEqual([{ message: "Reserved", path: [""] }]);
    form.field("name").setValue("ada");
    expect(await form.submit()).toMatchObject({ result: { name: "ada", note: "n" } });
  });

  it("awaits an asynchronous refinement, and runs the schema once per submit", async () => {
    // How often Zod then calls the refinement is up to Zod.
    const schema = z.object({ name: z.string().refine(async (name) => name !== "admin", "Taken") });
    const run = vi.spyOn(schema["~standard"], "validate");
    const form = mount(defineForm({ schema, defaultValues: { name: "admin" } }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("name").get().errors).toEqual([{ message: "Taken", path: ["name"] }]);
    form.field("name").setValue("ada");
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(run.mock.calls).toEqual([[{ name: "admin" }], [{ name: "ada" }]]);
  });

  it("checks on edits and follows rows", async () => {
    const definition = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })), withZod())({
      schema: matching,
      fields: { tags: each({ id: field(""), text: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { name: "Ada", age: "1", tags: [{ id: "a", text: "" }, { id: "b", text: "b" }] },
    });
    const form = mount(definition);
    form.field("again").setValue("x");
    expect(form.field("again").get().errors).toEqual([{ message: "Different", path: ["again"] }]);
    form.field("password").setValue("x");
    expect(form.field("again").get().errors).toEqual([]);
    await form.submit();
    const rows = form.rows("tags");
    const [a] = rows.get().rows;
    if (!a) throw new Error("No row.");
    rows.move(a, 1);
    expect(rows.field(a, "text").get().errors).toEqual([{ message: "Empty", path: ["tags", 1, "text"] }]);
    rows.field(a, "text").setValue("a");
    expect(form.validate()).toMatchObject({ status: "valid", output: { age: 1, tags: [{ id: "b" }, { id: "a" }] } });
  });
});

// Only compiled.
const invalid = () => {
  // @ts-expect-error the default is the schema's input
  defineForm({ schema: user, defaultValues: { age: 1 } });
  // @ts-expect-error the schema validates the name
  defineForm({ schema: user, fields: { name: field("", user.shape.name) } });
  // @ts-expect-error the schema has the name
  defineForm({ schema: user, extraFields: { name: field("") } });
  // @ts-expect-error a shape isn't a schema
  defineForm({ schema: user.shape });
  // @ts-expect-error without defaultOf the form gives the defaults
  pipe(define, withFields, withValidation, withSchema())({ schema: user });
  // @ts-expect-error a union has no fixed fields
  defineForm({ schema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) });
};

it("refuses what doesn't fit at compile time", () => {
  expect(invalid).toBeTypeOf("function");
});
